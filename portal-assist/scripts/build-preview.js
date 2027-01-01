'use strict';
// Produce a self-contained, offline synthetic UI preview. No live APIs or browser automation.
const fs=require('node:fs'),path=require('node:path');
const {fields,evidence,prepare,selectedAnswers}=require('../src/questionnaire');
const {fixture}=require('../src/fixture');
const {FixtureRunner}=require('../src/runner');
const root=path.join(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const prelude=`
const fields=${JSON.stringify(fields)};
const evidence=${JSON.stringify(evidence)};
const allowed=new Map(fields.map(f=>[f.id,f]));
${prepare.toString()}
${selectedAnswers.toString()}
const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
${fixture.toString()}
${FixtureRunner.toString()}
let demoRunner=null, demoScanId=null, demoDrafts=[], demoSeq=0;
async function api(path,body){
 if(path==='status')return {mode:'fixture',active:!!demoRunner};
 if(path==='start'){demoRunner=new FixtureRunner();return {mode:'fixture',active:true};}
 if(path==='close'){demoRunner=null;demoScanId=null;return {active:false};}
 if(!demoRunner)throw Error('Start a test session');
 if(path==='scan'){demoDrafts=prepare(await demoRunner.scan());demoScanId=String(++demoSeq);return {drafts:demoDrafts,scanId:demoScanId};}
 if(path==='apply'){
  if(body.scanId!==demoScanId)throw Error('Scan the questionnaire again');
  const items=selectedAnswers(demoDrafts,body.selected);demoScanId=null;
  const results=await demoRunner.apply(items);demoDrafts=prepare(await demoRunner.scan());demoScanId=String(++demoSeq);
  return {results,drafts:demoDrafts,scanId:demoScanId};
 }
 throw Error('Unknown preview action');
}
`;
let app=read('public/app.js').replace(/async function api\(path,body\)\{[\s\S]*?\n\}\nfunction el/,'function el');
app=app.replace("frame.src=src;root.append(frame);","frame.srcdoc=fixture(demoRunner?.values||{});root.append(frame);");
let html=read('public/index.html').replace('<link rel="stylesheet" href="/style.css">','<style>'+read('public/style.css')+'</style>').replace('<script src="/app.js" defer></script>','<script>'+prelude+app+'</script>');
html=html.replace('Development workspace','Offline simulation').replace('Development prototype · Synthetic evidence only · No real tender submissions','Offline simulation · Synthetic evidence only · No real portal connection or submissions');
const output=process.argv[2]||path.join(root,'portal-assist-preview.html');fs.writeFileSync(output,html);console.log(output);
