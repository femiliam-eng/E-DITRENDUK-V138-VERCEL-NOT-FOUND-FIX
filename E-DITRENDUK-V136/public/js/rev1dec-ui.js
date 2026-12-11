/* 1 Dec: Output WFH month grouping and accurate archive form.
 * This file extends existing page scripts without rewriting their persistence handlers. */
(function(){
 'use strict';
 const monthNames=['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
 const monthMap=new Map(monthNames.map((name,index)=>[name.toLowerCase(),index+1]));
 function periodInfo(value){
  const original=String(value??'').trim();
  const match=original.match(/(\d{1,2})\s+(Januari|Februari|Maret|April|Mei|Juni|Juli|Agustus|September|Oktober|November|Desember)\s+(20\d{2})/i);
  if(match){const day=+match[1],month=monthMap.get(match[2].toLowerCase()),year=+match[3],stamp=new Date(Date.UTC(year,month-1,day));if(stamp.getUTCDate()===day)return {group:year+'-'+String(month).padStart(2,'0'),title:monthNames[month-1]+' '+year,date:stamp.toISOString().slice(0,10)}}
  const monthOnly=original.match(/(Januari|Februari|Maret|April|Mei|Juni|Juli|Agustus|September|Oktober|November|Desember)/i);
  const year=original.match(/20\d{2}/);
  if(monthOnly){const month=monthMap.get(monthOnly[1].toLowerCase());return {group:(year?year[0]:'?')+'-'+String(month).padStart(2,'0'),title:monthNames[month-1]+' '+(year?year[0]:'(tahun belum pasti)'),date:original}}
  if(/^20\d{2}-\d{2}-\d{2}$/.test(original)){const d=new Date(original+'T00:00:00Z');return {group:original.slice(0,7),title:monthNames[d.getUTCMonth()]+' '+d.getUTCFullYear(),date:original}}
  return {group:'unknown',title:'Periode belum terklasifikasi',date:original||'—'};
 }
 if(typeof window.pageLogbook==='function'){
  const original=window.pageLogbook;
  window.pageLogbook=function(){
   original();
   const body=document.getElementById('logBody');if(!body)return;
   if(body.__monthObserver)body.__monthObserver.disconnect();
   function groupMonths(){
    if(body.querySelector('.wfh-month-row'))return;
    const trs=[...body.querySelectorAll(':scope > tr')].filter(tr=>tr.querySelector('select.log-status'));
    if(!trs.length)return;
    const byId=new Map((window.EXCEL_DATA?.logbook||[]).map(r=>[String(r.id),r]));
    const metadata=trs.map(tr=>{
     const id=tr.querySelector('select.log-status')?.dataset.id,row=byId.get(String(id));
     return {tr,period:periodInfo(row?.tanggal||row?.periode||''),id};
    });
    const count=new Map();for(const item of metadata)count.set(item.period.group,(count.get(item.period.group)||0)+1);
    const seen=new Set();
    for(const item of metadata){
     const td=item.tr.cells[1];
     if(td){td.textContent=item.period.date;td.classList.add('wfh-date-text')}
     const key=item.period.group;
     if(!seen.has(key)){
      const group=document.createElement('tr');group.className='wfh-month-row';
      const cell=document.createElement('td');cell.colSpan=7;
      const title=document.createElement('strong');title.textContent=item.period.title;
      const summary=document.createElement('span');summary.textContent=count.get(key)+' aktivitas';
      cell.append(title,summary);group.appendChild(cell);
      item.tr.before(group);seen.add(key);
     }
    }
   }
   const observer=new MutationObserver(()=>{if(!body.querySelector('.wfh-month-row'))groupMonths()});
   observer.observe(body,{childList:true});
   body.__monthObserver=observer;groupMonths();
  };
 }
 if(typeof window.pageArsip==='function'){
  const original=window.pageArsip;
  window.pageArsip=function(){
   original();
   const modal=document.getElementById('archiveModal'),save=document.getElementById('saveArchive');
   if(!modal||!save)return;
   save.textContent='Simpan Arsip';
   save.onclick=async()=>{
    if(save.disabled)return;
    const value=id=>document.getElementById(id)?.value.trim()||'';
    if(!value('arcNomor')||!value('arcUraian')||!value('arcTanggal'))return ED.toast('Nomor berkas, uraian, dan tanggal wajib diisi.');
    const data={nomor:value('arcNomor'),kode:value('arcKode'),item:value('arcItem'),uraian:value('arcUraian'),
     tanggal:value('arcTanggal'),jumlah:value('arcJumlah'),ket:value('arcKet'),keamanan:value('arcKeamanan'),
     akses:value('arcAkses'),aktif:value('arcAktif'),inaktif:value('arcInaktif'),media:value('arcMedia'),nasib:value('arcNasib')};
    save.disabled=true;
    try{
     const result=await API.create('archive',data);
     if(!result?.data?.id)throw Error('Arsip baru tidak dikembalikan server.');
     window.EXCEL_DATA.archive.unshift(result.data);
     ED.close('archiveModal');
     document.querySelector('#archiveModal .form-grid')?.querySelectorAll('input,textarea').forEach(el=>el.value='');
     document.getElementById('archiveDateSort')?.dispatchEvent(new Event('change'));
     document.dispatchEvent(new Event('workspace-data-updated'));
     ED.toast('Arsip berhasil disimpan.');
    }catch(e){ED.toast('Gagal menyimpan arsip: '+e.message)}finally{save.disabled=false}
   };
  };
 }
})();
