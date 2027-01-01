'use strict';
const {createHmac,createHash,timingSafeEqual,randomBytes}=require('node:crypto');
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WINDOW=30_000;
function secretKey(value){
 if(typeof value!=='string'||!/^[0-9a-f]{64}$/i.test(value))throw Error('A 32-byte hexadecimal worker signing key is required');
 return Buffer.from(value,'hex');
}
function canonical(method,path,body,time,nonce){
 return [method,path,time,nonce,createHash('sha256').update(body).digest('hex')].join('\n');
}
function sign(key,method,path,body,time=Date.now(),nonce=randomBytes(24).toString('hex')){
 return {'x-cana-time':String(time),'x-cana-nonce':nonce,'x-cana-signature':createHmac('sha256',key).update(canonical(method,path,body,time,nonce)).digest('hex')};
}
function verifier(key,{clock=Date.now,maxNonces=10000}={}){
 const seen=new Map();
 return (method,path,body,headers)=>{
  const time=headers['x-cana-time'],nonce=headers['x-cana-nonce'],sig=headers['x-cana-signature'],now=clock();
  if(typeof time!=='string'||!/^\d{13}$/.test(time)||Math.abs(now-Number(time))>WINDOW||typeof nonce!=='string'||!/^[0-9a-f]{48}$/.test(nonce)||typeof sig!=='string'||!/^[0-9a-f]{64}$/.test(sig))return false;
  const expected=sign(key,method,path,body,time,nonce)['x-cana-signature'];
  if(!timingSafeEqual(Buffer.from(sig,'hex'),Buffer.from(expected,'hex')))return false;
  for(const [n,expires] of seen)if(expires<=now)seen.delete(n);
  if(seen.has(nonce)||seen.size>=maxNonces)return false;
  seen.set(nonce,Number(time)+WINDOW+1);return true;
 };
}
function owner(value){
 if(!value||!ID.test(value.userId||'')||!ID.test(value.orgId||''))throw Error('Invalid account');
 return {userId:value.userId.toLowerCase(),orgId:value.orgId.toLowerCase()};
}
module.exports={ID,secretKey,sign,verifier,owner};
