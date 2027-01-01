// Stripe webhook: keeps the subscriptions table in sync with Stripe.
// Records who is an active Cana member so the platform can honour
// unlimited bidding. Signature-verified with STRIPE_WEBHOOK_SECRET.

const crypto = require('crypto');

function verifySignature(payload, sigHeader, secret) {
  if (!sigHeader || !secret) return false;
  const parts = {};
  sigHeader.split(',').forEach(p => { const [k, v] = p.split('='); parts[k] = v; });
  if (!parts.t || !parts.v1) return false;
  // Reject events older than 5 minutes (replay protection)
  if (Math.abs(Date.now() / 1000 - parseInt(parts.t)) > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(parts.t + '.' + payload, 'utf8').digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(parts.v1, 'hex'));
  } catch (e) { return false; }
}

exports.handler = async (event) => {
  // Service key so this keeps working once RLS is enabled on subscriptions.
  const sbKey = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const sbUrl = 'https://igpjfpncfuawikoyzfcd.supabase.co';
  const stripeKey = process.env.STRIPE_SECRET_KEY || process.env.Stripe_Key;
  const whSecret = process.env.STRIPE_WEBHOOK_SECRET;

  const rawBody = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  const sig = event.headers['stripe-signature'] || event.headers['Stripe-Signature'];

  if (!verifySignature(rawBody, sig, whSecret)) {
    console.log('Webhook signature verification FAILED');
    return { statusCode: 400, body: 'Invalid signature' };
  }

  async function upsertSub(row) {
    const res = await fetch(sbUrl + '/rest/v1/subscriptions?on_conflict=id', {
      method: 'POST',
      headers: {
        apikey: sbKey, Authorization: 'Bearer ' + sbKey,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal'
      },
      body: JSON.stringify(Object.assign({ updated_at: new Date().toISOString() }, row))
    });
    if (!res.ok) console.log('Subscription upsert failed:', res.status, (await res.text()).substring(0, 200));
    else console.log('Subscription upserted:', row.id, row.status);
  }

  async function fetchSubscription(subId) {
    const r = await fetch('https://api.stripe.com/v1/subscriptions/' + subId, {
      headers: { Authorization: 'Bearer ' + stripeKey, 'Stripe-Version': '2024-06-20' }
    });
    return r.ok ? r.json() : null;
  }

  // The subscription an invoice belongs to. Recent Stripe API versions moved this
  // off the top-level invoice.subscription onto invoice.parent, so check both.
  function invoiceSubId(inv) {
    return (inv && (inv.subscription ||
      (inv.parent && inv.parent.subscription_details && inv.parent.subscription_details.subscription))) || null;
  }

  // Verified Stripe invoices and manual receipts share one atomic database writer.
  function sbHeaders(extra) { return Object.assign({ apikey: sbKey, Authorization: 'Bearer ' + sbKey, 'Content-Type': 'application/json' }, extra || {}); }
  function londonDate(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('Stripe billing date is missing');
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(seconds * 1000));
  }
  async function recordMembershipInvoice(invoice, sub) {
    if (!invoice || invoice.status !== 'paid' || invoice.currency !== 'gbp' ||
        !Number.isInteger(invoice.amount_paid) || invoice.amount_paid <= 0) return null;
    if (!invoice.id || !sub || !sub.metadata || !sub.metadata.invoice_id) throw new Error('Missing membership payment reference');
    var anchor = londonDate(sub.start_date);
    var lines = invoice.lines && invoice.lines.data || [];
    var line = lines.find(function(l) {
      return (l.type === 'subscription' || (l.parent && l.parent.type === 'subscription_item_details')) &&
        !l.proration && !(l.parent && l.parent.subscription_item_details && l.parent.subscription_item_details.proration);
    });
    if (!line || !line.period) throw new Error('Cannot identify subscription billing period');
    var cycle = londonDate(line.period.start);
    var x = anchor.split('-').map(Number), y = cycle.split('-').map(Number);
    var slot = (y[0]-x[0])*12 + y[1]-x[1] + 1;
    if (slot < 1 || slot > 12) throw new Error('Payment falls outside the membership term; reconcile before retrying');
    var paidSeconds = invoice.status_transitions && invoice.status_transitions.paid_at;
    if (!Number.isFinite(paidSeconds) || paidSeconds <= 0) throw new Error('Stripe receipt timestamp missing');
    var res = await fetch(sbUrl + '/rest/v1/rpc/record_cana_membership_payment', {
      method:'POST', headers:sbHeaders(),
      body:JSON.stringify({ p_invoice_id:sub.metadata.invoice_id, p_instalment:slot,
        p_reference:invoice.id, p_paid_at:new Date(paidSeconds*1000).toISOString(),
        p_actor:'stripe', p_amount:invoice.amount_paid, p_anchor_on:anchor })
    });
    if (!res.ok) throw new Error('Membership receipt rejected: ' + res.status);
    return res.json();
  }

  try {
    const evt = JSON.parse(rawBody);
    const type = evt.type;
    const obj = evt.data && evt.data.object;
    console.log('Webhook event:', type);
    if (type === 'checkout.session.completed' && obj && obj.metadata && obj.metadata.product === 'cana_review_checkout') {
      const review = require('./_review-checkout');
      const confirmed = await review.confirm(obj.id);
      if (confirmed.status === 'pending') await review.trigger(confirmed.job_id);
      return { statusCode: 200, body: 'Review checkout confirmed' };
    }


    if (type === 'checkout.session.completed' && obj && obj.mode === 'subscription' &&
        !(obj.metadata && obj.metadata.product === 'membership_monthly')) {
      const email = (obj.customer_details && obj.customer_details.email) || obj.customer_email || '';
      const subId = obj.subscription;
      let periodEnd = null, status = 'active', term = parseInt(obj.metadata && obj.metadata.term_months) || null;
      if (subId) {
        const sub = await fetchSubscription(subId);
        if (sub) {
          periodEnd = sub.current_period_end ? new Date(sub.current_period_end * 1000).toISOString() : null;
          status = sub.status || 'active';
        }
      }
      await upsertSub({
        id: subId || ('cs_' + obj.id),
        email: email.toLowerCase(),
        product: (obj.metadata && obj.metadata.product) || 'membership',
        term_months: term,
        status: status,
        current_period_end: periodEnd
      });

      // Welcome email: tells the member which email unlocks their bidding.
      // Fully guarded, never blocks the webhook response.
      try {
        const RESEND_KEY = process.env.RESEND_API_KEY;
        const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || 'noreply@getcana.co.uk';
        if (RESEND_KEY && email) {
          const welcomeHtml = '<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">' +
            '<div style="background:#0B1929;padding:24px;border-radius:8px 8px 0 0;"><h1 style="color:#00C9E0;margin:0;">Cana</h1></div>' +
            '<div style="background:#fff;padding:28px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 8px 8px;">' +
            '<h2 style="color:#0B1929;margin:0 0 12px;">Welcome to Cana Membership</h2>' +
            '<p style="color:#374151;margin:0 0 16px;">Your membership is active. Bid on as many tenders as you want: Cana writes the SQ and responses, emails you the full pack with a submission checklist, and you submit.</p>' +
            '<div style="background:#fffbeb;border:1.5px solid #fde68a;border-radius:8px;padding:14px;margin-bottom:16px;">' +
            '<strong style="color:#854d0e;">One important thing:</strong>' +
            '<div style="font-size:13px;color:#92400e;margin-top:6px;line-height:1.7;">Your membership is linked to <strong>' + email + '</strong>. Sign in with this exact email. If you have not received an activation invitation, please contact Cana.</div>' +
            '</div>' +
            '<p style="padding:4px 0;"><a href="https://getcana.co.uk/login.html" style="display:inline-block;background:#00C9E0;color:#0B1929;font-weight:700;padding:11px 24px;border-radius:8px;text-decoration:none;font-size:14px;margin-right:8px;">Member login &rarr;</a> <a href="https://getcana.co.uk" style="display:inline-block;background:#fff;border:1.5px solid #0B1929;color:#0B1929;font-weight:700;padding:10px 22px;border-radius:8px;text-decoration:none;font-size:14px;">Browse tenders</a></p>' +
            '<p style="color:#9ca3af;font-size:11px;text-align:center;margin-top:18px;">Cana | 01268 20 30 10 | hello@getcana.co.uk</p>' +
            '</div></div>';
          await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + RESEND_KEY, 'Content-Type': 'application/json' },
            body: JSON.stringify({ from: 'Cana <' + FROM_EMAIL + '>', to: email, subject: 'Welcome to Cana Membership: one important detail', html: welcomeHtml })
          });
          console.log('Welcome email sent to', email);
        }
      } catch (e) { console.log('Welcome email failed (non-fatal):', e.message); }
    }

    // ── Expert Review purchase: alert the team so the review gets done ──
    if (type === 'checkout.session.completed' && obj && obj.mode === 'payment' &&
        obj.metadata && obj.metadata.product === 'review') {
      try {
        const RESEND_KEY = process.env.RESEND_API_KEY;
        const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || 'noreply@getcana.co.uk';
        const OPS_EMAIL = 'hello@getcana.co.uk';
        const buyerEmail = (obj.customer_details && obj.customer_details.email) || obj.customer_email || 'unknown';
        const tenderTitle = (obj.metadata && obj.metadata.tender_title) || 'a tender';
        const tenderId = (obj.metadata && obj.metadata.tender_id) || '';
        if (RESEND_KEY) {
          const html = '<div style="font-family:Arial,sans-serif;max-width:600px;">' +
            '<h2 style="color:#0B1929;">New Expert Review purchased</h2>' +
            '<p style="color:#374151;line-height:1.7;">A client has paid for an Expert Review. Their bid responses were generated and emailed to them. Please review and sharpen against the scoring criteria within 48 hours.</p>' +
            '<table style="border-collapse:collapse;font-size:14px;color:#374151;">' +
            '<tr><td style="padding:4px 12px 4px 0;"><strong>Client email:</strong></td><td>' + buyerEmail + '</td></tr>' +
            '<tr><td style="padding:4px 12px 4px 0;"><strong>Tender:</strong></td><td>' + tenderTitle + '</td></tr>' +
            '<tr><td style="padding:4px 12px 4px 0;"><strong>Tender ID:</strong></td><td>' + tenderId + '</td></tr>' +
            '</table>' +
            '<p style="color:#6b7280;font-size:12px;margin-top:16px;">The client\'s generated responses are in their email and in the cana_jobs record for this tender.</p>' +
            '</div>';
          await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + RESEND_KEY, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              from: 'Cana <' + FROM_EMAIL + '>',
              to: OPS_EMAIL,
              reply_to: buyerEmail !== 'unknown' ? buyerEmail : undefined,
              subject: 'Expert Review purchased: ' + tenderTitle,
              html: html
            })
          });
          console.log('Expert Review alert sent to', OPS_EMAIL, 'for', buyerEmail);
        }
      } catch (e) { console.log('Review alert failed (non-fatal):', e.message); }
    }

    // Checkout and invoice events can arrive together. Use the same Stripe
    // invoice reference and authoritative receipt amount in both event paths.
    if (type === 'checkout.session.completed' && obj && obj.mode === 'subscription' &&
        obj.metadata && obj.metadata.product === 'membership_monthly') {
      var stripeInvoiceId = typeof obj.invoice === 'string' ? obj.invoice : obj.invoice && obj.invoice.id;
      if (stripeInvoiceId && obj.subscription) {
        const invoiceRes = await fetch('https://api.stripe.com/v1/invoices/' + encodeURIComponent(stripeInvoiceId), {
          headers: { Authorization: 'Bearer ' + stripeKey, 'Stripe-Version': '2024-06-20' }
        });
        if (!invoiceRes.ok) throw new Error('Could not verify checkout invoice');
        const sub = await fetchSubscription(typeof obj.subscription === 'string' ? obj.subscription : obj.subscription.id);
        if (!sub || !sub.metadata || sub.metadata.product !== 'membership_monthly' ||
            sub.metadata.invoice_id !== obj.metadata.invoice_id) throw new Error('Membership checkout reference mismatch');
        await recordMembershipInvoice(await invoiceRes.json(), sub);
      }
    }

    // ── Membership monthly: a final failed charge (Stripe has given up retrying).
    // Email the team to chase them. No auto-suspend on card failures. ──
    if (type === 'invoice.payment_failed' && obj && invoiceSubId(obj) && obj.next_payment_attempt == null) {
      try {
        const fSub = await fetchSubscription(invoiceSubId(obj));
        if (fSub && fSub.metadata && fSub.metadata.product === 'membership_monthly') {
          const RESEND_KEY = process.env.RESEND_API_KEY;
          if (RESEND_KEY) {
            const who = fSub.metadata.email || obj.customer_email || 'a member';
            const num = fSub.metadata.invoice_number || '';
            await fetch('https://api.resend.com/emails', {
              method: 'POST', headers: { Authorization: 'Bearer ' + RESEND_KEY, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                from: 'Cana <' + (process.env.RESEND_FROM_EMAIL || 'noreply@getcana.co.uk') + '>',
                to: 'hello@getcana.co.uk',
                subject: 'Monthly card payment failed: ' + who,
                html: '<p>Stripe could not collect the monthly Cana Gold payment for <b>' + who + '</b>' + (num ? ' (invoice ' + num + ')' : '') + ' and has stopped retrying. Please contact them to arrange payment.</p>'
              })
            });
          }
        }
      } catch (e) { console.log('membership_monthly fail alert error:', e.message); }
    }

    if (type === 'customer.subscription.updated' && obj &&
        !(obj.metadata && obj.metadata.product === 'membership_monthly')) {
      await upsertSub({
        id: obj.id,
        status: obj.status,
        current_period_end: obj.current_period_end ? new Date(obj.current_period_end * 1000).toISOString() : null
      });
    }

    if (type === 'customer.subscription.deleted' && obj &&
        !(obj.metadata && obj.metadata.product === 'membership_monthly')) {
      await upsertSub({ id: obj.id, status: 'cancelled' });
    }

    if ((type === 'invoice.paid' || type === 'invoice.payment_succeeded') && obj && invoiceSubId(obj)) {
      const subId = invoiceSubId(obj);
      const sub = await fetchSubscription(subId);
      if (!sub) throw new Error('Could not verify invoice subscription');
      const isMonthly = sub && sub.metadata && sub.metadata.product === 'membership_monthly';
      if (isMonthly) {
        const receipt = await recordMembershipInvoice(obj, sub);
        // Stop after the 12th Stripe billing period, not after 12 ledger rows.
        // If Stripe collected less than the annual invoice, retain the outstanding
        // balance rather than reporting the contract as paid in full.
        if (receipt && receipt.stripe_months >= 12) {
          const stop = await fetch('https://api.stripe.com/v1/subscriptions/' + encodeURIComponent(subId), {
            method: 'DELETE', headers: { Authorization: 'Bearer ' + stripeKey }
          });
          if (!stop.ok) {
            const current = await fetchSubscription(subId);
            if (!current || current.status !== 'canceled') throw new Error('Could not stop completed monthly billing');
          }
        }
      } else if (sub) {
        await upsertSub({
          id: sub.id,
          status: sub.status,
          current_period_end: sub.current_period_end ? new Date(sub.current_period_end * 1000).toISOString() : null
        });
      }
    }

    return { statusCode: 200, body: JSON.stringify({ received: true }) };
  } catch (err) {
    console.log('Webhook handler error:', err.message);
    return { statusCode: 500, body: 'Webhook error' };
  }
};

