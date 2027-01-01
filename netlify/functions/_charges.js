// Shared bits for pay-on-account review charges: prices + the Stripe calls to
// charge a member's saved card off-session (server-side, no Apple/Google cut).
// Prices match the review add-ons site-wide: Response Only Review £250,
// Full Tender Review £750.

// Pence. Kept in step with the review add-on prices site-wide.
const REVIEW_PRICES = { response: 25000, full: 75000 };
const REVIEW_LABEL = { response: 'Response Only Review', full: 'Full Tender Review' };

function priceFor(type) { return REVIEW_PRICES[type] || 0; }
function labelFor(type) { return REVIEW_LABEL[type] || 'Review'; }

function stripeKey() { return process.env.STRIPE_SECRET_KEY || process.env.Stripe_Key; }

function form(obj) {
  return Object.keys(obj).map(function (k) {
    return encodeURIComponent(k) + '=' + encodeURIComponent(obj[k]);
  }).join('&');
}

async function stripeGet(path, key) {
  const r = await fetch('https://api.stripe.com/v1/' + path, { headers: { Authorization: 'Bearer ' + key } });
  return r.ok ? r.json() : null;
}

// Find the member's Stripe customer (by the email they subscribed with) and the
// card Stripe already has on file for their subscription.
async function customerAndCard(email, key) {
  const custs = await stripeGet('customers?email=' + encodeURIComponent(email) + '&limit=1', key);
  const cust = custs && custs.data && custs.data[0];
  if (!cust) return { customer: null, paymentMethod: null };
  let pm = cust.invoice_settings && cust.invoice_settings.default_payment_method;
  if (!pm) {
    const pms = await stripeGet('payment_methods?customer=' + cust.id + '&type=card&limit=1', key);
    pm = pms && pms.data && pms.data[0] && pms.data[0].id;
  }
  return { customer: cust.id, paymentMethod: pm || null };
}

// Charge the saved card now, off-session. Returns {ok, id, status, error}.
async function chargeNow() {
  return {ok:false,id:null,status:'disabled',error:'Automatic card charges are disabled. Use customer-authorised checkout.'};
}

module.exports = { REVIEW_PRICES, REVIEW_LABEL, priceFor, labelFor, stripeKey, customerAndCard, chargeNow };
