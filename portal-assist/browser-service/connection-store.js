'use strict';
// Encrypted, owner-bound, time-limited cookie snapshots. No password or browser profile.
const fs=require('node:fs/promises');
const path=require('node:path');
const {createCipheriv,createDecipheriv,randomBytes}=require('node:crypto');
const {owner,ID}=require('./auth');
const LIMIT=7*24*60*60_000;
function cookieList(cookies){
 if(!Array.isArray(cookies)||cookies.length>100)throw Error('Invalid cookies');
 return cookies.filter(c=>c&&['procontract.due-north.com','.procontract.due-north.com','due-north.com','.due-north.com'].includes(c.domain)&&typeof c.name==='string'&&typeof c.value==='string'&&c.name.length<=256&&c.value.length<=16384&&typeof c.path==='string'&&typeof c.expires==='number'&&Number.isFinite(c.expires)).map(c=>({name:c.name,value:c.value,domain:c.domain,path:c.path,expires:c.expires,httpOnly:!!c.httpOnly,secure:!!c.secure,sameSite:['Strict','Lax','None'].includes(c.sameSite)?c.sameSite:'Lax'}));
}
class ConnectionStore{
 constructor({dir,key,clock=Date.now}){
  if(!Buffer.isBuffer(key)||key.length!==32)throw Error('Invalid connection encryption key');
  Object.assign(this,{dir,key,clock});
 }
 file(actor){const a=owner(actor);return path.join(this.dir,a.orgId+'_'+a.userId+'.enc');}
 aad(actor){const a=owner(actor);return Buffer.from('cana-procontract-v1:'+a.orgId+':'+a.userId);}
 async save(actor,{id,expires,cookies}){
  if(!ID.test(id)||!Number.isFinite(expires)||expires<=this.clock()||expires>this.clock()+LIMIT)throw Error('Invalid connection');
  const safe=cookieList(cookies);
  if(!safe.length)throw Error('No portal cookies to retain');
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',this.key,iv);
  cipher.setAAD(this.aad(actor));
  const data=Buffer.concat([cipher.update(JSON.stringify({id,expires,cookies:safe})),cipher.final()]);
  const file=this.file(actor),tmp=file+'.'+randomBytes(8).toString('hex')+'.tmp';
  await fs.mkdir(this.dir,{recursive:true,mode:0o700});
  try{await fs.writeFile(tmp,Buffer.concat([iv,cipher.getAuthTag(),data]),{mode:0o600,flag:'wx'});await fs.rename(tmp,file);const created=new Date(expires-LIMIT);await fs.utimes(file,created,created);}
  finally{await fs.rm(tmp,{force:true});}
 }
 async load(actor){
  let blob;try{blob=await fs.readFile(this.file(actor));}catch(e){if(e.code==='ENOENT')return null;throw e;}
  try{
   if(blob.length<29||blob.length>2_000_000)throw Error('Invalid snapshot');
   const decipher=createDecipheriv('aes-256-gcm',this.key,blob.subarray(0,12));
   decipher.setAAD(this.aad(actor));decipher.setAuthTag(blob.subarray(12,28));
   const result=JSON.parse(Buffer.concat([decipher.update(blob.subarray(28)),decipher.final()]).toString('utf8'));
   if(!ID.test(result.id)||!Number.isFinite(result.expires)||result.expires<=this.clock())throw Error('Expired snapshot');
   result.cookies=cookieList(result.cookies).filter(c=>c.expires===-1||c.expires>this.clock()/1000);
   if(!result.cookies.length)throw Error('Expired cookies');
   return result;
  }catch{await this.remove(actor);return null;}
 }
 async remove(actor){await fs.rm(this.file(actor),{force:true});}
 async sweep(){
  let files;try{files=await fs.readdir(this.dir);}catch(e){if(e.code==='ENOENT')return;throw e;}
  for(const f of files){const m=/^([0-9a-f-]{36})_([0-9a-f-]{36})\.enc$/.exec(f);if(m&&ID.test(m[1])&&ID.test(m[2])){
    const file=path.join(this.dir,f);try{const st=await fs.stat(file);if(st.mtimeMs+LIMIT<this.clock())await fs.rm(file,{force:true});}catch(e){if(e.code!=='ENOENT')throw e;}
  }}
 }

}
module.exports={ConnectionStore,LIMIT,cookieList};
