(function(){
  'use strict';
  var BASE='/.netlify/functions/';
  var UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  window.canaPortalConnections=async function(sb){
    var el=id=>document.getElementById(id);
    var wrap=el('portal-connections');if(!wrap||wrap.dataset.initialised)return;
    wrap.dataset.initialised='true';
    var button=el('portal-connection-action'),status=el('portal-connection-status'),detail=el('portal-connection-detail'),message=el('portal-connection-message');
    var login=el('portal-login'),image=el('portal-browser-frame'),form=el('portal-browser-entry'),input=el('portal-browser-text');
    var controls=['tab','backspace','up','down','enter'].map(name=>el('portal-browser-'+name));
    var ready=false,workerVerified=false,pending=false,busy=false,sessionId=null,frameId=null,connected=false,timer=null;
    function display(label,copy,action){
      status.textContent=label;detail.textContent=copy;button.textContent=action;
      status.classList.toggle('portal-connected',connected);
      status.classList.toggle('portal-pending',!ready||pending);
      button.classList.toggle('portal-secondary',!!sessionId||pending);
    }
    function render(){
      if(connected)display('Signed in','Signed in to the temporary browser session. Tender automation is not enabled yet.','Disconnect');
      else if(sessionId)display('Signing in','Complete sign-in in the secure browser below.','Cancel sign-in');
      else if(ready)display('Not connected','Sign in to your ProContract supplier account.','Connect ProContract');
      else if(pending)display(workerVerified?'Worker ready':'Setup pending',workerVerified?'Secure worker verified. External portal access is not enabled.':'Direct portal access is not available yet.','Cancel request');
      else display(workerVerified?'Worker ready':'Unavailable',workerVerified?'Secure worker verified. External portal access is not enabled.':'Direct portal access is not available yet.','Connect ProContract');
      button.disabled=busy||(!ready&&!pending&&!sessionId);
      login.hidden=!sessionId||connected;
      if(login.hidden){image.hidden=true;image.removeAttribute('src');input.value='';frameId=null;}
      input.disabled=busy||!frameId;form.querySelector('button').disabled=busy||!frameId;
      controls.forEach(c=>c.disabled=busy||!frameId);
      image.setAttribute('aria-disabled',String(busy||!frameId));
    }
    async function api(endpoint,body){
      var auth=await sb.auth.getSession(),token=auth.data?.session?.access_token;
      if(!token)throw Error('Please sign in to Cana again.');
      var opts={method:body?'POST':'GET',headers:{Authorization:'Bearer '+token},cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(30000)};
      if(body){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(body);}
      var res=await fetch(BASE+endpoint,opts);
      if(!res.ok){var err=Error(res.status===404?'Session expired. Please reconnect.':res.status===409?'Browser is busy. Please try again.':res.status===403?'Portal access is not enabled for your account.':'Secure browser unavailable. Please try again.');err.status=res.status;throw err;}
      return res.json();
    }
    function browser(action,more={}){
      return api('portal-assist-browser',{action,portal:'procontract',...more});
    }
    function accept(data){
      if(!data||data.sessionId!==sessionId||!['awaiting_login','connected'].includes(data.status))throw Error('Unexpected browser response.');
      connected=data.status==='connected';
      if(connected){frameId=null;image.removeAttribute('src');input.value='';}
      if(data.status==='awaiting_login'&&UUID.test(data.frameId||'')&&typeof data.image==='string'&&data.image.length<=3400000&&/^[A-Za-z0-9+/]+={0,2}$/.test(data.image)){
        frameId=data.frameId;image.src='data:image/jpeg;base64,'+data.image;image.hidden=false;
      }
    }
    async function refresh(){
      if(!sessionId)return;
      accept(await browser(connected?'status':'frame',{sessionId}));
      if(!connected&&!frameId)accept(await browser('frame',{sessionId}));
    }
    function clear(){
      sessionId=null;frameId=null;connected=false;input.value='';image.removeAttribute('src');image.hidden=true;
      if(timer){clearTimeout(timer);timer=null;}
    }
    function schedule(){
      if(timer)clearTimeout(timer);
      if(sessionId)timer=setTimeout(()=>{if(connected)run(refresh);else schedule();},15000);
    }
    async function run(fn){
      if(busy)return;
      busy=true;message.textContent='';render();
      try{await fn();}
      catch(e){if(e.status===404||e.status===401||e.status===403)clear();message.textContent=e.message||'Unable to connect.';}
      finally{busy=false;render();schedule();}
    }
    async function send(event){
      if(!frameId||!sessionId||connected||busy)return;
      await run(async()=>{
        var id=frameId;frameId=null;
        try{accept(await browser('input',{sessionId,event:{...event,frameId:id}}));}
        catch(e){if(e.status===409||e.status===400)await refresh();throw e;}
        finally{event.text&&delete event.text;}
        if(!connected)await refresh();
      });
    }
    try{
      var data=await api('portal-assist-connections');
      if(data?.eligible!==true)return;
      pending=data.status==='setup_requested';wrap.hidden=false;
      try{
        var availability=await browser('ready');ready=availability.available===true;workerVerified=availability.workerVerified===true;
        if(ready&&UUID.test(availability.session?.sessionId||'')){
          sessionId=availability.session.sessionId;
          accept(availability.session);await refresh();schedule();
        }
      }catch(e){clear();ready=false;}
      render();
    }catch{return;}
    button.addEventListener('click',()=>run(async()=>{
      if(sessionId){await browser('disconnect',{sessionId});clear();return;}
      if(!ready&&pending){await api('portal-assist-connections',{action:'cancel',portal:'procontract'});pending=false;return;}
      if(!ready)return;
      if(!window.confirm('Only sign in to a ProContract account you own or are specifically authorised to operate. Use this only if permitted by your portal agreement. Cana will relay your login input to the remote browser; no automated tender actions will be taken. Continue?'))return;
      var data=await browser('sessions',{confirmOwnAccount:true});
      if(!UUID.test(data?.sessionId||'')||data.status!=='awaiting_login')throw Error('Invalid browser session.');
      sessionId=data.sessionId;await refresh();
    }));
    image.addEventListener('click',e=>{
      if(!frameId||busy)return;
      var r=image.getBoundingClientRect();
      if(r.width<=0||r.height<=0)return;
      var x=Math.max(0,Math.min(1023,Math.floor((e.clientX-r.left)*1024/r.width)));
      var y=Math.max(0,Math.min(767,Math.floor((e.clientY-r.top)*768/r.height)));
      send({type:'click',x,y});
    });
    form.addEventListener('submit',e=>{e.preventDefault();if(busy||!frameId)return;var text=input.value;input.value='';if(text)send({type:'text',text});});
    var events=[{type:'key',key:'Tab'},{type:'key',key:'Backspace'},{type:'scroll',delta:-600},{type:'scroll',delta:600},{type:'key',key:'Enter'}];
    controls.forEach((c,i)=>c.addEventListener('click',()=>send({...events[i]})));
    // Discard all displayed material on page exit. The worker also enforces expiry.
    window.addEventListener('pagehide',()=>{clear();});
  };
})();
