'use strict';
const assert=require('node:assert/strict');
const {createPostgresPrivateAttachmentStorage,createPostgresAttachmentChunkStore}=require('../backend/postgres-private-attachments');
const {createHandler}=require('../backend/agenda-attachments');
(async()=>{
 const files=new Map(),parts=new Map();
 const pool={async query(sql,args=[]){
  if(sql.startsWith('INSERT INTO ed_private_attachment_blobs')){if(files.has(args[0]))throw Error('Duplicate');files.set(args[0],args[2]);return {rows:[]};}
  if(sql.startsWith('SELECT content FROM ed_private_attachment_blobs'))return {rows:files.has(args[0])?[{content:files.get(args[0])}]:[]};
  if(sql.startsWith('DELETE FROM ed_private_attachment_blobs')){files.delete(args[0]);return {rows:[]};}
  if(sql.startsWith('DELETE FROM ed_attachment_upload_chunks WHERE created_at'))return {rows:[]};
  if(sql.startsWith('INSERT INTO ed_attachment_upload_chunks')){const key=args[0]+':'+args[1];if(!parts.has(key))parts.set(key,{upload_id:args[0],part_index:args[1],owner_id:args[2],resource:args[3],resource_id:args[4],total_chunks:args[5],file_name:args[6],mime_type:args[7],file_type:args[8],content:args[9]});return {rows:[]};}
  if(sql.startsWith('SELECT part_index,owner_id,resource,resource_id,total_chunks'))return {rows:[...parts.values()].filter(x=>x.upload_id===args[0]).sort((a,b)=>a.part_index-b.part_index)};
  if(sql.startsWith('DELETE FROM ed_attachment_upload_chunks WHERE upload_id')){for(const [k,v] of parts)if(v.upload_id===args[0])parts.delete(k);return {rows:[]};}
  throw Error('Unexpected SQL '+sql);
 }};
 const storage=createPostgresPrivateAttachmentStorage(pool),chunkStore=createPostgresAttachmentChunkStore(pool);
 const fileBytes=Buffer.from([255,216,255,11,22,33,44,55,66,77,88,99]);
 const encoded=fileBytes.toString('base64'),uploadId=require('node:crypto').randomUUID();
 const row={id:'agd_1',attachments:[]};
 const repo={get:async()=>({payload:JSON.stringify(row)}),update:async(_t,_id,payload)=>{Object.assign(row,payload);return payload;}};
 const handler=createHandler({repo,storage,chunkStore});
 const body={fileName:'10September.jpeg',type:'Surat Undangan',mimeType:'image/jpeg',chunked:true,uploadId,totalChunks:2};
 const user={id:'employee_1',status:'Aktif',role:'Pegawai',permissions:['agenda']};
 const call=async(index,who=user)=>{
  const res={status:0,body:null};
  const json=(r,status,data)=>{r.status=status;r.body=data;return data};
  await handler({req:{method:'POST'},res,url:new URL('https://x.test/api/agenda/agd_1/attachments'),user:who,readJson:async()=>({...body,chunkIndex:index,fileBase64:index===0?encoded.slice(0,8):encoded.slice(8)}),json});
  return res;
 };
 assert.equal((await call(0,{...user,permissions:[]})).status,403);
 assert.equal((await call(0)).status,202);
 const saved=await call(1);
 assert.equal(saved.status,201);
 assert.equal(row.attachments.length,1);
 assert.equal(row.attachments[0].fileName,'10September.jpeg');
 assert.deepEqual(await storage.get(row.attachments[0].key),fileBytes);
 assert.equal(parts.size,0);
 assert.equal(saved.body.data.key,undefined);
 // Upload a full 5 MiB JPEG using the same ~375 KiB binary chunks as the browser.
 const fullBytes=Buffer.alloc(5*1024*1024,0x5a);
 fullBytes[0]=255;fullBytes[1]=216;fullBytes[2]=255;
 const fullEncoded=fullBytes.toString('base64');
 const fullId=require('node:crypto').randomUUID(),chunkSize=500000;
 const count=Math.ceil(fullEncoded.length/chunkSize);
 assert(count>1&&count<=20);
 for(let i=0;i<count;i++){
  const response={status:0,body:null};
  const json=(r,status,data)=>{r.status=status;r.body=data;return data};
  const payload={fileName:'surat-besar.jpeg',mimeType:'image/jpeg',type:'Surat Undangan',
    chunked:true,uploadId:fullId,chunkIndex:i,totalChunks:count,
    fileBase64:fullEncoded.slice(i*chunkSize,(i+1)*chunkSize)};
  await handler({req:{method:'POST'},res:response,
    url:new URL('https://example.test/api/agenda/agd_1/attachments'),
    user,readJson:async()=>payload,json});
  assert.equal(response.status,i===count-1?201:202,'Chunk '+i+' must be accepted: '+JSON.stringify(response.body));
 }
 assert.equal(row.attachments.length,2,'A 5 MiB file should become one attachment');
 assert.equal(row.attachments[1].size,5*1024*1024);
 assert.deepEqual(await storage.get(row.attachments[1].key),fullBytes);
 assert.equal(parts.size,0,'All successful upload chunks cleaned up');
 console.log('PASS V145 private attachment fallback, JPEG extension, chunks, auth and cleanup');
})().catch(e=>{console.error(e);process.exitCode=1});
