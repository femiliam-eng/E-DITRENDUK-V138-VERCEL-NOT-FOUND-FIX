'use strict';
// Independent PostgreSQL runtime: no SQLite import, initialization or fallback.
const http=require('node:http');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const net=require('node:net');
const {scryptSync,timingSafeEqual}=crypto;
const {resolvePublicFile}=require('./backend/static-file-policy');
const {originAllowed,csp}=require('./backend/request-security');
const {createPostgresReadGateway}=require('./backend/postgres-read-gateway');
const {createPostgresAccountRepository}=require('./backend/postgres-account-repository');
const {createPostgresSessionRepository}=require('./backend/postgres-session-repository');
const {createPostgresPayloadRepository}=require('./backend/postgres-payload-repository');
const {createPostgresPasswordResetRepository}=require('./backend/postgres-password-reset-repository');
const agenda=require('./backend/postgres-agenda-task-handler');
const unified=require('./backend/postgres-unified-handler');
const notulen=require('./backend/postgres-notulen-handler');
const admin=require('./backend/postgres-admin-accounts');
const {createSupabaseStorage}=require('./backend/supabase-storage');
const {createPostgresAttachmentChunkStore}=require('./backend/postgres-private-attachments');
const {createLocalPrivateStorage}=require('./backend/local-private-storage');
const {createSharedLimiter}=require('./backend/postgres-shared-limiter');
const {checkPostgresReadiness,validateProductionEnvironment}=require('./backend/postgres-production-readiness');
const {createHandler:createAttachmentHandler}=require('./backend/agenda-attachments');

function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
async function readJson(req){let size=0,chunks=[];for await(const chunk of req){size+=chunk.length;if(size>1024*1024){const e=Error('Payload terlalu besar');e.statusCode=413;throw e;}chunks.push(chunk);}try{return JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}')}catch{const e=Error('JSON tidak valid');e.statusCode=400;throw e;}}
function cookies(req){const result={};for(const item of String(req.headers.cookie||'').split(';')){const n=item.indexOf('=');if(n>0){try{result[item.slice(0,n).trim()]=decodeURIComponent(item.slice(n+1).trim())}catch{}}}return result;}
// Only trust an operator-approved reverse proxy that overwrites X-Real-IP.
// Never accept arbitrary X-Forwarded-For from internet clients.
function clientIp(req, env=process.env){
 const remote=String(req.socket?.remoteAddress||'unknown');
 const trusted=String(env.TRUSTED_PROXY_IPS||'').split(',').map(s=>s.trim()).filter(Boolean);
 if(!trusted.includes(remote))return remote;
 const value=req.headers['x-real-ip'];
 if(typeof value!=='string'||!net.isIP(value.trim())||value.includes(','))return remote;
 return value.trim();
}
function hashToken(t){return crypto.createHash('sha256').update(t).digest('hex');}
function verifyPassword(password,stored){const parts=String(stored||'').split(':');if(parts.length!==2)return false;try{const actual=scryptSync(String(password),parts[0],64),expected=Buffer.from(parts[1],'hex');return actual.length===expected.length&&timingSafeEqual(actual,expected);}catch{return false;}}
function hashPassword(password){const salt=crypto.randomBytes(16).toString('hex');return `${salt}:${scryptSync(password,salt,64).toString('hex')}`;}
function validPassword(p){return typeof p==='string'&&p.length>=10&&/[A-Z]/.test(p)&&/[a-z]/.test(p)&&/[0-9]/.test(p);}
function publicUser(u){return {id:u.id,username:u.username,name:u.name,email:u.email,role:u.role,status:u.status,unit:u.unit,permissions:u.permissions,must_change_password:u.must_change_password,mustChangePassword:!!u.must_change_password};}
// In-memory limiter for single-process deployments; use shared Redis for multi-instance limits.
function createWindowLimiter({limit,windowMs,now=Date.now}){
 const hits=new Map();
 return {allow(key){
  const time=now();
  for(const [id,entry] of hits)if(time-entry.since>=windowMs)hits.delete(id);
  const id=String(key);
  const entry=hits.get(id);
  if(!entry){hits.set(id,{since:time,count:1});return true;}
  if(entry.count>=limit)return false;
  entry.count++;return true;
 }};
}
function createApp({pool,storage,attachmentStorage}={}){
 if(!pool||typeof pool.query!=='function')throw Error('PostgreSQL pool wajib');
 const accounts=createPostgresAccountRepository(pool),sessions=createPostgresSessionRepository(pool),payload=createPostgresPayloadRepository(pool),resets=createPostgresPasswordResetRepository(pool);
 const chunkStore=createPostgresAttachmentChunkStore(pool);
 const attachment=attachmentStorage?createAttachmentHandler({repo:payload,storage:attachmentStorage,chunkStore}):null;
 const fasilitasiAttachment=attachmentStorage?createAttachmentHandler({repo:payload,storage:attachmentStorage,chunkStore,resource:"fasilitasi",table:"fasilitasi",permission:"fasilitasi"}):null;
 const uploadLimiter=createSharedLimiter(pool,{prefix:'notulen-upload',limit:12,windowMs:15*60*1000});
 const loginWindowMs=15*60*1000;
 const loginIpLimiter=createSharedLimiter(pool,{prefix:'login-ip',limit:30,windowMs:loginWindowMs});
 const loginIdentityLimiter=createSharedLimiter(pool,{prefix:'login-identity',limit:8,windowMs:loginWindowMs});
 const photoUploadLimiter=createSharedLimiter(pool,{prefix:'photo-upload',limit:12,windowMs:15*60*1000});
 const resetLimiter=createSharedLimiter(pool,{prefix:'password-reset',limit:1,windowMs:60*1000});
 const previewReadStorage=storage||{async put(){throw Error('Storage belum tersedia.')},async get(){throw Error('Storage belum tersedia.')},async remove(){}};
  const uploadHandler=notulen.createHandler({pool,storage:previewReadStorage,readJson,json,uid:(prefix)=>`${prefix}_${crypto.randomUUID()}`,rateLimit:(accountId)=>uploadLimiter.allow(accountId)});
 async function api(req,res,url){
  if(url.pathname==='/api/health')return json(res,200,{ok:true,driver:'postgresql'});
  if(url.pathname==='/api/ready'){try{const readiness=await checkPostgresReadiness(pool);return json(res,readiness.ok?200:503,{ok:readiness.ok,driver:'postgresql',...(!readiness.ok?{missingTables:readiness.missing}: {})});}catch{return json(res,503,{ok:false});}}
  if(url.pathname==='/api/auth/login'&&req.method==='POST'){
   const b=await readJson(req),identity=String(b.username||'').trim().slice(0,120);
   // Independent limits prevent rotating usernames to bypass an IP's login budget.
   // Check both counters on every attempt, so blocked attempts are also counted.
   const ipAllowed=await loginIpLimiter.allow(clientIp(req));
   const identityAllowed=await loginIdentityLimiter.allow(identity.toLowerCase()||'<empty>');
   if(!ipAllowed||!identityAllowed){
    // The login limiter uses fixed time buckets. Return actual time left until reset.
    const now=Date.now();
    const retryAfterSeconds=Math.max(1,Math.ceil(((Math.floor(now/loginWindowMs)+1)*loginWindowMs-now)/1000));
    res.setHeader('Retry-After',String(retryAfterSeconds));
    return json(res,429,{ok:false,message:'Terlalu banyak percobaan login.',retryAfterSeconds});
   }
   const user=await accounts.byUsername(identity);
   if(!user||user.status!=='Aktif'||!verifyPassword(b.password,user.password_hash)){
    return json(res,401,{ok:false,message:'Username atau kata sandi salah.'});
   }
   // Password hasil reset berlaku tujuh hari. Bootstrap tanpa catatan reset lama tidak diubah.
   if(user.must_change_password){
    const {rows:resetsForAccount}=await pool.query("SELECT created_at FROM audit_logs WHERE action='RESET_PASSWORD' AND resource='account' AND resource_id=$1 ORDER BY created_at DESC LIMIT 1",[user.id]);
    if(resetsForAccount.length&&Date.now()-new Date(resetsForAccount[0].created_at).getTime()>7*86400000)
     return json(res,401,{ok:false,message:'Password sementara telah kedaluwarsa setelah 7 hari. Minta reset password baru kepada Superadmin.'});
   }
   const token=crypto.randomBytes(32).toString('base64url');
   await sessions.create({id:`sess_${crypto.randomUUID()}`,accountId:user.id,tokenHash:hashToken(token),expiresAt:new Date(Date.now()+28800000).toISOString(),userAgent:String(req.headers['user-agent']||'').slice(0,300),ipAddress:clientIp(req).slice(0,80)});
   res.setHeader('Set-Cookie',`ed_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=28800${process.env.NODE_ENV==='production'?'; Secure':''}`);
   return json(res,200,{ok:true,user:publicUser(user)});
  }
  if(url.pathname==='/api/auth/forgot-password'&&req.method==='POST'){
   const b=await readJson(req),identity=String(b.identity||'').trim().slice(0,120);
   if(!identity)return json(res,400,{ok:false,message:'Username atau email wajib diisi.'});
   const key=`reset:${clientIp(req)}`;
   if(!await resetLimiter.allow(key))return json(res,429,{ok:false,message:'Tunggu sebelum meminta reset lagi.'});
   const target=await resets.activeIdentity(identity);
   if(target)await resets.request(`reset_${crypto.randomUUID()}`,target.id,identity);
   return json(res,200,{ok:true,message:'Jika akun ditemukan dan aktif, permintaan reset telah dikirim ke Admin/PIC.'});
  }
  const token=cookies(req).ed_session;
  if(url.pathname==='/api/auth/logout'&&req.method==='POST'){
   if(token)await sessions.revokeByTokenHash(hashToken(token));res.setHeader('Set-Cookie','ed_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');return json(res,200,{ok:true});
  }
  const session=token?await sessions.findActiveByTokenHash(hashToken(token),new Date().toISOString()):null;
  const user=session?await accounts.byId(session.account_id):null;
  if(!user||user.status!=='Aktif')return json(res,401,{ok:false,message:'Sesi tidak valid.'});
  // V129: Temporary/bootstrapped passwords may ONLY access their own
  // identity and password-change endpoint until the password is replaced.
  // Enforce this server-side; the frontend modal is not a security boundary.
  if(user.must_change_password && !(['/api/auth/me','/api/auth/change-password','/api/auth/logout'].includes(url.pathname)))
   return json(res,403,{ok:false,code:'PASSWORD_CHANGE_REQUIRED',message:'Ubah kata sandi sementara sebelum mengakses layanan.'});
  // Profile image is private and scoped to the authenticated account.
  if(url.pathname==='/api/profile/photo'&&req.method==='GET'){
   const result=await pool.query('SELECT mime,content FROM ed_profile_photos WHERE account_id=$1',[user.id]);
   if(!result.rows.length)return json(res,404,{ok:false,message:'Foto profil belum ada.'});
   const photo=result.rows[0];res.writeHead(200,{'Content-Type':photo.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});return res.end(photo.content);
  }
  if(url.pathname==='/api/profile/photo'&&req.method==='POST'){
   if(!await photoUploadLimiter.allow(user.id))return json(res,429,{ok:false,message:'Terlalu banyak unggahan foto. Coba lagi nanti.'});
   const body=await readJson(req);const mime=String(body.mime||'');
   if(!['image/png','image/jpeg','image/webp'].includes(mime))return json(res,400,{ok:false,message:'Gunakan PNG, JPG, atau WEBP.'});
   if(typeof body.data!=='string'||body.data.length>400000||!/^[A-Za-z0-9+/]*={0,2}$/.test(body.data))return json(res,413,{ok:false,message:'Foto maksimal 250 KB.'});
   const content=Buffer.from(body.data,'base64');
   if(!content.length||content.length>250000)return json(res,413,{ok:false,message:'Foto maksimal 250 KB.'});
   const png=content.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
   const jpg=content[0]===255&&content[1]===216&&content[2]===255;
   const webp=content.toString('ascii',0,4)==='RIFF'&&content.toString('ascii',8,12)==='WEBP';
   if(!(mime==='image/png'&&png||mime==='image/jpeg'&&jpg||mime==='image/webp'&&webp))return json(res,400,{ok:false,message:'Format isi foto tidak valid.'});
   await pool.query('INSERT INTO ed_profile_photos(account_id,mime,content,updated_at) VALUES($1,$2,$3,NOW()) ON CONFLICT(account_id) DO UPDATE SET mime=EXCLUDED.mime,content=EXCLUDED.content,updated_at=NOW()',[user.id,mime,content]);
   return json(res,200,{ok:true});
  }
  if(url.pathname==='/api/profile/photo'&&req.method==='DELETE'){
   await pool.query('DELETE FROM ed_profile_photos WHERE account_id=$1',[user.id]);return json(res,200,{ok:true});
  }
  // V132: only the authenticated account can see its own activity and change its display name.
  if(url.pathname==='/api/profile/activity'&&req.method==='GET'){
   const {rows}=await pool.query('SELECT id,action,resource,resource_id,created_at FROM audit_logs WHERE account_id=$1 ORDER BY created_at DESC,id DESC LIMIT 30',[user.id]);
   return json(res,200,{ok:true,data:rows});
  }
  if(url.pathname==='/api/profile'&&req.method==='PATCH'){
   const b=await readJson(req);const name=typeof b.name==='string'?b.name.trim():'';
   if(name.length<2||name.length>120||/[<>\x00-\x1f]/.test(name))return json(res,400,{ok:false,message:'Nama harus 2–120 karakter tanpa karakter kontrol.'});
   const result=await pool.query('UPDATE accounts SET name=$1,updated_at=NOW() WHERE id=$2 RETURNING id,username,name,email,role,status,unit,permissions,must_change_password',[name,user.id]);
   await pool.query('INSERT INTO audit_logs(id,account_id,action,resource,resource_id,detail) VALUES($1,$2,$3,$4,$5,$6::jsonb)',[`audit_${crypto.randomUUID()}`,user.id,'UPDATE_PROFILE','account',user.id,JSON.stringify({fields:['name']})]);
   return json(res,200,{ok:true,user:publicUser(result.rows[0])});
  }
  if(url.pathname==='/api/auth/me'&&req.method==='GET'){await sessions.touch(session.id);return json(res,200,{ok:true,user:publicUser(user)});}
  if(url.pathname==='/api/auth/change-password'&&req.method==='POST'){
   const b=await readJson(req);if(!verifyPassword(b.currentPassword,user.password_hash))return json(res,400,{ok:false,message:'Kata sandi saat ini salah.'});
   if(!validPassword(b.newPassword)||b.newPassword===b.currentPassword)return json(res,400,{ok:false,message:'Kata sandi baru tidak memenuhi syarat.'});
   await accounts.setPasswordHash(user.id,hashPassword(b.newPassword));await sessions.revokeForAccount(user.id,session.id);return json(res,200,{ok:true});
  }
  if(url.pathname==='/api/auth/sessions'&&req.method==='GET')return json(res,200,{ok:true,data:await sessions.listActiveForAccount(user.id,new Date().toISOString())});
  if(/^\/api\/auth\/sessions\/[^/]+$/.test(url.pathname)&&req.method==='DELETE'){
   const id=url.pathname.split('/').pop();if(!await sessions.ownedSession(id,user.id))return json(res,404,{ok:false});await sessions.revokeById(id);return json(res,200,{ok:true});
  }
  if(url.pathname==='/api/admin/reset-notifications'&&req.method==='GET'){
   if(user.role!=='Superadmin')return json(res,403,{ok:false,message:'Hanya Superadmin.'});
   const pending=(await resets.list()).filter(r=>r.status==='Menunggu');
   return json(res,200,{ok:true,count:pending.length,data:pending.map(r=>({id:r.id,name:r.name,username:r.username,requestedAt:r.requested_at}))});
  }
  if(url.pathname==='/api/password-reset-requests'&&req.method==='GET'){
   if(user.role!=='Superadmin')return json(res,403,{ok:false,message:'Hanya Superadmin.'});
   return json(res,200,{ok:true,data:await resets.list()});
  }
  const resolveMatch=url.pathname.match(/^\/api\/password-reset-requests\/([^/]+)\/resolve$/);
  if(resolveMatch&&req.method==='POST'){
   if(user.role!=='Superadmin')return json(res,403,{ok:false,message:'Hanya Superadmin.'});
   const b=await readJson(req);
   if(!validPassword(b.password))return json(res,400,{ok:false,message:'Kata sandi sementara tidak memenuhi syarat.'});
   const resolved=await resets.resolve(resolveMatch[1],hashPassword(b.password),user.id);
   if(!resolved)return json(res,404,{ok:false,message:'Permintaan reset tidak ditemukan atau sudah selesai.'});
   return json(res,200,{ok:true,message:'Kata sandi sementara berhasil dibuat.'});
  }
  const notulenRakomId=url.pathname.match(/^\/api\/notulen-rakom\/(nr2026-[0-9]+)$/);
   if(url.pathname==='/api/notulen-rakom'||notulenRakomId){
    let permissions=user.permissions||[];
    if(typeof permissions==='string'){try{permissions=JSON.parse(permissions)}catch{permissions=[]}}
    const authorized=user.status==='Aktif'&&(user.role==='Superadmin'||String(user.role||'').includes('Admin')||(Array.isArray(permissions)&&permissions.includes('notulen')));
    if(!authorized)return json(res,403,{ok:false,message:'Anda tidak memiliki akses ke Notulen Rakom.'});
    const publicFields='id,tanggal,tanggal_iso,tim_kerja,tim_kerja_kategori,output,arahan_deputi,arahan_direktur,bukti_dukung,status,deadline,progres,source_row';
    if(url.pathname==='/api/notulen-rakom'&&req.method==='GET'){
     const {rows}=await pool.query('SELECT '+publicFields+' FROM public.notulen_rakom ORDER BY tanggal_iso DESC NULLS LAST,source_row ASC');
     return json(res,200,{ok:true,data:rows});
    }

    if(url.pathname==='/api/notulen-rakom'&&req.method==='POST'){
     const body=await readJson(req);
     if(!body||typeof body!=='object'||Array.isArray(body))
      return json(res,400,{ok:false,message:'Format arahan baru tidak valid.'});
     const permitted=new Set(['tanggal_iso','tim_kerja_kategori','arahan_direktur','bukti_dukung','status']);
     if(Object.keys(body).some(key=>!permitted.has(key)))
      return json(res,400,{ok:false,message:'Kolom arahan baru tidak dikenali.'});
     if(Object.values(body).some(value=>typeof value!=='string'))
      return json(res,400,{ok:false,message:'Semua isian harus berupa teks.'});
     const tanggal_iso=String(body.tanggal_iso||'').trim();
     const tim_kerja_kategori=String(body.tim_kerja_kategori||'').trim();
     const arahan_direktur=String(body.arahan_direktur||'').trim();
     const bukti_dukung=String(body.bukti_dukung||'').trim();
     const status=String(body.status||'').trim();
     if(!/^(2026|2027)-\d{2}-\d{2}$/.test(tanggal_iso))
      return json(res,400,{ok:false,message:'Tanggal Rakom harus tahun 2026 atau 2027.'});
     const when=new Date(tanggal_iso+'T00:00:00Z');
     if(!Number.isFinite(when.getTime())||when.toISOString().slice(0,10)!==tanggal_iso)
      return json(res,400,{ok:false,message:'Tanggal Rakom tidak valid.'});
     if(!arahan_direktur||arahan_direktur.length>12000)
      return json(res,400,{ok:false,message:'Arahan Direktur wajib diisi (maksimal 12.000 karakter).'});
     if(!['','PARAMETER','Manajemen Kinerja','PJPK','Rumah Dataku'].includes(tim_kerja_kategori))
      return json(res,400,{ok:false,message:'Tim Kerja tidak tersedia.'});
     if(!['','On Proses','Selesai'].includes(status))
      return json(res,400,{ok:false,message:'Status tidak tersedia.'});
     if(bukti_dukung.length>1500)
      return json(res,400,{ok:false,message:'Tautan bukti terlalu panjang.'});
     if(bukti_dukung){
      let proof;
      try{proof=new URL(bukti_dukung)}catch{return json(res,400,{ok:false,message:'Bukti Dukung bukan URL valid.'})}
      if(proof.protocol!=='https:'||!proof.hostname||proof.username||proof.password)
       return json(res,400,{ok:false,message:'Bukti Dukung harus memakai https://.'});
     }
     const client=await pool.connect();
     try{
      await client.query('BEGIN');
      // Serialize hanya pembuatan arahan baru; seluruh arahan lama tetap utuh.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['notulen_rakom_new_arahan']);
      const next=await client.query('SELECT COALESCE(MAX(source_row),0)+1 AS next_row FROM public.notulen_rakom');
      const source_row=Number(next.rows[0].next_row);
      const id='nr2026-'+Date.now()+String(crypto.randomInt(100000,1000000));
      const created=await client.query(
       'INSERT INTO public.notulen_rakom (id,tanggal,tanggal_iso,tim_kerja,tim_kerja_kategori,arahan_direktur,bukti_dukung,status,source_row,sumber) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING '+publicFields,
       [id,tanggal_iso,tanggal_iso,tim_kerja_kategori,tim_kerja_kategori,arahan_direktur,bukti_dukung,status,source_row,'Input manual portal E-DITRENDUK']
      );
      await client.query('INSERT INTO audit_logs(id,account_id,action,resource,resource_id,detail) VALUES($1,$2,$3,$4,$5,$6::jsonb)',[
       'audit_'+crypto.randomUUID(),user.id,'CREATE','notulen-rakom',id,JSON.stringify({source_row,tanggal_iso})
      ]);
      await client.query('COMMIT');
      return json(res,201,{ok:true,data:created.rows[0]});
     }catch(error){
      try{await client.query('ROLLBACK')}catch(_){}
      throw error;
     }finally{client.release()}
    }
    if(notulenRakomId&&req.method==='PATCH'){
     const body=await readJson(req);
     if(!body||typeof body!=='object'||Array.isArray(body))return json(res,400,{ok:false,message:'Format perubahan tidak valid.'});
     const allowedFields=['tim_kerja_kategori','bukti_dukung','status'];
     const entries=Object.entries(body);
     if(!entries.length||entries.some(([key])=>!allowedFields.includes(key)))return json(res,400,{ok:false,message:'Hanya Tim Kerja, Bukti Dukung, dan Status yang boleh diperbarui.'});
     for(const [field,value] of entries){
      if(typeof value!=='string')return json(res,400,{ok:false,message:'Nilai harus berupa teks.'});
      if(field==='status'&&!['','On Proses','Selesai'].includes(value))return json(res,400,{ok:false,message:'Status tidak tersedia.'});
      if(field==='tim_kerja_kategori'&&!['','PARAMETER','Manajemen Kinerja','PJPK','Rumah Dataku'].includes(value))return json(res,400,{ok:false,message:'Tim Kerja tidak tersedia.'});
      if(field==='bukti_dukung'){
       if(value.length>1500)return json(res,400,{ok:false,message:'Tautan bukti terlalu panjang.'});
       if(value.trim()){
        let parsed;try{parsed=new URL(value.trim())}catch{return json(res,400,{ok:false,message:'Tautan Bukti Dukung tidak valid.'})}
        if(parsed.protocol!=='https:'||!parsed.hostname||parsed.username||parsed.password)
         return json(res,400,{ok:false,message:'Bukti Dukung harus berupa tautan https://.'});
       }
      }
     }
     const fields=entries.map(([field],index)=>field+'=$'+(index+1)).join(',');
     const args=[...entries.map(([,value])=>value),notulenRakomId[1]];
     const result=await pool.query('UPDATE public.notulen_rakom SET '+fields+' WHERE id=$'+args.length+' RETURNING '+publicFields,args);
     if(!result.rows.length)return json(res,404,{ok:false,message:'Arahan tidak ditemukan.'});
     await pool.query('INSERT INTO audit_logs(id,account_id,action,resource,resource_id,detail) VALUES($1,$2,$3,$4,$5,$6::jsonb)',[
      'audit_'+crypto.randomUUID(),user.id,'UPDATE','notulen-rakom',notulenRakomId[1],JSON.stringify({fields:entries.map(([key])=>key)})
     ]);
     return json(res,200,{ok:true,data:result.rows[0]});
    }
    return json(res,405,{ok:false,message:'Metode tidak didukung.'});
   }
  // Pengaturan menu bersama: hanya menambah audit log; tidak memodifikasi data master.
  if(url.pathname==='/api/workspace/menu-settings'){
   const allowedMenu=new Set(['notulen','rakom','monitoring','agenda','fasilitasi','task-deadline','logbook']);
   if(req.method==='GET'){
    const {rows}=await pool.query("SELECT detail FROM audit_logs WHERE action='UPDATE' AND resource='workspace-menu-config' ORDER BY created_at DESC,id DESC LIMIT 1");
    let hidden=['arsip'];
    if(rows.length){
     try{const detail=typeof rows[0].detail==='string'?JSON.parse(rows[0].detail):rows[0].detail;
      if(Array.isArray(detail?.hiddenModules))hidden=[...new Set([...detail.hiddenModules.filter(x=>allowedMenu.has(x)),'arsip'])];
     }catch(_){}
    }
    return json(res,200,{ok:true,data:{hiddenModules:hidden}});
   }
   if(req.method==='PUT'){
    if(user.role!=='Superadmin')return json(res,403,{ok:false,message:'Hanya Superadmin dapat mengatur menu.'});
    const body=await readJson(req);
    if(!Array.isArray(body?.hiddenModules)||body.hiddenModules.length>20||body.hiddenModules.some(x=>x!=='arsip'&&!allowedMenu.has(x)))
     return json(res,400,{ok:false,message:'Daftar menu tidak valid.'});
    const hidden=[...new Set([...body.hiddenModules,'arsip'])];
    await pool.query("INSERT INTO audit_logs(id,account_id,action,resource,resource_id,detail) VALUES($1,$2,'UPDATE','workspace-menu-config','global',$3::jsonb)",['audit_'+crypto.randomUUID(),user.id,JSON.stringify({hiddenModules:hidden})]);
    return json(res,200,{ok:true,data:{hiddenModules:hidden}});
   }
   return json(res,405,{ok:false,message:'Metode tidak didukung.'});
  }
   if(/^\/api\/accounts(?:\/|$)/.test(url.pathname))return admin.handle({req,res,url,user,pool,readJson,json,uid:(p)=>`${p}_${crypto.randomUUID()}`,hashPassword,validPassword});
  if(/^\/api\/fasilitasi\/[a-zA-Z0-9_-]{1,100}\/attachments(?:\/|$)/.test(url.pathname))return fasilitasiAttachment?fasilitasiAttachment({req,res,url,user,readJson,json}):json(res,503,{ok:false,message:'Storage bukti fasilitasi belum tersedia.'});
  if(/^\/api\/agenda\/[a-zA-Z0-9_-]{1,100}\/attachments(?:\/|$)/.test(url.pathname))return attachment?attachment({req,res,url,user,readJson,json}):json(res,503,{ok:false,message:'Storage lampiran belum tersedia.'});
  if(/^\/api\/(agenda|task-deadline)(?:\/|$)/.test(url.pathname))return agenda.handle({req,res,url,user,repo:payload,readJson,json,audit:async(accountId,action,resource,resourceId)=>pool.query('INSERT INTO audit_logs(id,account_id,action,resource,resource_id,detail) VALUES($1,$2,$3,$4,$5,$6::jsonb)',[`audit_${crypto.randomUUID()}`,accountId,action,resource,resourceId,'{}'])});
  if(/^\/api\/(monitoring|logbook|archive|users|disposisi|manajemen-plan|petugas|schedules|fasilitasi)(?:\/|$)/.test(url.pathname)||['/api/bootstrap','/api/dashboard','/api/audit','/api/reminders'].includes(url.pathname))return unified.handle({req,res,url,user,repo:payload,pool,readJson,json});
  if(/^\/api\/notulen-submissions(?:\/|$)/.test(url.pathname))return uploadHandler({req,res,url,user});
  return json(res,404,{ok:false,message:'Endpoint tidak tersedia pada runtime PostgreSQL.'});
 }
 return http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','SAMEORIGIN');res.setHeader('Content-Security-Policy',csp(process.env.NODE_ENV==='production'));
  let url;try{url=new URL(req.url,'http://localhost');}catch{return json(res,400,{ok:false});}
  if(!originAllowed({method:req.method,origin:req.headers.origin,fetchSite:req.headers['sec-fetch-site'],appOrigin:process.env.APP_ORIGIN,isProd:process.env.NODE_ENV==='production',host:req.headers.host,vercelProductionUrl:process.env.VERCEL_PROJECT_PRODUCTION_URL,vercelDeploymentUrl:process.env.VERCEL_URL,vercelBranchUrl:process.env.VERCEL_BRANCH_URL,devOrigins:['http://localhost:3000','http://127.0.0.1:3000']}))return json(res,403,{ok:false,message:'Origin tidak diizinkan.'});
  try{if(url.pathname.startsWith('/api/'))return await api(req,res,url);
   if(!['GET','HEAD'].includes(req.method))return json(res,405,{ok:false});
   const target=resolvePublicFile(__dirname,url.pathname==='/'?'/login.html':url.pathname);
   if(!target){res.writeHead(404);return res.end('Not found');}
   res.writeHead(200,{'Content-Type':target.mime,'X-Content-Type-Options':'nosniff'});
   if(req.method==='HEAD')return res.end();fs.createReadStream(target.file).pipe(res);
  }catch(e){console.error('PostgreSQL runtime error:',e.message);return json(res,e.statusCode||500,{ok:false,message:e.statusCode?e.message:'Kesalahan server.'});}
 });
}
async function start(){
 if(!process.env.DATABASE_URL)throw Error('DATABASE_URL wajib. Tidak ada fallback SQLite.');
 const configErrors=validateProductionEnvironment(process.env);
 if(configErrors.length)throw Error('Konfigurasi produksi tidak siap: '+configErrors.join(' '));

 const gateway=createPostgresReadGateway({connectionString:process.env.DATABASE_URL});
 try{const readiness=await checkPostgresReadiness(gateway.pool);if(!readiness.ok)throw Error('Tabel wajib belum tersedia: '+readiness.missing.join(', '));}catch(e){await gateway.close();throw Error('Migrasi PostgreSQL belum lengkap: '+e.message);}
 // Private local storage for Windows/local testing. Production must use configured Supabase Storage.
 const localStorage=process.env.NODE_ENV!=='production' ? createLocalPrivateStorage({directory:path.resolve(process.env.PRIVATE_STORAGE_DIR||path.join(__dirname,'backend','data','private-uploads'))}) : null;
 const storage=process.env.NOTULEN_STORAGE_PROVIDER==='supabase'?createSupabaseStorage({url:process.env.SUPABASE_URL,key:process.env.SUPABASE_SERVICE_ROLE_KEY,bucket:process.env.SUPABASE_STORAGE_BUCKET||'notulen-private'}):localStorage;
 const attachmentStorage=process.env.SUPABASE_URL&&process.env.SUPABASE_SERVICE_ROLE_KEY?createSupabaseStorage({url:process.env.SUPABASE_URL,key:process.env.SUPABASE_SERVICE_ROLE_KEY,bucket:process.env.AGENDA_STORAGE_BUCKET||'agenda-private'}):localStorage;
 const server=createApp({pool:gateway.pool,storage,attachmentStorage});
 const port=Number(process.env.PORT||3000);
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,()=>{server.off('error',reject);resolve();});});
 console.log(`E-DITRENDUK PostgreSQL-only berjalan: http://localhost:${port}/login.html`);
 for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>server.close(()=>gateway.close().then(()=>process.exit(0))));
 return server;
}
if(require.main===module)start().catch(e=>{console.error('PostgreSQL startup gagal:',e.message);process.exitCode=1;});
module.exports={createApp,start,createWindowLimiter,clientIp};
