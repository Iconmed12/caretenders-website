// Retired: additional reviews require a new, customer-authorised checkout.
exports.handler = async function(event) {
  return {statusCode: event.httpMethod === 'OPTIONS' ? 200 : 410, headers:{'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, Authorization'},body:JSON.stringify({error:'This payment or credit route has been retired. Choose an additional review in your Cana member dashboard.'})};
};
