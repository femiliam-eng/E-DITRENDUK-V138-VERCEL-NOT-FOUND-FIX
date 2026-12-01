/* Revisi 1 Dec 2026: static interface and draft-safety gates.
 * Run: npm run revisi-1dec26-test
 * Do not use as a replacement for authenticated browser QA.
 */
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=p=>fs.readFileSync(p,'utf8');
const program=p=>{const code=read(p);new vm.Script(code,{filename:p});return code};
const plan=program('js/management-plan.js');
const monitoring=program('js/rev14-monitoring.js');
const moduleUi=program('js/rev1dec-ui.js');
const rakom=program('js/notulen-rakom.js');
const layout=program('js/layout.js');
const planHtml=read('rakom.html'),monitorHtml=read('monitoring.html'),
 archiveHtml=read('arsip.html'),wfhHtml=read('logbook.html'),rakomHtml=read('notulen-rakom.html');
const nav=read('css/nav-notulensi.css'),wfhStyles=read('css/rev1dec-ui.css');
assert(plan.includes('plan-detail-row'),'Manajemen Plan must align output with each direction');
assert(plan.includes('plan-group-spacer'),'Use explicit blank cells to avoid row spans');
assert(!/rowspan=['"]/.test(plan),'No merged cells in Manajemen Plan date groups');
assert(plan.includes('plan-date-label'),'Dates must render inside a non-overflowing label');
assert(plan.includes('rakomShown'),'Show repeated Rakom label once per date');
assert(plan.includes("registerNewDirection(key)")&&plan.includes("pendingDelete.add(id)"),'Group edit must add and delete');
assert(plan.includes("API.remove('manajemen-plan',id)"),'Delete action must reach API only on save');
assert(plan.includes('pendingDelete.size+pendingNew.length'),'Track unsaved adds/deletes');
assert(!plan.includes("textContent='Butir '+(record.sourceRow||record.id)"),'Never show opaque technical ID');
assert(planHtml.includes('id="planGroupEditAdd"'),'Edit modal has add-direction action');
assert(monitoring.includes("API.create('monitoring'"),'Monitoring create must persist');
assert(monitorHtml.includes('id="monitorAddForm"'),'Monitoring create modal missing');
for(const field of ['arcNomor','arcKode','arcItem','arcUraian','arcTanggal','arcJumlah','arcKet','arcKeamanan','arcAkses','arcAktif','arcInaktif','arcMedia','arcNasib'])
 assert(archiveHtml.includes('id="'+field+'"'),field+' missing in archive form');
assert(!archiveHtml.includes('Daftar Isi Berkas 2026'),'Remove hard-coded 2026');
assert(moduleUi.includes("API.create('archive'"),'Archive creation must persist');
assert(moduleUi.includes('wfh-month-row')&&moduleUi.includes('periodInfo('),'WFH must group by month with dates');
assert(wfhHtml.includes('Tanggal / Periode'),'WFH date column heading missing');
for(const color of ['nr-team-green','nr-team-blue','nr-team-white','nr-team-purple'])assert(read('css/notulen-rakom.css').includes(color),'Missing '+color);
assert(rakom.includes("setDraft(select.dataset.nrTeam,'tim_kerja_kategori'"),'Rakom team category must use draft save');
assert(rakomHtml.includes('<th>Tanggal Rakom</th>'),'Rakom date columns missing');
assert(layout.includes('ed-unified-save')&&nav.includes('button.ed-unified-save'),'Unified save style missing');
const compareFiles=['rakom.html','monitoring.html','logbook.html','arsip.html','notulen-rakom.html',
 'js/management-plan.js','js/rev14-monitoring.js','js/rev1dec-ui.js','js/notulen-rakom.js','js/layout.js',
 'css/plan-polish.css','css/rev1dec-ui.css','css/nav-notulensi.css','css/notulen-rakom.css'];
for(const file of compareFiles)assert.equal(read(file),read('public/'+file),'Source and public mismatch: '+file);
console.log('Revisi 1 Desember 2026: all static assertions and JavaScript syntax pass.');
