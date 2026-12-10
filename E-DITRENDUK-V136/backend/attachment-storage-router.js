'use strict';
// Attachment keys created on a Preview database may live in private PostgreSQL,
// even after Supabase Storage becomes configured. Read and delete each object
// from its actual store; keep new uploads on the configured primary store.
const KEY=/^att_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:pdf|docx|jpg|png)$/i;
function createAttachmentStorageRouter({pool,primary,postgres}){
 if(!pool||typeof pool.query!=='function'||!primary||!postgres)throw Error('Konfigurasi storage lampiran tidak lengkap.');
 async function storedInPostgres(key){
  if(!KEY.test(String(key)))throw Error('Kunci lampiran tidak valid.');
  const {rows}=await pool.query('SELECT 1 FROM ed_private_attachment_blobs WHERE object_key=$1 LIMIT 1',[key]);
  return rows.length>0;
 }
 return Object.freeze({
  async get(key){return (await storedInPostgres(key))?postgres.get(key):primary.get(key);},
  async put(key,bytes,mime){return primary.put(key,bytes,mime);},
  async remove(key){return (await storedInPostgres(key))?postgres.remove(key):primary.remove(key);}
 });
}
module.exports={createAttachmentStorageRouter};
