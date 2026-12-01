/* Manajemen Plan — independent CONCEPT NOTE records, explicit draft saves. */
(()=>{'use strict';
const $=id=>document.getElementById(id);
const teams=['PARAMETER','PJPK','Manajemen Kinerja','RUMAH DATAKU'];
const statuses=['Selesai','Belum','On Proses'];
const fields={tanggal:'planDate',tim:'planEditTeam',arahan:'planDirection',pic:'planPic',output:'planOutput',status:'planStatus',bukti:'planProof'};
let rows=[],activeId=null,busy=false,editingDateKey=null;
let selectedPlanButir=0;
const pendingDelete=new Set(),pendingNew=[];
const drafts=new Map();
const esc=v=>ED.esc(String(v??''));
const pretty=v=>String(v??'').trim()||'—';
const cell=v=>esc(pretty(v));
const team=v=>teams.find(t=>t.toLowerCase()===String(v||'').trim().toLowerCase())||'';
const displayStatus=v=>{const t=String(v??'').trim().toLocaleLowerCase('id-ID');return t==='selesai'?'Selesai':t==='on proses'||t==='on process'||t==='in progress'?'On Proses':'Belum'};
const statusTone=v=>displayStatus(v)==='Selesai'?'status-done':displayStatus(v)==='On Proses'?'status-progress':'status-pending';
const saved=id=>rows.find(x=>String(x.id)===String(id));
const effective=(row,key)=>Object.prototype.hasOwnProperty.call(drafts.get(String(row.id))||{},key)?drafts.get(String(row.id))[key]:row[key];
const notify=()=>document.dispatchEvent(new Event('workspace-data-updated'));
const stOpts=current=>statuses.map(v=>'<option value="'+v+'"'+(v===displayStatus(current)?' selected':'')+'>'+v+'</option>').join('');
function statusControl(row){const v=effective(row,'status');return '<select class="plan-status-select '+statusTone(v)+'" aria-label="Status arahan" data-status-id="'+esc(row.id)+'">'+stOpts(v)+'</select>'}
function proofControl(row){const value=String(effective(row,'bukti')??'');return '<div class="plan-proof-edit"><input class="plan-proof-input" type="url" maxlength="1500" aria-label="Tautan bukti dukung" data-proof-id="'+esc(row.id)+'" placeholder="https://…" value="'+esc(value)+'">'+(/^https:\/\//i.test(value.trim())?'<a class="plan-proof-link" target="_blank" rel="noopener noreferrer" href="'+esc(value.trim())+'">Buka bukti</a>':'')+'</div>';}
function draft(id,key,value){
 const row=saved(id);if(!row)return;
 const d={...(drafts.get(String(id))||{})};
 const equal=key==='status'?displayStatus(row.status)===value:String(row[key]??'')===String(value);
 if(equal)delete d[key];else d[key]=value;
 if(Object.keys(d).length)drafts.set(String(id),d);else drafts.delete(String(id));
 updateDraftIndicator();
}
function updateDraftIndicator(){
 let total=pendingDelete.size+pendingNew.length;for(const d of drafts.values())total+=Object.keys(d).length;
 $('planSaveDrafts').disabled=busy||!total;
 $('planCancelDrafts').disabled=busy||!total;
 $('planDraftCount').textContent=total?total+' perubahan belum disimpan':'';
}
const months=['januari','februari','maret','april','mei','juni','juli','agustus','september','oktober','november','desember'];
const monthIndex=new Map(months.flatMap((m,i)=>[[m,i+1],[m.slice(0,3),i+1]]).concat([['agt',8],['agu',8],['okt',10],['des',12]]));
function sourceOrder(row){const n=Number(row.sourceRow);return Number.isFinite(n)?n:0}
function dateInfo(value,row){
 const s=String(value??'').trim();if(!s)return null;let y=null,m=null,d=null,q;
 if((q=/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(s))){y=+q[1];m=+q[2];d=+q[3]}
 else if((q=/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(s))){d=+q[1];m=+q[2];y=+q[3]}
 else if((q=/^(\d{1,2})\s+([a-zA-Z]+)\s*(\d{4})?$/i.exec(s))){d=+q[1];m=monthIndex.get(q[2].toLowerCase())||null;y=q[3]?+q[3]:null}
 else if(/^\d{5}(?:\.0)?$/.test(s)){const date=new Date(Date.UTC(1899,11,30)+Math.round(Number(s))*86400000);y=date.getUTCFullYear();m=date.getUTCMonth()+1;d=date.getUTCDate()}
 if(!m||!d){const parsed=Date.parse(s);if(Number.isFinite(parsed)){const date=new Date(parsed);y=date.getFullYear();m=date.getMonth()+1;d=date.getDate()}}
 if(!m||!d||m<1||m>12||d>31)return null;
 if(y===null){const match=String(row?.tahun??row?.year??row?.tahunKegiatan??'').match(/20\d{2}/);y=match?+match[0]:null}
 return {key:y?String(y)+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0'):'unknown-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0'),value:Date.UTC(y||2026,m-1,d)};
}
function groupByDate(items){
 const groups=new Map();
 for(const row of items){
  const parsed=dateInfo(row.tanggal,row),key=parsed?parsed.key:'text-'+String(row.tanggal??'').trim().toLocaleLowerCase('id-ID');
  if(!groups.has(key))groups.set(key,{key,items:[],date:parsed,latestSource:sourceOrder(row)});
  const group=groups.get(key);group.items.push(row);group.latestSource=Math.max(group.latestSource,sourceOrder(row));
 }
 for(const group of groups.values()){group.items.sort((x,y)=>sourceOrder(y)-sourceOrder(x));group.label=String(group.items[0]?.tanggal??'').trim()||'—'}
 return [...groups.values()];
}
// One displayed status per calendar date, while individual records retain their stored status.
// Existing divergent statuses are never silently overwritten; only an explicit selection stages a change.
function dateGroupKey(row){
 const parsed=dateInfo(row.tanggal,row);
 return parsed?parsed.key:'text-'+String(row.tanggal??'').trim().toLocaleLowerCase('id-ID');
}
function rowsForDate(key){return rows.filter(row=>dateGroupKey(row)===key)}
function groupStatusControl(group){
 const dateRows=rowsForDate(group.key);
 const values=[...new Set(dateRows.map(row=>displayStatus(effective(row,'status'))))];
 const shared=values.length===1?values[0]:'';
 const choices=(shared?'':'<option value="" selected disabled>Status beragam</option>')+
  statuses.map(v=>'<option value="'+v+'"'+(v===shared?' selected':'')+'>'+v+'</option>').join('');
 return '<div class="plan-group-status-control"><select class="plan-status-select '+
  (shared?statusTone(shared):'status-mixed')+
  '" data-group-status="'+esc(group.key)+'" aria-label="Status seluruh arahan tanggal '+esc(group.label)+
  '" title="Terapkan ke semua arahan pada tanggal ini">'+choices+'</select>'+
  (shared?'':'<span class="plan-status-hint">Status sebelumnya berbeda</span>')+'</div>';
}

function groupField(group,field){
 const values=[...new Set(rowsForDate(group.key).map(r=>String(effective(r,field)??'')))];
 const mixed=values.length>1,val=mixed?'':values[0]||'';
 const proof=field==='bukti';
 const href=proof&&/^https:\/\//i.test(val.trim())?'<a class="plan-proof-link" target="_blank" rel="noopener noreferrer" href="'+esc(val.trim())+'">Buka bukti</a>':'';
 return '<div class="plan-shared-field"><input class="'+(proof?'plan-proof-input':'plan-pic-input')+'" data-shared-field="'+field+'" data-shared-date="'+esc(group.key)+'" aria-label="'+(proof?'Bukti Dukung':'PIC')+' untuk tanggal '+esc(group.label)+'" placeholder="'+(mixed?'Nilai berbeda — ketik untuk samakan':proof?'https://…':'Nama PIC')+'" value="'+esc(val)+'" maxlength="'+(proof?1500:250)+'">'+href+(mixed?'<small>Data sebelumnya berbeda</small>':'')+'</div>';
}
function registerNewDirection(dateKey){
 const group=rowsForDate(dateKey),reference=group[0];if(!reference)return;
 const added={tanggal:reference.tanggal,tim:'',arahan:'',output:'',pic:String(effective(reference,'pic')??''),status:displayStatus(effective(reference,'status')),bukti:String(effective(reference,'bukti')??'')};
 pendingNew.push({dateKey,added});
 groupEdit(dateKey);
 updateDraftIndicator();
}
function groupEdit(key){
 const match=rowsForDate(key).sort((a,b)=>sourceOrder(a)-sourceOrder(b));
 if(!match.length)return;
 editingDateKey=key;
 const host=$('planGroupEditBody');host.replaceChildren();
 const footerDelete=$('planGroupEditDelete');
 const chooseButir=index=>{
  const points=[...host.querySelectorAll('.plan-edit-point')];
  selectedPlanButir=Math.max(0,Math.min(index,points.length-1));
  points.forEach((p,i)=>p.classList.toggle('is-selected',i===selectedPlanButir));
  const point=points[selectedPlanButir];
  const original=point?.querySelector('.plan-remove-point');
  footerDelete.disabled=!original;
  footerDelete.textContent=(original?.textContent.trim()||'Hapus Arahan')+' · Butir '+(selectedPlanButir+1);
 };
 footerDelete.onclick=()=>{
  const buttons=[...host.querySelectorAll('.plan-remove-point')];
  buttons[selectedPlanButir]?.click();
 };
 
 const note=document.createElement('p');note.className='plan-edit-note';
 note.textContent='Arahan pada tanggal ini dapat diedit, ditambah, atau dihapus. Semua perubahan baru dikirim saat Simpan Perubahan.';
 host.appendChild(note);
 const createPoint=(record,index,isNew=false,newIndex=-1)=>{
  const item=document.createElement('section');item.className='plan-edit-point';
  const heading=document.createElement('strong');heading.className='plan-point-heading';
  heading.textContent='Butir '+(index+1)+(isNew?' · Baru':'');
  const remove=document.createElement('button');remove.type='button';remove.className='btn btn-outline plan-remove-point';
  const id=String(record.id??'');
  const isRemoved=!isNew&&pendingDelete.has(id);
  remove.textContent=isRemoved?'Batalkan hapus':isNew?'Batal tambah':'Hapus arahan';
  remove.onclick=()=>{
   if(isNew){pendingNew.splice(newIndex,1);}
   else if(pendingDelete.has(id)){pendingDelete.delete(id);}
   else if(confirm('Hapus Butir '+(index+1)+' dari tanggal ini saat perubahan disimpan?'))pendingDelete.add(id);
   groupEdit(key);updateDraftIndicator();
  };
  item.classList.toggle('is-removed',isRemoved);
  item.append(heading,remove);
  item.addEventListener('click',()=>chooseButir(index));
  item.addEventListener('focusin',()=>chooseButir(index));
  item.tabIndex=0;
 
  for(const [field,title] of [['tim','Tim Kerja'],['arahan','Arahan Direktur'],['output','Output']]){
   const wrap=document.createElement('label');wrap.textContent=title;
   const control=document.createElement(field==='arahan'?'textarea':'input');
   control.className='field';control.value=String(isNew?record[field]??'':effective(record,field)??'');
   if(field==='arahan')control.rows=3;
   control.disabled=isRemoved;
   control.oninput=()=>{
    if(isNew){record[field]=control.value;updateDraftIndicator()}
    else draft(id,field,control.value);
   };
   wrap.appendChild(control);item.appendChild(wrap);
  }
  host.appendChild(item);
 };
 match.forEach((r,i)=>createPoint(r,i));
 pendingNew.filter(x=>x.dateKey===key).forEach((x,i)=>createPoint(x.added,match.length+i,true,pendingNew.indexOf(x)));
 $('planGroupEditTitle').textContent='Edit · '+match[0].tanggal;

 chooseButir(selectedPlanButir);
 $('planGroupEditAdd').onclick=()=>{
  selectedPlanButir=match.length+pendingNew.filter(x=>x.dateKey===key).length;
  registerNewDirection(key);
 };
 
 ED.open('planGroupEditModal');
 updateDraftIndicator();
}
function paint(){
 const q=$('planSearch').value.trim().toLocaleLowerCase('id-ID'),selectedTeam=$('planTeam').value,selectedYear=$('planYear').value,ascending=$('planSort').dataset.order==='asc';
 const sourceYear=row=>{const match=String(row.tanggal??'').match(/\b20\d{2}\b/)||String(row.tahun??row.year??'').match(/\b20\d{2}\b/);return match?match[0]:''};
 const matches=rows.filter(x=>!pendingDelete.has(String(x.id))&&(!selectedYear||(selectedYear==='unknown'?!sourceYear(x):sourceYear(x)===selectedYear))&&(!selectedTeam||(selectedTeam==='unassigned'?!team(effective(x,'tim')):team(effective(x,'tim'))===selectedTeam))&&(!q||[x.tanggal,x.tim,x.timAsli,effective(x,'arahan'),effective(x,'pic'),effective(x,'output'),effective(x,'status'),effective(x,'bukti')].some(v=>String(v??'').toLocaleLowerCase('id-ID').includes(q))));
 const groups=groupByDate(matches);
 groups.sort((x,y)=>{const a=x.date?.value??Number.NEGATIVE_INFINITY,b=y.date?.value??Number.NEGATIVE_INFINITY;if(a!==b){if(a===Number.NEGATIVE_INFINITY)return 1;if(b===Number.NEGATIVE_INFINITY)return -1;return ascending?a-b:b-a}return y.latestSource-x.latestSource});
 const points=groups.reduce((n,g)=>n+g.items.length,0);
 $('planCount').textContent=groups.length+' tanggal · '+points+' arahan dari '+rows.length+' arahan';
 const htmlRows=[];
 for(const [gIndex,group] of groups.entries()){
  const items=group.items,raw=items[0].timAsli||items[0].tim||'';
  let rakomShown=false;
  items.forEach((row,index)=>{
   const displayTeam=String(effective(row,'tim')||row.timAsli||'').trim();
   const isRakom=displayTeam.toLowerCase()==='rakom';
   const teamName=isRakom&&rakomShown?'':displayTeam;
   if(isRakom)rakomShown=true;
   const first=index===0;
   const singleDate=group.date&&/^20\d{2}-\d{2}-\d{2}$/.test(group.date.key)?group.date.key:group.label;
   // Nine actual cells in every row: avoids table rowspans stretching a long date group
   // and prevents values overflowing into adjacent columns.
   htmlRows.push('<tr class="plan-detail-row '+(first?'plan-date-start':'')+'">'+
    (first?'<td class="plan-group-number">'+(gIndex+1)+'</td><td class="plan-group-date"><span class="plan-date-label">'+cell(singleDate)+'</span></td>':
     '<td class="plan-group-spacer" aria-hidden="true"></td><td class="plan-group-spacer" aria-hidden="true"></td>')+
    '<td class="plan-group-team">'+(teamName?'<span class="plan-team '+(team(displayTeam)?'is-set':'')+'">'+esc(teamName)+'</span>':'')+'</td>'+
    '<td class="plan-arahan">'+cell(effective(row,'arahan'))+'</td>'+
    (first?'<td class="plan-shared-cell">'+groupField(group,'pic')+'</td>':'<td class="plan-group-spacer" aria-hidden="true"></td>')+
    '<td class="plan-output">'+cell(effective(row,'output'))+'</td>'+
    (first?'<td class="plan-group-status">'+groupStatusControl(group)+'</td>'+
     '<td class="plan-proof-cell plan-shared-cell">'+groupField(group,'bukti')+'</td>'+
     '<td class="plan-action plan-shared-cell"><button class="btn btn-outline plan-edit" type="button" data-date-edit="'+esc(group.key)+'">Edit</button></td>':
     '<td class="plan-group-spacer" aria-hidden="true"></td><td class="plan-group-spacer" aria-hidden="true"></td><td class="plan-group-spacer" aria-hidden="true"></td>')+'</tr>');
  });
 }
 $('planBody').innerHTML=htmlRows.join('')||'<tr><td colspan="9">Belum ada arahan sesuai filter.</td></tr>';
 $('planBody').querySelectorAll('[data-date-edit]').forEach(button=>button.onclick=()=>groupEdit(button.dataset.dateEdit));
 $('planBody').querySelectorAll('[data-shared-field]').forEach(input=>input.addEventListener('input',()=>{for(const row of rowsForDate(input.dataset.sharedDate))if(!pendingDelete.has(String(row.id)))draft(row.id,input.dataset.sharedField,input.value);input.parentElement.querySelectorAll('small,a').forEach(el=>el.remove())}));
 $('planBody').querySelectorAll('[data-group-status]').forEach(select=>select.onchange=()=>{
  const value=select.value;if(!statuses.includes(value))return;
  for(const row of rowsForDate(select.dataset.groupStatus))if(!pendingDelete.has(String(row.id)))draft(row.id,'status',value);
  select.className='plan-status-select '+statusTone(value);
  select.closest('.plan-group-status-control')?.querySelector('.plan-status-hint')?.remove();
  updateDraftIndicator();
 });
 updateDraftIndicator();
}
async function load(){
 if((drafts.size||pendingDelete.size||pendingNew.length)&&!confirm('Ada perubahan yang belum disimpan. Muat ulang dan batalkan seluruh draf?'))return;
 try{
  const response=await API.list('manajemen-plan');if(!Array.isArray(response.data))throw Error('Format daftar tidak valid');
  rows=response.data;drafts.clear();pendingNew.length=0;pendingDelete.clear();paint();
 }catch(error){$('planCount').textContent='Gagal memuat: '+error.message;$('planBody').innerHTML='<tr><td colspan="9">Gagal memuat data. Pilih Perbarui untuk mencoba lagi.</td></tr>';}
}
const open=()=>{ED.open('planModal');$('planDirection').focus()};
const close=()=>ED.close('planModal');
function edit(id){
 const x=saved(id);if(!x)return;
 activeId=x.id;$('planModalTitle').textContent='Edit arahan Direktur';
 for(const [key,input] of Object.entries(fields)){
  const v=effective(x,key);
  $(input).value=key==='tim'?team(v):key==='status'?displayStatus(v):String(v??'');
 }
 $('planStatus').className='field plan-status-select '+statusTone($('planStatus').value);open();
}
function fresh(){
 activeId=null;$('planModalTitle').textContent='Tambah arahan Direktur';
 for(const input of Object.values(fields))$(input).value='';
 $('planStatus').value='Belum';
 $('planStatus').className='field plan-status-select status-pending';open();
}
async function saveDrafts(){
 if(busy||(!drafts.size&&!pendingNew.length&&!pendingDelete.size))return;
 const missing=pendingNew.find(x=>!String(x.added.arahan||'').trim());
 if(missing){ED.toast('Arahan baru wajib diisi sebelum disimpan.');return;}
 busy=true;updateDraftIndicator();let count=0,failed=0;
 for(const [id,changes] of [...drafts]){
  if(pendingDelete.has(id))continue;
  try{
   const result=await API.update('manajemen-plan',id,changes);
   const row=saved(id);if(row)Object.assign(row,result.data||changes);
   drafts.delete(id);count++;
  }catch(e){failed++;console.warn('Gagal mengubah arahan:',e.message)}
 }
 for(const item of [...pendingNew]){
  try{
   const response=await API.create('manajemen-plan',{...item.added,sumber:'Manajemen Plan (portal)'});
   rows.push(response.data);pendingNew.splice(pendingNew.indexOf(item),1);count++;
  }catch(e){failed++;console.warn('Gagal menambah arahan:',e.message)}
 }
 for(const id of [...pendingDelete]){
  try{
   await API.remove('manajemen-plan',id);
   rows=rows.filter(row=>String(row.id)!==id);pendingDelete.delete(id);drafts.delete(id);count++;
  }catch(e){failed++;console.warn('Gagal menghapus arahan:',e.message)}
 }
 busy=false;paint();if(count)notify();
 ED.toast(failed?count+' perubahan tersimpan, '+failed+' gagal; draf gagal tetap ada.':count+' perubahan Manajemen Plan tersimpan.');
}
$('planGroupEditClose').onclick=()=>ED.close('planGroupEditModal');$('planGroupEditCancel').onclick=()=>ED.close('planGroupEditModal');$('planGroupEditSave').onclick=async()=>{await saveDrafts();if(!drafts.size&&!pendingNew.length&&!pendingDelete.size)ED.close('planGroupEditModal')};$('planSearch').addEventListener('input',paint);$('planTeam').addEventListener('change',paint);$('planYear').addEventListener('change',paint);$('planSort').addEventListener('click',()=>{const asc=$('planSort').dataset.order!=='asc';$('planSort').dataset.order=asc?'asc':'desc';$('planSort').textContent=asc?'Tanggal terlama ↑':'Tanggal terbaru ↓';$('planSort').setAttribute('aria-label',asc?'Urutkan tanggal dari terlama ke terbaru':'Urutkan tanggal dari terbaru ke terlama');paint()});
$('planReset').onclick=()=>{$('planSearch').value='';$('planTeam').value='';$('planYear').value='';$('planSort').dataset.order='desc';$('planSort').textContent='Tanggal terbaru ↓';$('planSort').setAttribute('aria-label','Urutkan tanggal dari terbaru ke terlama');paint()};
$('planRefresh').onclick=load;$('planAdd').onclick=fresh;
$('planCancel').onclick=close;$('planClose').onclick=close;
$('planSaveDrafts').onclick=saveDrafts;
$('planCancelDrafts').onclick=()=>{if(!(drafts.size||pendingDelete.size||pendingNew.length)||!confirm('Batalkan seluruh perubahan yang belum disimpan?'))return;drafts.clear();pendingDelete.clear();pendingNew.length=0;paint()};
$('planStatus').onchange=()=>{$('planStatus').className='field plan-status-select '+statusTone($('planStatus').value)};

 $('planDelete').onclick=async()=>{
  if(busy)return;
  if(!activeId){
   for(const input of Object.values(fields))$(input).value='';
   $('planStatus').value='Belum';
   ED.toast('Isian yang belum disimpan dibersihkan.');return;
  }
  const id=String(activeId);
  if(!await ED.confirmAction('Hapus arahan Direktur ini?'))return;
  busy=true;$('planDelete').disabled=true;
  try{
   await API.remove('manajemen-plan',id);
   rows=rows.filter(row=>String(row.id)!==id);
   drafts.delete(id);pendingDelete.delete(id);
   activeId=null;close();paint();notify();
   ED.toast('Arahan berhasil dihapus.');
  }catch(error){ED.toast('Gagal menghapus: '+error.message)}
  finally{busy=false;$('planDelete').disabled=false}
 };
 $('planForm').onsubmit=async event=>{
 event.preventDefault();if(busy)return;
 const patch=Object.fromEntries(Object.entries(fields).map(([key,input])=>[key,$(input).value.trim()]));
 if(!patch.arahan)return ED.toast('Arahan Direktur wajib diisi.');
 busy=true;$('planSave').disabled=true;
 try{
  const current=saved(activeId);
  if(current){
   const changes=Object.fromEntries(Object.entries(patch).filter(([key,v])=>key==='status'?displayStatus(effective(current,key))!==v:String(current[key]??'')!==v));
   if(Object.keys(changes).length){
    const response=await API.update('manajemen-plan',current.id,changes);
    Object.assign(current,response.data||changes);
   }
   drafts.delete(String(current.id));
  }else{
   const response=await API.create('manajemen-plan',{...patch,sumber:'Manajemen Plan (portal)'});
   rows.push(response.data);
  }
  close();paint();notify();ED.toast('Manajemen Plan berhasil disimpan.');
 }catch(error){ED.toast('Gagal menyimpan: '+error.message)}
 finally{busy=false;$('planSave').disabled=false;}
};
window.addEventListener('beforeunload',event=>{if(drafts.size||pendingDelete.size||pendingNew.length){event.preventDefault();event.returnValue=''}});
document.addEventListener('layout:ready',load);
})();