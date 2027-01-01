(function(){
  'use strict';
  var ENDPOINT='/.netlify/functions/portal-assist-connections';
  var running=false;
  window.canaPortalConnections=async function(sb){
    var wrap=document.getElementById('portal-connections');
    if(!wrap)return;
    var button=document.getElementById('portal-connection-action');
    var status=document.getElementById('portal-connection-status');
    var detail=document.getElementById('portal-connection-detail');
    var message=document.getElementById('portal-connection-message');
    var current='not_connected';
    function render(data){
      if(!data||data.eligible!==true){wrap.hidden=true;return;}
      if(!['not_connected','setup_requested'].includes(data.status)){wrap.hidden=true;return;}
      current=data.status;
      var pending=current==='setup_requested';
      status.textContent=pending?'Setup requested':'Not connected';
      status.classList.toggle('portal-pending',pending);
      detail.textContent=pending?'Connection setup is awaiting completion. No portal access has been granted.':'Request secure connection setup. Direct portal access is not yet available.';
      button.textContent=pending?'Cancel request':'Request connection';
      button.classList.toggle('portal-secondary',pending);
      wrap.hidden=false;
    }
    async function request(action){
      var auth=await sb.auth.getSession();
      var token=auth.data?.session?.access_token;
      if(!token)throw Error('Please sign in again.');
      var options={method:action?'POST':'GET',headers:{Authorization:'Bearer '+token},cache:'no-store'};
      if(action){options.headers['Content-Type']='application/json';options.body=JSON.stringify({action:action,portal:'procontract'});}
      var res=await fetch(ENDPOINT,options);
      if(res.status===401||res.status===403){wrap.hidden=true;return null;}
      if(!res.ok)throw Error('Could not update the connection. Please try again.');
      return res.json();
    }
    try {render(await request());}catch(e){return;}
    if(wrap.hidden)return;
    button.addEventListener('click',async function(){
      if(running)return;
      running=true;button.disabled=true;message.textContent='';
      try{
        var action=current==='setup_requested'?'cancel':'request';
        var data=await request(action);render(data);
        if(data?.eligible)message.textContent=action==='request'?'Connection setup requested. Direct portal access is not yet available.':'Setup request cancelled.';
      }catch(e){message.textContent=e.message;}
      finally{running=false;button.disabled=false;}
    });
  };
})();
