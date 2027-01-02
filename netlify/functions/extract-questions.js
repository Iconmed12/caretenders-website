// Retired: verified questions are now entered manually in Cana Admin.
// Do not call a model or change data, even if an older client invokes this route.
exports.handler=async event=>{
  const headers={'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'POST, OPTIONS'};
  if(event.httpMethod==='OPTIONS')return {statusCode:200,headers,body:''};
  return {statusCode:410,headers,body:JSON.stringify({error:'Automatic extraction has been retired. Enter each question in the Questions tab and assign the correct stage.'})};
};
