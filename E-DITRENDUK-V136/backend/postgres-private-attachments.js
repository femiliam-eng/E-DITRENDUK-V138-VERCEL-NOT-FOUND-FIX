'use strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validKey=/^att_[a-f0-9-]{36}\.(pdf|docx|jpg|png)$/i;
const base64=/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const maxBytes=5*1024*1024;
function createPostgresPrivateAttachmentStorage(pool){
 if(!pool||typeof pool.query!=='function')throw Error('Koneksi PostgreSQL belum tersedia.');
 return Object.freeze({
  async put(key,bytes,mime){
   if(!validKey.test(String(key))||!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>maxBytes)throw Error('Lampiran tidak valid atau melebihi 5 MB.');
   if(!['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png'].includes(mime))throw Error('Format lampiran tidak didukung.');
   await pool.query('INSERT INTO ed_private_attachment_blobs(object_key,mime_type,content) VALUES($1,$2,$3)',[key,mime,bytes]);
  },
  async get(key){
   if(!validKey.test(String(key)))throw Error('Kunci lampiran tidak valid.');
   const {rows}=await pool.query('SELECT content FROM ed_private_attachment_blobs WHERE object_key=$1',[key]);
   if(!rows[0])throw Error('Lampiran tidak ditemukan.');
   return rows[0].content;
  },
  async remove(key){
   if(!validKey.test(String(key)))throw Error('Kunci lampiran tidak valid.');
   await pool.query('DELETE FROM ed_private_attachment_blobs WHERE object_key=$1',[key]);
  }
 });
}
function createPostgresAttachmentChunkStore(pool){
 if(!pool||typeof pool.query!=='function')throw Error('Koneksi PostgreSQL belum tersedia.');
 return Object.freeze({
  async add(p){
   if(!uuid.test(String(p.uploadId))||!Number.isInteger(p.chunkIndex)||!Number.isInteger(p.totalChunks)||p.totalChunks<1||p.totalChunks>20||p.chunkIndex<0||p.chunkIndex>=p.totalChunks)throw Error('Indeks unggahan tidak valid.');
   if(!['agenda','fasilitasi'].includes(p.resource)||!/^[a-zA-Z0-9_-]{1,100}$/.test(String(p.recordId))||!/^[a-zA-Z0-9_-]{1,100}$/.test(String(p.ownerId)))throw Error('Identitas unggahan tidak valid.');
   if(typeof p.fileBase64!=='string'||p.fileBase64.length<4||p.fileBase64.length>520000||p.fileBase64.length%4!==0||!base64.test(p.fileBase64))throw Error('Potongan file tidak valid.');
   if(typeof p.fileName!=='string'||p.fileName.length>150||!p.fileName||typeof p.mimeType!=='string'||p.mimeType.length>125||typeof p.type!=='string'||p.type.length>80)throw Error('Metadata unggahan tidak valid.');
   const bytes=Buffer.from(p.fileBase64,'base64');
   if(bytes.length<1||bytes.length>390000||bytes.toString('base64')!==p.fileBase64)throw Error('Potongan file terlalu besar atau tidak valid.');
   if(p.chunkIndex===0)await pool.query("DELETE FROM ed_attachment_upload_chunks WHERE created_at < now() - interval '24 hours'");
   await pool.query('INSERT INTO ed_attachment_upload_chunks(upload_id,part_index,owner_id,resource,resource_id,total_chunks,file_name,mime_type,file_type,content) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (upload_id,part_index) DO NOTHING',
     [p.uploadId,p.chunkIndex,p.ownerId,p.resource,p.recordId,p.totalChunks,p.fileName,p.mimeType,p.type,bytes]);
   if(p.chunkIndex!==p.totalChunks-1)return {complete:false,received:p.chunkIndex+1,total:p.totalChunks};
   const {rows}=await pool.query('SELECT part_index,owner_id,resource,resource_id,total_chunks,file_name,mime_type,file_type,content FROM ed_attachment_upload_chunks WHERE upload_id=$1 ORDER BY part_index',[p.uploadId]);
   if(rows.length!==p.totalChunks)throw Error('Unggahan belum lengkap. Coba unggah ulang.');
   for(let i=0;i<rows.length;i++){
    const r=rows[i];
    if(r.part_index!==i||r.owner_id!==p.ownerId||r.resource!==p.resource||r.resource_id!==p.recordId||r.total_chunks!==p.totalChunks||r.file_name!==p.fileName||r.mime_type!==p.mimeType||r.file_type!==p.type)throw Error('Potongan unggahan tidak cocok.');
   }
   const content=Buffer.concat(rows.map(r=>r.content));
   if(content.length>maxBytes||content.length<1)throw Error('Ukuran lampiran melebihi 5 MB.');
   return {complete:true,bytes:content,received:p.totalChunks,total:p.totalChunks};
  },
  async clear(p){await pool.query('DELETE FROM ed_attachment_upload_chunks WHERE upload_id=$1 AND owner_id=$2 AND resource=$3 AND resource_id=$4',[p.uploadId,p.ownerId,p.resource,p.recordId]);}
 });
}
module.exports={createPostgresPrivateAttachmentStorage,createPostgresAttachmentChunkStore};
