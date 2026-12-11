'use strict';
const assert=require('node:assert/strict');
const {handle,addressedToUser}=require('../backend/postgres-unified-handler');
const fs=require('node:fs');
const path=require('node:path');
const today=()=>{
 const fmt=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'});
 const p=fmt.formatToParts(new Date()),val=k=>p.find(x=>x.type===k).value;
 return val('year')+'-'+val('month')+'-'+val('day');
};
const alice={id:'user-a',username:'alice',name:'Alice Smith',status:'Aktif',role:'Pegawai',permissions:['agenda','task-deadline']};
const bob={id:'user-b',username:'bob',name:'Bob',status:'Aktif',role:'Pegawai',permissions:['agenda','task-deadline']};
const admin={id:'admin-1',username:'admin',name:'Admin',status:'Aktif',role:'Superadmin',permissions:[]};
const date=today();
const rec=x=>({payload:JSON.stringify(x)});
const source={
 agenda_kegiatan:[
  rec({id:'agd-a',kegiatan:'Agenda untuk Alice',tanggal:date,disposisi:'Alice Smith'}),
  rec({id:'agd-b',kegiatan:'Agenda untuk Bob',tanggal:date,disposisi:'Bob'}),
  rec({id:'agd-general',kegiatan:'Rapat Umum',tanggal:date,disposisi:'Disampaikan kepada seluruh tim'}),
  rec({id:'agd-alice-other',kegiatan:'Agenda untuk User B',tanggal:date,accountId:'user-b'}),
  rec({id:'agd-done',kegiatan:'Selesai',tanggal:date,disposisi:'Alice Smith',status:'Selesai'})
 ],
 task_deadline:[
  rec({id:'tsk-a',tugas:'Tugas Alice',deadline:date,assignedTo:'alice',status:'Not yet'}),
  rec({id:'tsk-b',tugas:'Tugas Bob',deadline:date,assignedTo:'user-b',status:'Not yet'}),
  rec({id:'tsk-array',tugas:'Bersama',deadline:date,assignedTo:['alice','bob'],status:'Not yet'}),
  rec({id:'tsk-general',tugas:'Tanpa penugasan',deadline:date,status:'Not yet'}),
  rec({id:'tsk-done',tugas:'Tugas Alice selesai',deadline:date,assignedTo:'alice',status:'Done'})
 ]
};
const repo={list:async table=>source[table]||[]};
async function run(user){
 return handle({req:{method:'GET'},res:{},url:new URL('https://example.org/api/reminders'),user,repo,pool:{},readJson:async()=>({}),json:(_res,status,body)=>({status,body})});
}
(async()=>{
 assert(addressedToUser({assignedTo:['bob','alice']},alice,['assignedTo']));
 assert(!addressedToUser({disposisi:'Arahan rapat agar Alice Smith melakukan ...'},alice,['disposisi']));
 const a=await run(alice),b=await run(bob),ad=await run(admin);
 assert.equal(a.status,200);assert.equal(b.status,200);assert.equal(ad.status,200);
 assert.deepEqual(a.body.data.map(x=>x.id).sort(),['agd-a','tsk-a','tsk-array']);
 assert.deepEqual(b.body.data.map(x=>x.id).sort(),['agd-alice-other','agd-b','tsk-array','tsk-b']);
 assert.equal(ad.body.data.length,0,'Superadmin must not receive all user work reminders by default');
 const restricted=await run({...alice,id:'user-other',username:'other',name:'Other',permissions:['fasilitasi']});
 assert.equal(restricted.status,200);assert.deepEqual(restricted.body.data,[]);
 const css=fs.readFileSync(path.join(__dirname,'../css/fasilitasi-v132.css'),'utf8');
 const publicCss=fs.readFileSync(path.join(__dirname,'../public/css/fasilitasi-v132.css'),'utf8');
 assert.equal(publicCss,css,'public and root Fasilitasi styles must match so all accounts see the same panel');
 assert(css.includes('#notifList .notif-item')&&css.includes('overflow-y:auto'));
 assert(css.includes('background:#fff!important;color:#20324d!important'),'notification buttons must remain readable white cards');
 assert(css.includes('color:#485a73!important'),'notification details must remain legible');
 for(const file of ['fasilitasi.html','public/fasilitasi.html']){
  const html=fs.readFileSync(path.join(__dirname,'..',file),'utf8');
  assert(html.includes('css/fasilitasi-v132.css?v=20261210-notifikasi-v2'));
 }
 console.log('PASS V147: personal notification scopes, no cross-account leaks, readable Fasilitasi popup');
})().catch(e=>{console.error(e);process.exitCode=1});
