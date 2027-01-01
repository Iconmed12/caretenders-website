'use strict';

const {fields}=require('./questionnaire');
const {fixture}=require('./fixture');
class FixtureRunner {
 constructor(){this.values=Object.create(null);}
 async scan(){return fields.map(f=>({...f,value:this.values[f.id]||''}));}
 async apply(items){
  const results=[];
  for(const f of items){
   if(this.values[f.id]){results.push({id:f.id,ok:false,reason:'Field already populated'});continue;}
   this.values[f.id]=f.value;results.push({id:f.id,ok:true});
  }
  return results;
 }
 async preview(){return fixture(this.values);}
 async close(){}
}
class BrowserRunner {
 constructor(browser,context,page,fixtureUrl){Object.assign(this,{browser,context,page,fixtureUrl});}
 static async open(fixtureUrl){
  const {chromium}=require('playwright');
  // Each session has its own process and context. No stored cookies, credentials or persistent profile.
  const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
  try{
   const context=await browser.newContext({viewport:{width:850,height:1050},acceptDownloads:false,serviceWorkers:'block',javaScriptEnabled:false});
   // Deny every external request, including redirects, and permit only the synthetic fixture.
   await context.route('**/*',route=>route.request().url()===fixtureUrl&&route.request().method()==='GET'?route.continue():route.abort());
   const page=await context.newPage();
   await page.goto(fixtureUrl,{waitUntil:'domcontentloaded',timeout:10000});
   return new BrowserRunner(browser,context,page,fixtureUrl);
  }catch(e){await browser.close();throw e;}
 }
 checkPage(){if(this.page.url()!==this.fixtureUrl) throw new Error('Browser moved outside the test portal');}
 async scan(){
  this.checkPage();
  return this.page.locator('[data-question]').evaluateAll(nodes=>nodes.map(n=>{
   const c=n.querySelector('input,textarea,select'),l=n.querySelector('label');
   return {id:n.dataset.question,label:l.textContent.replace(/\s*\*\s*$/,'').trim(),section:n.dataset.section,type:n.dataset.type,required:n.dataset.required==='true',value:c.type==='checkbox'?(c.checked?'checked':''):c.value,options:c.tagName==='SELECT'?Array.from(c.options,o=>o.value).filter(Boolean):undefined};
  }));
 }
 async apply(items){
  this.checkPage();
  const results=[];
  for(const f of items){
   // Re-read the field before writing. Never overwrite an existing answer.
   const match=(await this.scan()).find(s=>s.id===f.id&&s.label===f.label&&s.type===f.type);
   if(!match||match.value||!['text','textarea','select'].includes(f.type)){results.push({id:f.id,ok:false,reason:'Field changed or unavailable'});continue;}
   const locator=this.page.locator('#'+f.id);
   try{
    if(f.type==='select')await locator.selectOption(f.value,{timeout:3000});else await locator.fill(f.value,{timeout:3000});
    results.push({id:f.id,ok:await locator.inputValue()===f.value});
   }catch{results.push({id:f.id,ok:false,reason:'Portal did not accept this answer'});}
  }
  return results;
 }
 async preview(){this.checkPage();return this.page.screenshot({type:'png',fullPage:true,timeout:10000});}
 async close(){await this.browser.close();}
}
module.exports={FixtureRunner,BrowserRunner};
