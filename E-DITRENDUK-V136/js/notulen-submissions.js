// Halaman pengumpulan hasil notulensi, mudah disesuaikan saat revisi mentor.
const form=document.getElementById('submissionForm'),statusEl=document.getElementById('submissionStatus');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let submissionRows=[];
function renderSubmissions(){const q=(document.getElementById('submissionSearch')?.value||'').toLowerCase();const order=document.getElementById('submissionOrder')?.value||'desc';const rows=submissionRows.filter(r=>(r.topic+' '+r.meeting_date+' '+r.uploader_name).toLowerCase().includes(q)).sort((a,b)=>order==='asc'?String(a.meeting_date).localeCompare(String(b.meeting_date)):String(b.meeting_date).localeCompare(String(a.meeting_date)));document.getElementById('submissionList').innerHTML=rows.length?rows.map(r=>`<div class="note-card" style="margin-top:12px"><b>${esc(r.topic)}</b><p>${esc(r.meeting_date)} · diunggah ${esc(r.uploader_name)}</p>${r.kind==='link'?`<a href="${esc(r.link_url)}" target="_blank" rel="noopener noreferrer">Buka tautan notulensi</a>`:`<a href="${API.base}/api/notulen-submissions/${encodeURIComponent(r.id)}/file">Unduh ${esc(r.file_name)}</a>`}</div>`).join(''):'Tidak ada hasil notulensi yang cocok.'}
async function loadSubmissions(){try{const result=await API.listNotulenSubmissions();submissionRows=result.data||[];renderSubmissions()}catch(e){document.getElementById('submissionList').textContent=e.message}}
form.addEventListener('submit',async e=>{
 e.preventDefault();
 const raw=document.getElementById('linkUrl').value.trim();
 let url;try{url=new URL(raw);}catch{statusEl.textContent='Tautan tidak valid.';return;}
 if(url.protocol!=='https:'||!url.hostname||url.username||url.password){statusEl.textContent='Gunakan tautan HTTPS yang valid.';return;}
 const btn=document.getElementById('uploadBtn');btn.disabled=true;
 statusEl.textContent='Menyimpan tautan...';
 try{
  await API.submitNotulen({topic:document.getElementById('topic').value,meetingDate:document.getElementById('meetingDate').value,linkUrl:url.href});
  form.reset();statusEl.textContent='Tautan notulensi berhasil dikumpulkan.';await loadSubmissions();
 }catch(err){statusEl.textContent=err.message}finally{btn.disabled=false}
});
document.addEventListener('layout:ready',loadSubmissions);

document.getElementById('submissionSearch').addEventListener('input',renderSubmissions);document.getElementById('submissionOrder').addEventListener('change',renderSubmissions);
