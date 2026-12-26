// Public, token-gated. The member reaches this from the "Set up monthly payment"
// button in their invoice email or on the invoice page. It creates a Stripe
// Checkout session (subscription mode, 208.33 a month) and redirects them to
// Stripe's secure card page. The member enters their card once; Stripe then
// charges monthly and the stripe-webhook records each payment.
//
// GET ?id=<invoice id>&t=<view token>  ->  303 redirect to Stripe
//
// Card numbers never touch us: Stripe hosts the page. Nothing here grants access;
// membership is activated by the admin as usual once the first payment lands.

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const MONTHLY_AMOUNT = 20833; // pence, 2,500 / 12

function svcKey() { return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY; }
function svcHeaders() { var k = svcKey(); return { apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }; }
function stripeKey() { return process.env.STRIPE_SECRET_KEY || process.env.Stripe_Key; }
function siteUrl() { return (process.env.SITE_URL || 'https://getcana.co.uk').replace(/\/$/, ''); }
function form(obj) { return Object.keys(obj).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(obj[k]); }).join('&'); }

// Pre-launch guard: if LIVE keys are ever added, cap the charge at 1 until an
// explicit go-live switch is set, so a real customer can never be charged by
// accident before the founder says go.
function monthlyAmount() {
  var k = stripeKey() || '';
  if (k.indexOf('sk_live') === 0 && process.env.STRIPE_GO_LIVE !== 'true') return 100;
  return MONTHLY_AMOUNT;
}

function redirect(url) { return { statusCode: 303, headers: { Location: url }, body: '' }; }
function fail(msg) {
  return { statusCode: 200, headers: { 'Content-Type': 'text/html' },
    body: '<!doctype html><meta charset="utf-8"><div style="font-family:Arial,sans-serif;max-width:520px;margin:60px auto;text-align:center;color:#374151;">' +
      '<h2 style="color:#0B1929;">We could not open the payment page</h2><p>' + msg + '</p>' +
      '<p>Please email <a href="mailto:hello@getcana.co.uk">hello@getcana.co.uk</a> and we will help.</p></div>' };
}

exports.handler = async (event) => {
  try {
    var q = event.queryStringParameters || {};
    var id = q.id || '';
    var token = q.t || '';
    if (!id || !token) return fail('The payment link is missing information.');
    if (!stripeKey()) return fail('Card payment is not set up yet.');

    var r = await fetch(SB_URL + '/rest/v1/membership_invoices?id=eq.' + encodeURIComponent(id) + '&select=*&limit=1', { headers: svcHeaders() });
    var rows = await r.json().catch(function () { return []; });
    var inv = Array.isArray(rows) ? rows[0] : null;
    if (!inv || inv.view_token !== token) return fail('This payment link is not valid.');
    // If the card is already set up (part_paid) or the invoice is fully paid, do
    // NOT create another subscription. Send them to the invoice, which shows the
    // right message. This stops a second click from double-charging.
    if (inv.status === 'paid' || inv.status === 'part_paid') {
      return redirect(siteUrl() + '/invoice.html?id=' + encodeURIComponent(id) + '&t=' + encodeURIComponent(token) + (inv.status === 'paid' ? '&paid=1' : ''));
    }

    var back = siteUrl() + '/invoice.html?id=' + encodeURIComponent(id) + '&t=' + encodeURIComponent(token);
    var body = {
      mode: 'subscription',
      customer_email: inv.email,
      success_url: back + '&paid=1',
      cancel_url: back + '&cancelled=1',
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'gbp',
      'line_items[0][price_data][product_data][name]': 'Cana Gold membership (monthly)',
      'line_items[0][price_data][unit_amount]': monthlyAmount(),
      'line_items[0][price_data][recurring][interval]': 'month',
      'metadata[product]': 'membership_monthly',
      'metadata[invoice_id]': inv.id,
      'subscription_data[metadata][product]': 'membership_monthly',
      'subscription_data[metadata][invoice_id]': inv.id,
      'subscription_data[metadata][email]': inv.email,
      'subscription_data[metadata][invoice_number]': inv.invoice_number || ''
    };
    var sres = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + stripeKey(), 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': '2024-06-20' },
      body: form(body)
    });
    var sess = await sres.json().catch(function () { return null; });
    if (!sres.ok || !sess || !sess.url) {
      console.log('membership-card-setup: Stripe session failed', sres.status, sess && sess.error && sess.error.message);
      return fail('Stripe could not start the payment. Please try again shortly.');
    }
    return redirect(sess.url);
  } catch (err) {
    console.log('membership-card-setup error:', err.message);
    return fail('Something went wrong opening the payment page.');
  }
};
