// Retired legacy generation endpoint. Member jobs use the authorised generation pipeline.
exports.handler=async function(event){return {statusCode:event.httpMethod==='OPTIONS'?200:410,headers:{'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, Authorization'},body:JSON.stringify({error:'Use the member generation workflow.'})};};
