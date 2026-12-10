'use strict';
const assert=require('node:assert/strict');
const {createAttachmentStorageRouter}=require('../backend/attachment-storage-router');
const {createPostgresPrivateAttachmentStorage}=require('../backend/postgres-private-attachments');
const {createHandler}=require('../backend/agenda-attachments');
const key1='att_15da910f-543e-46b7-b1d7-50181f45e29e.pdf';
const key2='att_11111111-2222-4333-8444-555555555555.pdf';
const stored=new Map([[key1,Buffer.from('%PDF-1.4 legacy bytes')]]);
const primaryObjects=new Map([[key2,Buffer.from('%PDF-1.4 primary bytes')]]);
const events=[];
const pool={async query(sql,args=[]){
  if(sql.startsWith('SELECT 1 FROM ed_private_attachment_blobs'))return {rows:stored.has(args[0])?[{exists:1}]:[]};
  if(sql.startsWith('SELECT content FROM ed_private_attachment_blobs'))return {rows:stored.has(args[0])?[{content:stored.get(args[0])}]:[]};
  if(sql.startsWith('DELETE FROM ed_private_attachment_blobs')){stored.delete(args[0]);return {rows:[]};}
  throw new Error('Unexpected SQL in test: '+sql);
}};
const primary={
 async get(key){events.push('primary_get');if(!primaryObjects.has(key))throw Error('Supabase Storage HTTP 404');return primaryObjects.get(key);},
 async put(key,bytes){events.push('primary_put');primaryObjects.set(key,bytes);},
 async remove(key){events.push('primary_remove');primaryObjects.delete(key);}
};
(async()=>{
 const storage=createAttachmentStorageRouter({pool,primary,postgres:createPostgresPrivateAttachmentStorage(pool)});
 assert.deepEqual(await storage.get(key1),stored.get(key1),'Legacy file must come from private PostgreSQL when bucket is empty');
 assert.deepEqual(events,[],'Do not call Supabase Storage for legacy file');
 assert.deepEqual(await storage.get(key2),primaryObjects.get(key2),'New file must come from primary storage');
 const thirdKey='att_aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.pdf';
 await storage.put(thirdKey,Buffer.from('%PDF-1.4 test'),'application/pdf');
 assert(primaryObjects.has(thirdKey),'New file upload must continue using configured primary');
 const row={id:'agd_1',attachments:[{id:'att_15da910f-543e-46b7-b1d7-50181f45e29e',key:key1,fileName:'Undangan.pdf',mimeType:'application/pdf',extension:'pdf'}]};
 const repo={get:async()=>({payload:JSON.stringify(row)})};
 const handler=createHandler({repo,storage});
 const req={method:'GET'},url=new URL('https://example.test/api/agenda/agd_1/attachments/'+row.attachments[0].id+'/file');
 const res={status:0,headers:null,data:null,writeHead(status,headers){this.status=status;this.headers=headers;},end(data){this.data=data;return data;}};
 await handler({req,res,url,user:{id:'test-user',status:'Aktif',role:'Pegawai',permissions:['agenda']},
   json:(_res,status,data)=>{res.status=status;res.data=data;return data;}});
 assert.equal(res.status,200,'GET authorized legacy attachment must succeed');
 assert.equal(res.headers['Content-Type'],'application/pdf');
 assert.deepEqual(res.data,stored.get(key1),'GET must return the original unchanged bytes');
 const denied={status:0};
 await handler({req,res:denied,url,user:{id:'test-user',status:'Aktif',role:'Pegawai',permissions:[]},
   json:(_res,status,data)=>{denied.status=status;return data;}});
 assert.equal(denied.status,403,'Unpermitted user must be denied attachment');
 await storage.remove(key1);
 assert.equal(stored.has(key1),false,'Legacy deletion must target PostgreSQL only');
 await storage.remove(key2);
 assert.equal(primaryObjects.has(key2),false,'Primary deletion must target Supabase only');
 assert(events.includes('primary_get')&&events.includes('primary_put')&&events.includes('primary_remove'));
 console.log('PASS V148: legacy PDF read/download, primary routing, authorization, unchanged upload behavior');
})().catch(e=>{console.error(e);process.exitCode=1});
