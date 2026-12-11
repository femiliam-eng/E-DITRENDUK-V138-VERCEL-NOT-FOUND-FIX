/* Notulen Rakom — per-arahan classification, HTTPS evidence, and status drafts. */
(()=>{'use strict';
const $=id=>document.getElementById(id),esc=value=>ED.esc(String(value??''));
const teams=['PARAMETER','Manajemen Kinerja','PJPK','Rumah Dataku'];
const statuses=['On Proses','Selesai'];
let rows=[],visible=[],groups=[],page=0,saving=false;
const drafts=new Map(),pageSize=6;
const get=id=>rows.find(row=>String(row.id)===String(id));
const effective=(row,key)=>Object.hasOwn(drafts.get(String(row.id))||{},key)?drafts.get(String(row.id))[key]:row[key];
function inferTeam(raw){
 const value=String(raw??'').trim().replace(/\s+/g,' ').toLocaleLowerCase('id-ID');
 if(/^(tim )?parameter$/.test(value))return 'PARAMETER';
 if(/^(tim )?(manajemen kinerja|mankin)$/.test(value))return 'Manajemen Kinerja';
 if(/^(tim )?pjpk$/.test(value))return 'PJPK';
 if(/^(tim )?(rumah dataku|rumah data|rdk)$/.test(value))return 'Rumah Dataku';
 return '';
}
const teamOf=row=>String(effective(row,'tim_kerja_kategori')||'')||inferTeam(row.tim_kerja);
function normalizedStatus(value){
 const v=String(value??'').trim().toLocaleLowerCase('id-ID');
 return v==='selesai'?'Selesai':v==='on proses'||v==='on process'?'On Proses':'';
}
function statusTone(value){
 const v=normalizedStatus(value);return v==='Selesai'?'nr-done':v==='On Proses'?'nr-progress':'nr-none';
}
function setDraft(id,key,value){
 const row=get(id);if(!row)return;
 const next={...(drafts.get(String(row.id))||{})};
 if(String(row[key]??'')===String(value))delete next[key];else next[key]=value;
 if(Object.keys(next).length)drafts.set(String(row.id),next);else drafts.delete(String(row.id));
 draftIndicator();
}
function draftIndicator(){
 let total=0;for(const data of drafts.values())total+=Object.keys(data).length;
 $('nrSave').disabled=saving||total===0;$('nrCancel').disabled=saving||total===0;
 $('nrDraftCount').textContent=total?total+' perubahan belum disimpan':'';
}
function teamColor(name){
 return name==='PARAMETER'?'nr-team-green':name==='PJPK'?'nr-team-blue':
 name==='Rumah Dataku'?'nr-team-white':name==='Manajemen Kinerja'?'nr-team-purple':'nr-team-unknown';
}
function teamControl(row){
 const value=teamOf(row),raw=String(row.tim_kerja||'').trim();
 return '<div class="nr-team-cell"><select class="nr-team-select '+teamColor(value)+'" data-nr-team="'+esc(row.id)+'" aria-label="Tim Kerja arahan">'+
 '<option value=""'+(!value?' selected':'')+'>Belum ditentukan</option>'+
 teams.map(t=>'<option value="'+esc(t)+'"'+(t===value?' selected':'')+'>'+esc(t)+'</option>').join('')+'</select>'+
 (!value&&raw?'<small class="nr-raw-label">Keterangan sumber: '+esc(raw)+'</small>':'')+'</div>';
}
function statusControl(row){
 const value=normalizedStatus(effective(row,'status'));
 return '<select class="nr-status-select '+statusTone(value)+'" data-nr-status="'+esc(row.id)+'" aria-label="Status arahan">'+
 '<option value=""'+(!value?' selected':'')+'>— Pilih —</option>'+
 statuses.map(s=>'<option value="'+s+'"'+(value===s?' selected':'')+'>'+s+'</option>').join('')+'</select>';
}
function proofControl(row){
 const value=String(effective(row,'bukti_dukung')??''),url=value.trim();
 const link=/^https:\/\//i.test(url)?'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer" class="nr-proof-link">Buka bukti</a>':'';
 return '<div class="nr-proof-cell"><input type="url" inputmode="url" class="nr-proof-input" data-nr-proof="'+esc(row.id)+
 '" aria-label="Link bukti dukung" placeholder="https://…" maxlength="1500" value="'+esc(value)+'">'+link+'</div>';
}
function render(){
 const search=$('nrSearch').value.trim().toLocaleLowerCase('id-ID'),team=$('nrTeam').value,year=$('nrYear').value,asc=$('nrSort').dataset.order==='asc';
 visible=rows.filter(r=>(!team||teamOf(r)===team)&&(!year||String(r.tanggal_iso??'').startsWith(year))&&
 (!search||[r.tanggal,r.tanggal_iso,r.tim_kerja,teamOf(r),r.arahan_direktur,r.arahan_deputi,r.output,effective(r,'bukti_dukung'),effective(r,'status')].some(v=>String(v??'').toLocaleLowerCase('id-ID').includes(search))));
 const byDate=new Map();
 for(const row of visible){const date=row.tanggal_iso||row.tanggal||'—';if(!byDate.has(date))byDate.set(date,[]);byDate.get(date).push(row)}
 groups=[...byDate.entries()].sort(([a],[b])=>asc?a.localeCompare(b):b.localeCompare(a));
 const pages=Math.max(1,Math.ceil(groups.length/pageSize));page=Math.min(page,pages-1);
 const groupPage=groups.slice(page*pageSize,(page+1)*pageSize);
 $('nrBody').innerHTML=groupPage.flatMap(([date,items],groupIndex)=>{
  items.sort((a,b)=>Number(a.source_row)-Number(b.source_row));
  return items.map((row,index)=>
   '<tr class="'+(index===0?'nr-date-start':'')+'">'+
   (index===0?'<td class="nr-row-number" rowspan="'+items.length+'">'+(page*pageSize+groupIndex+1)+'</td>'+
    '<td class="nr-date-cell" rowspan="'+items.length+'">'+esc(date)+'</td>':'')+
   '<td>'+teamControl(row)+'</td>'+
   '<td class="nr-direction">'+esc(String(row.arahan_direktur||row.arahan_deputi||'—').trim())+'</td>'+
   '<td>'+proofControl(row)+'</td><td>'+statusControl(row)+'</td></tr>');
 }).join('')||'<tr><td colspan="6">Tidak ada arahan sesuai filter.</td></tr>';
 $('nrCount').textContent=groups.length+' tanggal · '+visible.length+' dari '+rows.length+' arahan';
 $('nrPageLabel').textContent='Halaman '+(page+1)+' dari '+pages;
 $('nrPrev').disabled=page===0;$('nrNext').disabled=page>=pages-1;
 $('nrBody').querySelectorAll('[data-nr-team]').forEach(select=>select.onchange=()=>{
  setDraft(select.dataset.nrTeam,'tim_kerja_kategori',select.value);
  select.className='nr-team-select '+teamColor(select.value);
 });
 $('nrBody').querySelectorAll('[data-nr-proof]').forEach(input=>input.addEventListener('input',()=>{
  setDraft(input.dataset.nrProof,'bukti_dukung',input.value);
  input.parentElement.querySelector('.nr-proof-link')?.remove();
 }));
 $('nrBody').querySelectorAll('[data-nr-status]').forEach(select=>select.onchange=()=>{
  setDraft(select.dataset.nrStatus,'status',select.value);
  select.className='nr-status-select '+statusTone(select.value);
 });
 draftIndicator();
}
function isValidHttps(value){
 if(!value)return true;
 try{const url=new URL(value);return url.protocol==='https:'&&!!url.hostname&&!url.username&&!url.password&&value.length<=1500}catch{return false}
}
async function save(){
 if(saving||drafts.size===0)return;
 for(const changes of drafts.values()){
  if(Object.hasOwn(changes,'bukti_dukung')&&!isValidHttps(String(changes.bukti_dukung).trim())){
   ED.toast('Bukti Dukung harus berupa URL https:// yang valid.');return;
  }
 }
 saving=true;draftIndicator();let success=0,failed=0;
 for(const [id,changes] of [...drafts]){
  try{
   const result=await API.update('notulen-rakom',id,changes);
   const row=get(id);if(row)Object.assign(row,result.data||changes);
   drafts.delete(id);success++;
  }catch(e){failed++;console.warn('Gagal menyimpan Notulen Rakom',id,e.message)}
 }
 saving=false;render();
 ED.toast(failed?success+' tersimpan; '+failed+' gagal. Draf gagal tetap tersedia.':success+' arahan berhasil disimpan.');
}
function reset(){
 if(drafts.size&&!confirm('Batalkan perubahan Notulen Rakom yang belum disimpan?'))return;
 drafts.clear();render();
}
for(const id of ['nrSearch','nrTeam','nrYear'])$(id).addEventListener(id==='nrSearch'?'input':'change',()=>{page=0;render()});
$('nrSort').onclick=()=>{
 const asc=$('nrSort').dataset.order!=='asc';
 $('nrSort').dataset.order=asc?'asc':'desc';$('nrSort').textContent=asc?'Tanggal terlama ↑':'Tanggal terbaru ↓';
 page=0;render();
};
$('nrReset').onclick=()=>{
 $('nrSearch').value='';$('nrTeam').value='';$('nrYear').value='';
 $('nrSort').dataset.order='desc';$('nrSort').textContent='Tanggal terbaru ↓';page=0;render();
};
$('nrPrev').onclick=()=>{if(page>0){page--;render()}};
$('nrNext').onclick=()=>{if((page+1)*pageSize<groups.length){page++;render()}};
$('nrSave').onclick=save;$('nrCancel').onclick=reset;

/* Tambah Arahan baru. Tidak pernah mengubah baris Notulen Rakom yang sudah ada. */
const addModal=$('nrAddModal'),addForm=$('nrAddForm');
const addFields=['nrAddDate','nrAddTeam','nrAddDirection','nrAddProof','nrAddStatus'];
const closeAdd=()=>{if(!$('nrAddSave').disabled)addModal.classList.remove('open')};
$('nrAdd').onclick=()=>{
 addForm.reset();
 $('nrAddSave').disabled=false;
 addModal.classList.add('open');
 $('nrAddDate').focus();
};
$('nrAddClose').onclick=closeAdd;
$('nrAddCancel').onclick=closeAdd;
addModal.onclick=event=>{if(event.target===addModal)closeAdd()};
$('nrAddClear').onclick=()=>{
 if($('nrAddSave').disabled)return;
 addForm.reset();
 ED.toast('Isian baru telah dibersihkan. Data tersimpan tidak berubah.');
 $('nrAddDate').focus();
};
addForm.onsubmit=async event=>{
 event.preventDefault();
 const button=$('nrAddSave');
 if(button.disabled)return;
 const tanggal_iso=$('nrAddDate').value;
 const tim_kerja_kategori=$('nrAddTeam').value;
 const arahan_direktur=$('nrAddDirection').value.trim();
 const bukti_dukung=$('nrAddProof').value.trim();
 const status=$('nrAddStatus').value;
 if(!/^(2026|2027)-\d{2}-\d{2}$/.test(tanggal_iso)){
  ED.toast('Tanggal Rakom harus berada pada tahun 2026 atau 2027.');return;
 }
 const parsedDate=new Date(tanggal_iso+'T00:00:00Z');
 if(!Number.isFinite(parsedDate.getTime())||parsedDate.toISOString().slice(0,10)!==tanggal_iso){
  ED.toast('Tanggal Rakom tidak valid.');return;
 }
 if(!arahan_direktur){ED.toast('Arahan Direktur wajib diisi.');return;}
 if(bukti_dukung&&!isValidHttps(bukti_dukung)){
  ED.toast('Bukti Dukung harus berupa tautan HTTPS yang valid.');return;
 }
 button.disabled=true;
 button.textContent='Menyimpan…';
 try{
  const response=await API.create('notulen-rakom',{
   tanggal_iso,tim_kerja_kategori,arahan_direktur,bukti_dukung,status
  });
  if(!response?.data?.id)throw Error('Server tidak mengembalikan arahan baru.');
  rows.push(response.data);
  $('nrSearch').value='';
  $('nrTeam').value='';
  $('nrYear').value='';
  $('nrSort').dataset.order='desc';
  $('nrSort').textContent='Tanggal terbaru ↓';
  page=0;
  addForm.reset();
  addModal.classList.remove('open');
  render();
  document.dispatchEvent(new Event('workspace-data-updated'));
  ED.toast('Arahan Notulen Rakom baru berhasil disimpan.');
 }catch(error){
  ED.toast('Gagal menambah arahan: '+error.message);
 }finally{
  button.disabled=false;
  button.textContent='Simpan Arahan';
 }
};

window.addEventListener('beforeunload',event=>{if(drafts.size){event.preventDefault();event.returnValue=''}});
document.addEventListener('layout:ready',async()=>{
 try{
  const result=await API.list('notulen-rakom');if(!Array.isArray(result.data))throw Error('Format data tidak valid');
  rows=result.data;render();
 }catch(e){
  $('nrCount').textContent='Gagal memuat';$('nrBody').innerHTML='<tr><td colspan="6">'+esc(e.message||'Koneksi gagal')+'. Perbarui halaman untuk mencoba lagi.</td></tr>';
 }
},{once:true});
})();