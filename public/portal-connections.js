(function(){
  'use strict';
  var BASE='/.netlify/functions/';
  var UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  window.canaPortalConnections=async function(sb){
    var el=id=>document.getElementById(id);
    var wrap=el('portal-connections');if(!wrap||wrap.dataset.initialised)return;
    wrap.dataset.initialised='true';
    var button=el('portal-connection-action'),status=el('portal-connection-status'),detail=el('portal-connection-detail'),message=el('portal-connection-message');
    var login=el('portal-login'),image=el('portal-browser-frame'),input=el('portal-browser-text'),feedback=el('portal-browser-feedback');
    var queue=[],drainTimer=null,composing=false,nativeMode=false;
    var nativeForm=el('portal-native-form'),nativeUser=el('portal-native-user'),nativePass=el('portal-native-pass'),nativeSubmit=el('portal-native-submit'),surface=el('portal-browser-surface');
    var sentinel='\u200b';
    var ready=false,workerVerified=false,pending=false,busy=false,sessionId=null,frameId=null,connected=false,verifying=false,saved=false,persistent=false,persistentSupported=false,timer=null;
    function display(label,copy,action){
      status.textContent=label;detail.textContent=copy;button.textContent=action;
      status.classList.toggle('portal-connected',connected);
      status.classList.toggle('portal-pending',!ready||pending);
      button.classList.toggle('portal-secondary',!!sessionId||pending);
    }
    function render(){
      if(connected)display('Signed in',persistent?'Connection verified. Cana can restore this saved session until ProContract expires it.':'Signed in to the temporary browser session. Tender automation is not enabled yet.','Disconnect');
      else if(saved)display('Connection saved','Your connection is retained securely. ProContract may require you to sign in again when Cana uses it.','Disconnect');
      else if(verifying)display('Verifying sign-in','ProContract opened its supplier dashboard. Cana is checking the connection; please do not enter your password again.','Cancel sign-in');
      else if(sessionId)display('Signing in','Complete sign-in in the secure browser below.','Cancel sign-in');
      else if(ready)display('Not connected','Sign in to your ProContract supplier account.','Connect ProContract');
      else if(pending)display(workerVerified?'Worker ready':'Setup pending',workerVerified?'Secure worker verified. External portal access is not enabled.':'Direct portal access is not available yet.','Cancel request');
      else display(workerVerified?'Worker ready':'Unavailable',workerVerified?'Secure worker verified. External portal access is not enabled.':'Direct portal access is not available yet.','Connect ProContract');
      button.disabled=busy||(!ready&&!pending&&!sessionId);
      login.hidden=!sessionId||connected||verifying||saved;
      if(login.hidden){image.hidden=true;image.removeAttribute('src');input.blur();input.value='';frameId=null;queue=[];feedback.textContent='';}
      input.disabled=login.hidden||nativeMode;
      nativeForm.hidden=login.hidden||!nativeMode;
      nativeUser.disabled=nativePass.disabled=nativeSubmit.disabled=busy||login.hidden||!nativeMode||!frameId;
      surface.classList.toggle('portal-native-mode',nativeMode&&!login.hidden);
      if(login.hidden){nativeUser.value='';nativePass.value='';nativeMode=false;}
      image.setAttribute('aria-disabled',String(login.hidden||image.hidden));
    }
    async function api(endpoint,body){
      var auth=await sb.auth.getSession(),token=auth.data?.session?.access_token;
      if(!token)throw Error('Please sign in to Cana again.');
      var opts={method:body?'POST':'GET',headers:{Authorization:'Bearer '+token},cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(30000)};
      if(body){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(body);}
      var res=await fetch(BASE+endpoint,opts);
      if(!res.ok){
        var payload=await res.json().catch(()=>({}));
        var unexpected=payload?.error==='ProContract returned an unrecognised page. Sign-in was not verified.';
        var err=Error(unexpected?payload.error:res.status===404?'Session ended. Please reconnect.':res.status===409?'Browser is busy. Please wait.':res.status===403?'Portal access is not enabled for your account.':res.status===429?'Too many attempts. Please wait before reconnecting.':'Secure browser unavailable. Sign-in could not be confirmed.');
        err.status=res.status;throw err;
      }
      return res.json();
    }
    function browser(action,more={}){
      return api('portal-assist-browser',{action,portal:'procontract',...more});
    }
    function accept(data){
      if(!data||data.sessionId!==sessionId||!['awaiting_login','connected','verification_pending','saved'].includes(data.status))throw Error('Unexpected browser response.');
      connected=data.status==='connected';verifying=data.status==='verification_pending';saved=data.status==='saved';persistent=data.persistent===true;
      if(connected||verifying||saved){frameId=null;image.removeAttribute('src');input.value='';nativeUser.value='';nativePass.value='';queue=[];nativeMode=false;}
      if(data.status==='awaiting_login'&&UUID.test(data.frameId||'')&&typeof data.image==='string'&&data.image.length<=3400000&&/^[A-Za-z0-9+/]+={0,2}$/.test(data.image)){
        frameId=data.frameId;image.src='data:image/jpeg;base64,'+data.image;image.hidden=false;
        configureNative(data.loginForm);
      }
    }
    function configureNative(geometry){
      var entries=[['username',nativeUser],['password',nativePass],['submit',nativeSubmit]];
      nativeMode=entries.every(([id])=>{
        var b=geometry?.[id];
        return b&&[b.x,b.y,b.width,b.height].every(Number.isFinite)&&b.x>=0&&b.y>=0&&b.width>=8&&b.height>=8&&b.x+b.width<=1024&&b.y+b.height<=768;
      });
      if(!nativeMode)return;
      for(var [id,element] of entries){
        var b=geometry[id];Object.assign(element.style,{left:b.x/1024*100+'%',top:b.y/768*100+'%',width:b.width/1024*100+'%',height:b.height/768*100+'%'});
      }
      input.blur();input.value='';
    }
    async function refresh(){
      if(!sessionId||saved)return;
      accept(await browser(connected||verifying?'status':'frame',{sessionId}));
      if(!connected&&!verifying&&!frameId)accept(await browser('frame',{sessionId}));
    }
    function clear(){
      sessionId=null;frameId=null;connected=false;verifying=false;saved=false;persistent=false;queue=[];input.value='';input.blur();image.removeAttribute('src');image.hidden=true;
      if(drainTimer){clearTimeout(drainTimer);drainTimer=null;}
      if(timer){clearTimeout(timer);timer=null;}
    }
    function schedule(){
      if(timer)clearTimeout(timer);
      if(sessionId&&!saved)timer=setTimeout(()=>{if(connected||verifying)run(refresh);else schedule();},verifying?5000:15000);
    }
    async function run(fn){
      if(busy)return;
      busy=true;message.textContent='';render();
      try{await fn();}
      catch(e){if(e.status===404){clear();await restoreReady(false).catch(()=>{});}else if(e.status===401||e.status===403)clear();message.textContent=saved?'Connection saved. It will be checked before use.':e.message||'Unable to connect.';}
      finally{busy=false;render();schedule();scheduleDrain();}
    }
    function scheduleDrain(delay=0){
      if(drainTimer||busy||!queue.length||!sessionId||connected)return;
      drainTimer=setTimeout(()=>{drainTimer=null;drain();},delay);
    }
    function enqueue(event){
      if(!sessionId||connected||image.hidden)return;
      if(event.type==='text'){
        if(!event.text||event.text.length>1024||/[\x00-\x1f\x7f]/.test(event.text)){feedback.textContent='Please enter ordinary text only (maximum 1,024 characters).';return;}
        var last=queue[queue.length-1];
        if(last?.type==='text'&&last.text.length+event.text.length<=1024){last.text+=event.text;scheduleDrain(75);return;}
      }
      if(queue.length>=64){feedback.textContent='Please wait for your typing to catch up.';return;}
      queue.push(event);
      feedback.textContent=event.type==='login'?'Signing in…':event.type==='click'?'Updating portal…':'Sending input…';
      scheduleDrain(event.type==='text'?75:0);
    }
    async function drain(){
      if(busy||!queue.length||!sessionId||connected)return;
      if(!frameId){queue=[];feedback.textContent='Click the field again once the browser has refreshed.';await run(refresh);return;}
      var event=queue.shift();
      await run(async()=>{
        var id=frameId;frameId=null;
        try{
          accept(await browser('input',{sessionId,event:{...event,frameId:id}}));
          if(!connected&&!verifying){
            if(event.type==='click')await new Promise(resolve=>setTimeout(resolve,300));
            await refresh();
          }
          if(!queue.length&&!connected&&!verifying)feedback.textContent=event.type==='login'?'ProContract has not confirmed sign-in. Check the message on the page.':event.type==='click'?'':'Input sent.';
        }catch(e){
          queue=[];
          // An uncertain login must not be automatically resubmitted.
          try{if(sessionId&&!connected)await refresh();}
          catch(recovery){if([401,403,404].includes(recovery.status)||e.status===503){clear();var ended=Error(e.message+' The browser session has ended.');ended.status=404;throw ended;}}
          if(connected||verifying)return;
          feedback.textContent=event.type==='login'?'Sign-in could not be verified. Do not submit again until the portal is ready.':'The portal did not confirm the action.';
          throw e;
        }finally{if(event.type==='text')event.text='';if(event.type==='login'){event.username='';event.password='';}}
      });
    }
    function resetCapture(){
      input.value=sentinel;
      try{input.setSelectionRange(1,1);}catch{}
    }
    function captureAt(x,y){
      input.style.left=x+'px';input.style.top=y+'px';
      resetCapture();
      input.focus({preventScroll:true});
    }
    function forwardKey(e){
      if(!sessionId||connected||image.hidden||e.isComposing)return;
      if(e.key==='Escape'){e.preventDefault();input.blur();return;}
      if(e.ctrlKey||e.metaKey||e.altKey)return;
      if(['Tab','Enter','Backspace','Delete','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key)){
        e.preventDefault();
        enqueue({type:'key',key:e.key==='Tab'&&e.shiftKey?'Shift+Tab':e.key});
      }
    }
    function forwardText(e){
      if(composing||e?.isComposing)return;
      var value=input.value;
      resetCapture();
      if(e?.inputType==='deleteContentBackward'&&!value){enqueue({type:'key',key:'Backspace'});return;}
      var text=value.startsWith(sentinel)?value.slice(1):value;
      if(text)enqueue({type:'text',text});
    }
    async function restoreReady(resume){
      var availability=await browser('ready');ready=availability.available===true;workerVerified=availability.workerVerified===true;persistentSupported=availability.persistentSupported===true;
      if(ready&&UUID.test(availability.session?.sessionId||'')){
        sessionId=availability.session.sessionId;
        accept(availability.session);
        if(saved&&resume){
          try{accept(await browser('resume',{sessionId}));}
          catch(e){if(e.status===404){clear();message.textContent='ProContract has expired your saved session. Please sign in again.';}else{message.textContent='Connection saved, but ProContract could not be verified just now.';}}
        }
        if(!saved)await refresh();schedule();
      }
    }
    try{
      var data=await api('portal-assist-connections');
      if(data?.eligible!==true)return;
      pending=data.status==='setup_requested';wrap.hidden=false;
      try{
        await restoreReady(true);
      }catch(e){clear();if(!ready)ready=false;message.textContent=e.message||'Could not restore the previous session.';}
      render();
    }catch{return;}
    button.addEventListener('click',()=>run(async()=>{
      if(sessionId){queue=[];try{await browser('disconnect',{sessionId});}catch(e){if(e.status!==404)throw e;}clear();return;}
      if(!ready&&pending){await api('portal-assist-connections',{action:'cancel',portal:'procontract'});pending=false;return;}
      if(!ready)return;
      if(!window.confirm('Only sign in to a ProContract account you own or are specifically authorised to operate. Use this only if permitted by your portal agreement. Cana will relay your login input to the remote browser and, where available, retain encrypted session cookies for up to seven days. Your password will not be stored. ProContract may expire your session sooner. You can disconnect at any time. No automated tender actions will be taken. Continue?'))return;
      var data=await browser('sessions',{confirmOwnAccount:true,...(persistentSupported?{rememberSession:true}:{})});
      if(!UUID.test(data?.sessionId||'')||data.status!=='awaiting_login')throw Error('Invalid browser session.');
      sessionId=data.sessionId;await refresh();
    }));
    image.addEventListener('click',e=>{
      if(!sessionId||connected||image.hidden||busy)return;
      var r=image.getBoundingClientRect();
      if(r.width<=0||r.height<=0)return;
      var x=Math.max(0,Math.min(1023,Math.floor((e.clientX-r.left)*1024/r.width)));
      var y=Math.max(0,Math.min(767,Math.floor((e.clientY-r.top)*768/r.height)));
      enqueue({type:'click',x,y});
      // Keep focus through asynchronous frame refreshes; native keyboard and
      // paste input go directly to the clicked remote field, including mobile.
      if(!nativeMode)captureAt(Math.max(0,e.clientX-r.left),Math.max(0,e.clientY-r.top));
    });
    nativeForm.addEventListener('submit',e=>{
      e.preventDefault();if(!nativeMode||!sessionId||!frameId||busy)return;
      var username=nativeUser.value,password=nativePass.value;
      if(!username.trim()||!password)return;
      nativePass.value='';enqueue({type:'login',username,password});
    });
    image.addEventListener('keydown',e=>{
      if(nativeMode)return;
      if(e.key==='Escape')return;
      if(e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
        e.preventDefault();captureAt(8,8);enqueue({type:'text',text:e.key});return;
      }
      forwardKey(e);
      if(e.key==='Tab')captureAt(8,8);
    });
    image.addEventListener('wheel',e=>{
      if(document.activeElement!==input||!sessionId||connected)return;
      e.preventDefault();var delta=Math.max(-1200,Math.min(1200,Math.round(e.deltaY)));
      if(delta)enqueue({type:'scroll',delta});
    },{passive:false});
    input.addEventListener('keydown',forwardKey);
    input.addEventListener('input',forwardText);
    input.addEventListener('compositionstart',()=>{composing=true;});
    input.addEventListener('compositionend',e=>{composing=false;forwardText(e);});
    input.addEventListener('paste',e=>{
      e.preventDefault();
      var text=e.clipboardData?.getData('text/plain')||'';
      resetCapture();if(text)enqueue({type:'text',text});
    });
    // Discard all displayed material on page exit. The worker also enforces expiry.
    window.addEventListener('pagehide',()=>{clear();});
  };
})();
