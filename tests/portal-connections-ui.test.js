'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../public/portal-connections.js'),'utf8');
function fixture(eligible){
  const ids=['portal-connections','portal-connection-action','portal-connection-status','portal-connection-detail','portal-connection-message'];
  const nodes=Object.fromEntries(ids.map(id=>[id,{hidden:id==='portal-connections',classList:{toggle(){}},addEventListener(k,fn){this[k]=fn;}}]));
  let status='not_connected';const requests=[];
  const context={window:{},document:{getElementById:id=>nodes[id]},fetch:async(u,o)=>{
    requests.push({u,o});
    if(o.body){status=JSON.parse(o.body).action==='request'?'setup_requested':'not_connected';}
    return {ok:true,json:async()=>({eligible,status})};
  }};
  vm.runInNewContext(source,context);
  const init=()=>context.window.canaPortalConnections({auth:{getSession:async()=>({data:{session:{access_token:'test-token'}}})}});
  return {nodes,requests,init};
}
test('active member sees status, setup and cancellation; no credentials collected',async()=>{
  const {nodes,requests,init}=fixture(true);await init();
  assert.equal(nodes['portal-connections'].hidden,false);
  const button=nodes['portal-connection-action'];
  assert.equal(button.textContent,'Request connection');
  await button.click();assert.equal(nodes['portal-connection-status'].textContent,'Setup requested');assert.equal(button.textContent,'Cancel request');
  await button.click();assert.equal(nodes['portal-connection-status'].textContent,'Not connected');
  assert.equal(requests.length,3);
  assert.deepEqual(JSON.parse(requests[1].o.body),{action:'request',portal:'procontract'});
});
test('disabled feature does not show controls',async()=>{
  const {nodes,init}=fixture(false);await init();
  assert.equal(nodes['portal-connections'].hidden,true);
  assert.equal(nodes['portal-connection-action'].click,undefined);
});
