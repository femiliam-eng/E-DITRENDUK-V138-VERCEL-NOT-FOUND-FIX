'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
for(const rel of ['fasilitasi.html','public/fasilitasi.html']){
 const html=fs.readFileSync(path.join(root,rel),'utf8');
 for(const id of ['jenis','jenisFilter']){
  const match=html.match(new RegExp('<select\\b[^>]*\\bid="'+id+'"[^>]*>([\\s\\S]*?)<\\/select>'));
  assert(match,rel+' missing select '+id);
  const audiensi=match[1].match(/<option\s+value="Audiensi">Audiensi<\/option>/g)||[];
  assert.equal(audiensi.length,1,rel+' '+id+' must offer Audiensi exactly once');
 }
 assert(html.includes('js/fasilitasi.js?v=20261210-audiensi'),rel+' must bust cached JS version');
}
const a=fs.readFileSync(path.join(root,'js/fasilitasi.js'),'utf8');
const b=fs.readFileSync(path.join(root,'public/js/fasilitasi.js'),'utf8');
assert.equal(a,b,'Both asset copies must match');
assert(a.includes("for(const id of ['jenis','jenisFilter'])"),'Both selects must be protected against cached markup');
assert(a.includes("new Option('Audiensi','Audiensi')"),'Audiensi fallback option must exist');
console.log('PASS V146: Audiensi appears once in both form and filter, with cache-busting and JS fallback.');
