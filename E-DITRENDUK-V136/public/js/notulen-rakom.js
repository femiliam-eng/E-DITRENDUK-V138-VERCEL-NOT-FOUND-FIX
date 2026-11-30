/* Protected Notulen Rakom: server-side source data, not embedded into public static assets. */
(()=>{'use strict';
const $=id=>document.getElementById(id),esc=v=>ED.esc(String(v??''));
const safe=v=>String(v??'').trim()||'—';
let rows=[],groups=[],page=0;const perPage=7;
function grouped(list){
 const map=new Map();
 for(const row of list){const key=row.tanggal_iso||row.tanggal||'Tidak diketahui';if(!map.has(key))map.set(key,{key,items:[]});map.get(key).items.push(row)}
 return [...map.values()].map(g=>({...g,items:g.items.sort((a,b)=>a.source_row-b.source_row)}));
}
function render(){
 const q=$('nrSearch').value.trim().toLocaleLowerCase('id-ID'),team=$('nrTeam').value,year=$('nrYear').value,ascending=$('nrSort').dataset.order==='asc';
 const found=rows.filter(x=>(!team||x.tim_kerja===team)&&(!year||String(x.tanggal_iso||'').startsWith(year))&&(!q||[x.tanggal,x.tanggal_iso,x.tim_kerja,x.output,x.arahan_deputi,x.arahan_direktur,x.bukti_dukung,x.status,x.deadline,x.progres].some(v=>String(v??'').toLocaleLowerCase('id-ID').includes(q))));
 groups=grouped(found).sort((a,b)=>ascending?a.key.localeCompare(b.key):b.key.localeCompare(a.key));
 const maxPage=Math.max(1,Math.ceil(groups.length/perPage));page=Math.min(page,maxPage-1);
 const show=groups.slice(page*perPage,(page+1)*perPage);
 const stack=(items,key)=>'<div class="nr-stack">'+items.map(x=>'<p>'+esc(safe(x[key]))+'</p>').join('')+'</div>';
 $('nrBody').innerHTML=show.map((group,i)=>{
  const item=group.items;
  const links='<div class="nr-stack">'+item.map(x=>{
   const v=String(x.bukti_dukung??'').trim();
   return '<p>'+(/^https:\/\//i.test(v)?'<a href="'+esc(v)+'" rel="noopener noreferrer" target="_blank">Buka bukti</a>':esc(safe(v)))+'</p>';
  }).join('')+'</div>';
  return '<tr><td class="nr-strong">'+(page*perPage+i+1)+'</td><td class="nr-strong">'+esc(safe(group.key))+'</td>'+
   '<td>'+stack(item,'tim_kerja')+'</td><td>'+stack(item,'output')+'</td><td>'+stack(item,'arahan_direktur')+'</td>'+
   '<td>'+links+'</td><td>'+stack(item,'status')+'</td><td>'+stack(item,'deadline')+'</td><td>'+stack(item,'progres')+'</td></tr>';
 }).join('')||'<tr><td colspan="9">Tidak ada catatan sesuai filter.</td></tr>';
 $('nrCount').textContent=groups.length+' tanggal · '+found.length+' arahan';
 $('nrPageLabel').textContent='Halaman '+(page+1)+' dari '+maxPage;
 $('nrPrev').disabled=page===0;$('nrNext').disabled=page===maxPage-1;
}
for(const id of ['nrSearch','nrTeam','nrYear'])$(id).addEventListener(id==='nrSearch'?'input':'change',()=>{page=0;render()});
$('nrReset').onclick=()=>{$('nrSearch').value='';$('nrTeam').value='';$('nrYear').value='';$('nrSort').dataset.order='desc';$('nrSort').textContent='Tanggal terbaru ↓';page=0;render()};
$('nrSort').onclick=()=>{const asc=$('nrSort').dataset.order!=='asc';$('nrSort').dataset.order=asc?'asc':'desc';$('nrSort').textContent=asc?'Tanggal terlama ↑':'Tanggal terbaru ↓';page=0;render()};
$('nrPrev').onclick=()=>{if(page>0){page--;render()}};
$('nrNext').onclick=()=>{if(page+1<Math.ceil(groups.length/perPage)){page++;render()}};
document.addEventListener('layout:ready',async()=>{
 try{
  const resp=await API.list('notulen-rakom');
  if(!Array.isArray(resp.data))throw Error('Format data tidak valid');
  rows=resp.data;
  const teams=[...new Set(rows.map(x=>x.tim_kerja).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'id'));
  for(const value of teams){const o=document.createElement('option');o.value=value;o.textContent=value;$('nrTeam').appendChild(o)}
  render();
 }catch(e){$('nrCount').textContent='Gagal memuat';$('nrBody').innerHTML='<tr><td colspan="9">'+esc(e.message||'Koneksi gagal')+'. Muat ulang halaman untuk mencoba kembali.</td></tr>'}
},{once:true});
})();