import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { getDb } from '../lib/db.mjs';
import { createSession, isAdmin, safeEqual, sessionCookie, clearCookie } from '../lib/auth.mjs';
import { price, integer } from '../domain.mjs';
import { notificationContent, sendEmail } from '../mailer.mjs';

export const config = { api: { bodyParser: false } };

const defaults = {
  brand: 'Kings Delights Farms', phone: '2347059949988', email: '', hours: '', areas: '',
  cateringUrl: '/', preparation: 'Preparation requirements will be confirmed with your quote.',
  terms: 'Orders are requests until stock, delivery and price are confirmed by the farm.',
  packaging: false, siteQuestions: [], rates: [], zones: [], minimum: 0, depositPercent: null,
  bank: '', teams: [], workingDays: [1, 2, 3, 4, 5, 6], openHour: 8, closeHour: 18,
  blockedDates: [], minutesPerBird: 5, travelBufferMinutes: 60, holdMinutes: 1440, offers: [],
  catalog: [
    { id: 'chicken', name: 'Chicken', active: true, variants: [
      { id: '2-5kg', label: '2.5 kg', price: null, available: true },
      { id: '3-5kg', label: '3.5 kg', price: null, available: true },
      { id: '4-5kg', label: '4.5 kg', price: null, available: true },
      { id: '5kg', label: '5 kg', price: null, available: true },
      { id: '5-5kg', label: '5.5 kg', price: null, available: true }
    ] },
    { id: 'noiler', name: 'Noiler', active: true, variants: [
      { id: '6-months', label: '6 months', price: null, available: true },
      { id: '12-months', label: '12 months (1 year)', price: null, available: true }
    ] },
    { id: 'broiler', name: 'Broiler', active: true, variants: [
      { id: '2-5kg', label: '2.5 kg', price: null, available: true },
      { id: '3-5kg', label: '3.5 kg', price: null, available: true },
      { id: '4-5kg', label: '4.5 kg', price: null, available: true },
      { id: '5kg', label: '5 kg', price: null, available: true },
      { id: '5-5kg', label: '5.5 kg', price: null, available: true }
    ] },
    { id: 'old-layer', name: 'Old Layer', active: true, variants: [
      { id: 'ask-size', label: 'Available size — confirm with farm', price: null, available: true }
    ] },
    { id: 'local-turkey', name: 'Local Turkey', active: true, variants: [
      { id: 'ask-size', label: 'Available size — confirm with farm', price: null, available: true }
    ] },
    { id: 'imported-turkey', name: 'Imported Turkey', active: true, variants: [
      { id: '10kg', label: '10 kg', price: null, available: true },
      { id: '11kg', label: '11 kg', price: null, available: true },
      { id: '15kg', label: '15 kg', price: null, available: true }
    ] }
  ]
};

const uid = (prefix) => prefix + '-' + randomBytes(8).toString('hex');
const now = () => new Date().toISOString();

async function getSettings(sql) {
  let [row] = await sql`SELECT data FROM settings WHERE id = 1`;
  if (!row) {
    await sql`INSERT INTO settings (id, data) VALUES (1, ${JSON.stringify(defaults)}) ON CONFLICT (id) DO NOTHING`;
    [row] = await sql`SELECT data FROM settings WHERE id = 1`;
  }
  return { ...defaults, ...JSON.parse(row.data) };
}

async function audit(sql, actor, action, id) {
  await sql`INSERT INTO audit (actor, action, request_id, created) VALUES (${actor}, ${action}, ${id || ''}, ${now()})`;
}

async function notify(sql, id, event) {
  const [r] = await sql`SELECT * FROM requests WHERE id = ${id}`;
  if (!r) return;
  const d = JSON.parse(r.data);
  const content = notificationContent(r, event, process.env.PUBLIC_URL);
  const mails = [{ to: d.email, ...content, event }];
  if (event === 'Request received') {
    mails.push({
      to: process.env.ADMIN_NOTIFICATION_EMAIL,
      subject: 'New ' + (d.kind === 'live' ? 'live poultry order' : 'processing request') + ' — ' + id,
      text: `A new request was saved.\nReference: ${id}\nCustomer: ${d.name}\nPhone: ${d.phone}\nPreferred date: ${d.date} ${d.window || ''} Africa/Lagos\nBooking type: ${d.bookingType || 'Household'}\nItems: ${d.products?.length ? d.products.map(p => p.productName + ' ' + p.variantLabel + ' x ' + p.quantity).join('; ') : d.chickens + ' chickens; ' + d.turkeys + ' turkeys'}\nArea: ${d.area || ''}\nReview in your authenticated Farms admin dashboard.`,
      event: 'New request admin alert'
    });
  }
  const results = await Promise.all(mails.map(async m => {
    const [log] = await sql`INSERT INTO notifications (request_id, event, status, detail, created) VALUES (${id}, ${m.event}, 'Sending', 'Attempt started', ${now()}) RETURNING id`;
    const result = await sendEmail(process.env, m);
    await sql`UPDATE notifications SET status = ${result.status}, detail = ${result.detail} WHERE id = ${log.id}`;
    return { event: m.event, ...result };
  }));
  return results;
}

async function notifyAutomation(sql, id, event) {
  const endpoint = process.env.N8N_WEBHOOK_URL, secret = process.env.N8N_WEBHOOK_SECRET;
  if (!endpoint || !secret) return { status: 'Unavailable', detail: 'n8n webhook not configured' };
  let target;
  try { target = new URL(endpoint); if (target.protocol !== 'https:') throw Error('HTTPS required'); }
  catch { return { status: 'Unavailable', detail: 'Invalid n8n webhook URL' }; }
  const [r] = await sql`SELECT * FROM requests WHERE id = ${id}`;
  if (!r) return { status: 'Unavailable', detail: 'Request not found' };
  const data = JSON.parse(r.data);
  const [latestQuote] = await sql`SELECT * FROM quotes WHERE request_id = ${id} ORDER BY created DESC LIMIT 1`;
  const [paystack] = await sql`SELECT reference, amount, authorization_url, status FROM paystack_transactions WHERE request_id = ${id} ORDER BY created DESC LIMIT 1`;
  const invoiceRow = await (async () => {
    const [row] = await sql`SELECT * FROM invoices WHERE request_id = ${id} ORDER BY created DESC LIMIT 1`;
    return row ? { id: row.id, ...JSON.parse(row.data) } : null;
  })();
  const payload = {
    event, reference: id, created: r.created, status: r.status,
    payment: paystack || null,
    customer: { name: data.name, phone: data.phone, email: data.email || '', address: data.address || '', area: data.area || '' },
    customerLink: process.env.PUBLIC_URL?.startsWith('https://') ? process.env.PUBLIC_URL.replace(/\/$/, '') + '/farms/customer#' + new URLSearchParams({ id: r.id, token: r.token }) : '',
    order: { kind: data.kind, products: data.products || [], preparation: data.preparation || '', fulfillment: data.fulfillment || '', date: data.date, window: data.window || '', totalEstimate: data.totalEstimate ?? null },
    quote: latestQuote ? JSON.parse(latestQuote.data) : null,
    invoice: invoiceRow
  };
  const raw = JSON.stringify(payload), signature = createHmac('sha256', secret).update(raw).digest('hex');
  let status = 'Failed', detail = 'Webhook request failed';
  try {
    const response = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-KDF-Signature': signature, 'X-KDF-Event': event },
      body: raw, signal: AbortSignal.timeout(8000)
    });
    status = response.ok ? 'Accepted' : 'Failed';
    detail = response.ok ? 'n8n accepted the event' : 'n8n returned HTTP ' + response.status;
  } catch {}
  await sql`INSERT INTO notifications (request_id, event, status, detail, created) VALUES (${id}, ${'n8n: ' + event}, ${status}, ${detail}, ${now()})`;
  return { status, detail };
}

async function initializePaystack(sql, requestId) {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) return { status: 'Unavailable', detail: 'Paystack is not configured' };
  const [r] = await sql`SELECT * FROM requests WHERE id = ${requestId}`;
  const [invoice] = await sql`SELECT * FROM invoices WHERE request_id = ${requestId} ORDER BY created DESC LIMIT 1`;
  if (!r || !invoice) return { status: 'Unavailable', detail: 'Accepted invoice not found' };
  const customer = JSON.parse(r.data), d = JSON.parse(invoice.data);
  if (!customer.email) return { status: 'Unavailable', detail: 'Customer email is needed for Paystack checkout' };
  const [existing] = await sql`SELECT reference, amount, authorization_url, status FROM paystack_transactions WHERE request_id = ${requestId} AND invoice_id = ${invoice.id} AND status = 'pending' ORDER BY created DESC LIMIT 1`;
  if (existing?.authorization_url) return { status: existing.status, reference: existing.reference, url: existing.authorization_url, amount: existing.amount / 100 };
  const amount = integer(d.required, 'required payment', 1) * 100, reference = uid('KDFPAY');
  try {
    const response = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: customer.email, amount, currency: 'NGN', reference, metadata: { request_id: requestId, invoice_id: invoice.id } }),
      signal: AbortSignal.timeout(15000)
    });
    const result = await response.json();
    if (!response.ok || !result.status || !result.data?.authorization_url) return { status: 'Failed', detail: 'Paystack could not initialize checkout' };
    await sql`INSERT INTO paystack_transactions (reference, request_id, invoice_id, amount, authorization_url, status, created) VALUES (${reference}, ${requestId}, ${invoice.id}, ${amount}, ${result.data.authorization_url}, 'pending', ${now()})`;
    return { status: 'pending', reference, url: result.data.authorization_url, amount: amount / 100 };
  } catch { return { status: 'Failed', detail: 'Paystack connection failed' }; }
}

async function requestAccess(sql, req, url) {
  const [r] = await sql`SELECT * FROM requests WHERE id = ${url.searchParams.get('id')}`;
  const admin = await isAdmin(req.headers.cookie);
  if (!r || (!admin && !safeEqual(req.headers['x-access-token'] || '', r.token))) throw Error('Access denied');
  return { request: r, admin };
}

async function summary(sql, r, adminView = false) {
  const quotes = await sql`SELECT * FROM quotes WHERE request_id = ${r.id} ORDER BY created`;
  const invoices = await sql`SELECT * FROM invoices WHERE request_id = ${r.id} ORDER BY created`;
  const [gateway] = await sql`SELECT reference, amount, authorization_url, status, created, paid_at FROM paystack_transactions WHERE request_id = ${r.id} ORDER BY created DESC LIMIT 1`;
  const payments = await sql`SELECT * FROM payments WHERE request_id = ${r.id}`;
  const [holdRow] = await sql`SELECT * FROM holds WHERE request_id = ${r.id}`;
  const out = {
    id: r.id, data: JSON.parse(r.data), status: r.status, created: r.created,
    quotes: quotes.map(x => ({ ...x, data: JSON.parse(x.data) })),
    invoices: invoices.map(x => ({ ...x, data: JSON.parse(x.data) })),
    gateway: gateway || null, payments,
    hold: holdRow ? { team: holdRow.team, start: Number(holdRow.start_at), end: Number(holdRow.end_at), expires: Number(holdRow.expires), confirmed: holdRow.confirmed, workload: holdRow.workload } : null
  };
  if (adminView) {
    out.internal_notes = r.internal_notes;
    out.audit = await sql`SELECT * FROM audit WHERE request_id = ${r.id}`;
    out.notifications = await sql`SELECT * FROM notifications WHERE request_id = ${r.id}`;
  }
  return out;
}

async function reserve(sql, rid, h, currentTime = Date.now()) {
  integer(h.start, 'start', currentTime);
  integer(h.end, 'end', h.start + 60000);
  integer(h.workload, 'workload', 1, 10000);
  integer(h.capacity, 'capacity', 1, 10000);
  if (!h.team) throw Error('Team required');
  const expiresAt = currentTime + integer(h.minutes, 'hold minutes', 1, 10080) * 60000;
  await sql.begin(async tx => {
    await tx`DELETE FROM holds WHERE confirmed = 0 AND expires <= ${currentTime}`;
    const rows = await tx`SELECT * FROM holds WHERE team = ${h.team} AND start_at < ${h.end} AND end_at > ${h.start} AND request_id <> ${rid}`;
    if (rows.reduce((s, r) => s + r.workload, 0) + h.workload > h.capacity) throw Error('Reservation capacity conflict');
    await tx`INSERT INTO holds (request_id, team, start_at, end_at, expires, confirmed, workload)
      VALUES (${rid}, ${h.team}, ${h.start}, ${h.end}, ${expiresAt}, 0, ${h.workload})
      ON CONFLICT (request_id) DO UPDATE SET
        team = EXCLUDED.team, start_at = EXCLUDED.start_at, end_at = EXCLUDED.end_at,
        expires = EXCLUDED.expires, confirmed = EXCLUDED.confirmed, workload = EXCLUDED.workload`;
  });
}

function pdf(lines) {
  let y = 800;
  const text = lines.flatMap(l => String(l).match(/.{1,90}/g) || ['']).map(l => {
    const escaped = l.replace(/[^\x20-\x7e]/g, ' ').replace(/[\\()]/g, '\\$&');
    const s = `BT /F1 10 Tf 40 ${y} Td (${escaped}) Tj ET`;
    y -= 17; return s;
  }).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`
  ];
  let out = '%PDF-1.4\n', offsets = [0];
  objects.forEach((o, i) => { offsets.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const start = Buffer.byteLength(out);
  out += 'xref\n0 6\n0000000000 65535 f \n' + offsets.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') +
    `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  return Buffer.from(out);
}

export default async function handler(req, res) {
  const sql = getDb();
  const url = new URL(req.url, `https://${req.headers.host}`);
  const path = url.pathname;
  const send = (status, data) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(status).json(data);
  };

  try {
    if (req.method === 'POST' && req.headers.origin &&
        req.headers.origin !== `${req.headers['x-forwarded-proto'] || 'https'}://${req.headers.host}`) {
      return send(403, { error: 'Origin rejected' });
    }

    let body = {}, rawBody = '';
    if (req.method === 'POST') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      rawBody = Buffer.concat(chunks).toString();
      if (rawBody.length > 65536) throw Error('Request too large');
      body = rawBody ? JSON.parse(rawBody) : {};
    }

    if (path === '/api/settings' && req.method === 'GET') {
      const s = await getSettings(sql);
      return send(200, {
        brand: s.brand, phone: s.phone, hours: s.hours, areas: s.areas,
        cateringUrl: s.cateringUrl, preparation: s.preparation, terms: s.terms,
        packaging: s.packaging, siteQuestions: s.siteQuestions, catalog: s.catalog,
        paystackEnabled: !!process.env.PAYSTACK_SECRET_KEY
      });
    }

    if (path === '/api/session' && req.method === 'GET') {
      return send(200, { admin: await isAdmin(req.headers.cookie) });
    }

    if (path === '/api/login' && req.method === 'POST') {
      if (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 8 ||
          !safeEqual(body.password || '', process.env.ADMIN_PASSWORD)) {
        return send(401, { error: 'Invalid login or admin password not configured (minimum 8 characters)' });
      }
      const jwt = await createSession();
      res.setHeader('Set-Cookie', sessionCookie(jwt));
      return send(200, { ok: true });
    }

    if (path === '/api/logout' && req.method === 'POST') {
      res.setHeader('Set-Cookie', clearCookie());
      return send(200, { ok: true });
    }

    if (path === '/api/request' && req.method === 'POST') {
      if (body.website) throw Error('Submission rejected');
      if (!['processing', 'live'].includes(body.kind) || !body.name || !body.phone || !body.date || !body.terms)
        throw Error('Complete required fields and acknowledge terms');
      if (body.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) throw Error('Invalid email address');
      if (String(body.name).length > 150 || String(body.address || '').length > 1000 ||
          !/^\+?[0-9 ()-]{7,25}$/.test(body.phone)) throw Error('Invalid customer details');

      if (body.kind === 'live') {
        const s = await getSettings(sql);
        if (!Array.isArray(body.products) || !body.products.length || body.products.length > 20)
          throw Error('Add at least one bird to your request');
        const products = body.products.map(line => {
          const p = s.catalog.find(x => x.id === line.productId && x.active);
          const v = p?.variants?.find(x => x.id === line.variantId && x.available);
          if (!p || !v) throw Error('That bird or size is no longer available');
          const quantity = integer(line.quantity, 'quantity', 1, 1000);
          return { productId: p.id, productName: p.name, variantId: v.id, variantLabel: v.label, quantity,
            unitPrice: Number.isSafeInteger(v.price) && v.price > 0 ? v.price : null };
        });
        if (!['live', 'dressed', 'home-processing'].includes(body.preparation))
          throw Error('Choose how the birds should be prepared');
        if (body.preparation === 'home-processing') body.fulfillment = 'home-service';
        if (!['pickup', 'delivery', 'home-service'].includes(body.fulfillment))
          throw Error('Choose pickup or delivery');
        if (body.fulfillment === 'home-service' && !['dressed', 'home-processing'].includes(body.preparation))
          throw Error('Home service is available for dressed birds only');
        if (body.fulfillment === 'home-service') body.preparation = 'home-processing';
        if ((body.fulfillment === 'delivery' || body.fulfillment === 'home-service') && !body.address)
          throw Error('Address is required for home service or delivery');
        if ((body.fulfillment === 'delivery' || body.fulfillment === 'home-service') && !body.area)
          throw Error('Area or neighbourhood is required for delivery or home service');
        if (!['Morning', 'Afternoon', 'Flexible'].includes(body.window || 'Flexible'))
          throw Error('Choose a valid preferred time');
        body.instructions = String(body.instructions || '').slice(0, 1000);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date) || new Date(body.date + 'T23:59:59+01:00') < new Date())
          throw Error('Choose a future preferred date');
        const total = products.reduce((n, x) => n + x.quantity, 0);
        body.products = products;
        body.address = String(body.address || '').slice(0, 1000);
        body.area = String(body.area || '').slice(0, 120);
        body.window = String(body.window || 'Flexible').slice(0, 40);
        body.chickens = products.filter(x => !/turkey/i.test(x.productName)).reduce((n, x) => n + x.quantity, 0);
        body.turkeys = total - body.chickens;
        body.totalEstimate = products.every(x => x.unitPrice !== null)
          ? products.reduce((n, x) => n + x.quantity * x.unitPrice, 0) : null;
      } else {
        if (!body.address) throw Error('Address is required');
        integer(body.chickens, 'chickens', 0, 10000);
        integer(body.turkeys, 'turkeys', 0, 10000);
        if (body.chickens + body.turkeys < 1) throw Error('At least one bird required');
      }

      const id = uid('KDF'), token = randomBytes(32).toString('hex');
      await sql`INSERT INTO requests (id, token, data, created) VALUES (${id}, ${token}, ${JSON.stringify(body)}, ${now()})`;
      await audit(sql, 'customer', 'Request submitted', id);
      const notifications = await notify(sql, id, 'Request received');
      const automation = body.kind === 'live' ? await notifyAutomation(sql, id, 'order_received') : null;
      return send(201, { id, token, email: notifications?.[0], emailMode: process.env.EMAIL_MODE === 'live' ? 'live' : 'test', automation });
    }

    if (path === '/api/paystack/initialize') {
      const { request: r } = await requestAccess(sql, req, url);
      const payment = await initializePaystack(sql, r.id);
      if (!payment.url) return send(400, { error: payment.detail || 'Paystack checkout unavailable' });
      return send(200, payment);
    }

    if (path === '/api/paystack/webhook' && req.method === 'POST') {
      const secret = process.env.PAYSTACK_SECRET_KEY;
      const signature = String(req.headers['x-paystack-signature'] || '');
      if (!secret || !rawBody || !/^[a-f0-9]{128}$/i.test(signature)) return send(401, { error: 'Invalid signature' });
      const expected = createHmac('sha512', secret).update(rawBody).digest();
      const received = Buffer.from(signature, 'hex');
      if (expected.length !== received.length || !timingSafeEqual(expected, received))
        return send(401, { error: 'Invalid signature' });
      if (body.event !== 'charge.success') return send(200, { ok: true });

      const d = body.data || {};
      const [payment] = await sql`SELECT * FROM paystack_transactions WHERE reference = ${d.reference}`;
      if (!payment || d.status !== 'success' || d.currency !== 'NGN' || Number(d.amount) !== payment.amount)
        return send(400, { error: 'Payment does not match an open order' });
      if (payment.status === 'success') return send(200, { ok: true });

      await sql.begin(async tx => {
        await tx`UPDATE paystack_transactions SET status = 'success', paid_at = ${now()} WHERE reference = ${payment.reference}`;
        await tx`INSERT INTO payments (id, request_id, amount, verified, details, created) VALUES (${uid('PAY')}, ${payment.request_id}, ${payment.amount / 100}, 1, ${'Paystack reference ' + payment.reference}, ${now()})`;
        const [invoice] = await tx`SELECT data FROM invoices WHERE id = ${payment.invoice_id}`;
        const [r] = await tx`SELECT * FROM requests WHERE id = ${payment.request_id}`;
        const [verified] = await tx`SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE request_id = ${payment.request_id} AND verified = 1`;
        const [hold] = await tx`SELECT * FROM holds WHERE request_id = ${payment.request_id}`;
        const requestData = JSON.parse(r.data);
        if (invoice && r && verified.total >= JSON.parse(invoice.data).required &&
          ((requestData.kind === 'live' && requestData.preparation !== 'home-processing') ||
           (hold && (hold.confirmed || Number(hold.expires) > Date.now())))) {
          await tx`UPDATE holds SET confirmed = 1 WHERE request_id = ${payment.request_id}`;
          await tx`UPDATE requests SET status = 'Confirmed' WHERE id = ${payment.request_id}`;
        }
      });
      await audit(sql, 'customer', 'Paystack payment verified', payment.request_id);
      await notify(sql, payment.request_id, 'Payment verified');
      await notifyAutomation(sql, payment.request_id, 'payment_confirmed');
      return send(200, { ok: true });
    }

    if (path === '/api/customer') {
      const { request: r, admin } = await requestAccess(sql, req, url);
      return send(200, await summary(sql, r, admin));
    }

    if (path === '/api/accept') {
      const { request: r } = await requestAccess(sql, req, url);
      const [q] = await sql`SELECT * FROM quotes WHERE request_id = ${r.id} ORDER BY created DESC LIMIT 1`;
      if (!q) throw Error('No quote');
      const d = JSON.parse(q.data);
      if (new Date(d.expiry) <= new Date()) throw Error('Quote expired');
      if (q.accepted) return send(200, { ok: true });
      const s = await getSettings(sql);
      await sql.begin(async tx => {
        await tx`UPDATE quotes SET accepted = 1 WHERE id = ${q.id}`;
        await tx`INSERT INTO invoices (id, request_id, quote_id, data, created) VALUES (${uid('INV')}, ${r.id}, ${q.id}, ${JSON.stringify({ ...d, bank: s.bank })}, ${now()})`;
        await tx`UPDATE requests SET status = 'Awaiting Payment' WHERE id = ${r.id}`;
      });
      await audit(sql, 'customer', 'Quote accepted; invoice issued', r.id);
      await notify(sql, r.id, 'Invoice issued');
      const payment = await initializePaystack(sql, r.id);
      const automation = await notifyAutomation(sql, r.id, 'payment_requested');
      return send(200, { ok: true, payment, automation });
    }

    if (path === '/api/payment' && req.method === 'POST') {
      const { request: r } = await requestAccess(sql, req, url);
      const [inv] = await sql`SELECT id FROM invoices WHERE request_id = ${r.id}`;
      if (!inv) throw Error('Invoice required');
      integer(body.amount, 'amount', 1);
      await sql`INSERT INTO payments (id, request_id, amount, verified, details, created) VALUES (${uid('PAY')}, ${r.id}, ${body.amount}, 0, ${String(body.details || '').slice(0, 2000)}, ${now()})`;
      await audit(sql, 'customer', 'Payment details submitted; awaiting verification', r.id);
      return send(200, { ok: true });
    }

    if (path === '/api/change' && req.method === 'POST') {
      const { request: r } = await requestAccess(sql, req, url);
      if (!['Cancelled', 'Reschedule Requested'].includes(body.status)) throw Error('Invalid request');
      await audit(sql, 'customer', body.status + ': ' + String(body.reason || '').slice(0, 1000), r.id);
      await sql`UPDATE requests SET status = 'Reschedule Requested' WHERE id = ${r.id}`;
      return send(200, { ok: true });
    }

    if (path === '/api/pdf') {
      const { request: r } = await requestAccess(sql, req, url);
      const [invoice] = await sql`SELECT * FROM invoices WHERE request_id = ${r.id} AND id = ${url.searchParams.get('invoice')}`;
      if (!invoice) throw Error('Invoice not found');
      const d = JSON.parse(invoice.data), s = await getSettings(sql), customer = JSON.parse(r.data);
      const [paidRow] = await sql`SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE request_id = ${r.id} AND verified = 1`;
      const paid = paidRow.total;
      const doc = pdf([
        s.brand, s.phone + ' ' + s.email, 'Invoice ' + invoice.id, 'Booking ' + r.id,
        'Customer: ' + customer.name + ' / ' + customer.phone,
        'Visit: ' + customer.date + ' ' + customer.window + ' Africa/Lagos',
        'Location: ' + customer.address,
        ...d.items.map(i => `${i.label}: ${i.quantity} x NGN ${i.rate} = NGN ${i.quantity * i.rate}`),
        'Minimum visit charge: NGN ' + d.minimum, 'Discount: NGN ' + d.discount,
        'Total: NGN ' + d.total, 'Verified payments: NGN ' + paid,
        'Balance: NGN ' + Math.max(0, d.total - paid),
        'Required payment: NGN ' + d.required, 'Due: ' + d.due,
        'Status: ' + (paid >= d.total ? 'Paid' : paid ? 'Part paid' : 'Awaiting payment'),
        'Payment instructions: ' + d.bank, 'Terms: ' + d.terms
      ]);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Disposition', `attachment; filename="${invoice.id}.pdf"`);
      return res.send(doc);
    }

    // --- Admin routes ---

    if (path.startsWith('/api/admin/')) {
      if (!(await isAdmin(req.headers.cookie))) return send(401, { error: 'Admin login required' });

      if (path === '/api/admin/list') {
        const rows = await sql`SELECT * FROM requests ORDER BY created DESC`;
        const results = await Promise.all(rows.map(r => summary(sql, r, true)));
        return send(200, results);
      }

      if (path === '/api/admin/settings') {
        if (req.method === 'GET') return send(200, await getSettings(sql));
        const s = { ...defaults, ...body };
        integer(s.minimum, 'minimum');
        if (s.depositPercent !== null) integer(s.depositPercent, 'deposit percent', 1, 100);
        integer(s.openHour, 'opening hour', 0, 23);
        integer(s.closeHour, 'closing hour', s.openHour + 1, 24);
        integer(s.minutesPerBird, 'duration', 1, 120);
        integer(s.travelBufferMinutes, 'travel buffer', 0, 1440);
        integer(s.holdMinutes, 'hold duration', 1, 10080);
        if (!Array.isArray(s.teams) || !Array.isArray(s.zones) || !Array.isArray(s.rates) || !Array.isArray(s.catalog))
          throw Error('Invalid settings');
        for (const p of s.catalog) {
          if (!p.id || !p.name || !Array.isArray(p.variants) || p.variants.length > 50) throw Error('Invalid catalog product');
          for (const v of p.variants) {
            if (!v.id || !v.label || v.label.length > 100 || (v.price !== null && (!Number.isSafeInteger(v.price) || v.price < 0)))
              throw Error('Invalid catalog variant');
          }
        }
        for (const t of s.teams) integer(t.capacity, 'team capacity', 1, 10000);
        await sql`UPDATE settings SET data = ${JSON.stringify(s)} WHERE id = 1`;
        await audit(sql, 'admin', 'Settings updated');
        return send(200, { ok: true });
      }

      const [r] = await sql`SELECT * FROM requests WHERE id = ${body.id}`;
      if (!r) throw Error('Request not found');

      if (path === '/api/admin/quote') {
        const [acceptedQuote] = await sql`SELECT id FROM quotes WHERE request_id = ${r.id} AND accepted = 1`;
        if (acceptedQuote) throw Error('Accepted quote is immutable; agree changes separately before issuing an additional invoice');
        const s = await getSettings(sql);
        const total = price(body.items, body.discount, s.minimum);
        integer(body.required, 'required payment', 1, total);
        if (!body.terms || !body.due || new Date(body.expiry) <= new Date())
          throw Error('Terms, due date and future expiry required');
        await sql`INSERT INTO quotes (id, request_id, data, accepted, created) VALUES (${uid('Q')}, ${r.id}, ${JSON.stringify({ ...body, minimum: s.minimum, total })}, 0, ${now()})`;
        await sql`UPDATE requests SET status = 'Under Review' WHERE id = ${r.id}`;
        await audit(sql, 'admin', 'Quote created', r.id);
        await notify(sql, r.id, 'Quote ready');
        const automation = r.data && JSON.parse(r.data).kind === 'live' ? await notifyAutomation(sql, r.id, 'quote_ready') : null;
        return send(200, { ok: true, total, automation });
      }

      if (path === '/api/admin/hold') {
        const s = await getSettings(sql);
        const t = s.teams.find(t => t.name === body.team);
        if (!t) throw Error('Configure team first');
        const dt = new Date(body.start);
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', hourCycle: 'h23', weekday: 'short'
        }).formatToParts(dt).map(p => [p.type, p.value]));
        const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
        const date = `${parts.year}-${parts.month}-${parts.day}`;
        if (!s.workingDays.includes(day) || s.blockedDates.includes(date) || Number(parts.hour) < s.openHour)
          throw Error('Outside configured availability');
        const end = body.start + (body.workload * s.minutesPerBird + s.travelBufferMinutes) * 60000;
        if (Number(parts.hour) + (end - body.start) / 3600000 > s.closeHour)
          throw Error('Visit exceeds working hours');
        await reserve(sql, r.id, { ...body, end, capacity: t.capacity, minutes: s.holdMinutes });
        await audit(sql, 'admin', 'Capacity held', r.id);
        return send(200, { ok: true });
      }

      if (path === '/api/admin/verify') {
        const [p] = await sql`SELECT * FROM payments WHERE id = ${body.payment} AND request_id = ${r.id}`;
        if (!p) throw Error('Payment not found');
        await sql.begin(async tx => {
          await tx`UPDATE payments SET verified = 1 WHERE id = ${p.id}`;
          const [invoice] = await tx`SELECT data FROM invoices WHERE request_id = ${r.id} ORDER BY created DESC LIMIT 1`;
          const [h] = await tx`SELECT * FROM holds WHERE request_id = ${r.id}`;
          const [paidRow] = await tx`SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE request_id = ${r.id} AND verified = 1`;
          const requestData = JSON.parse(r.data);
          if (invoice && paidRow.total >= JSON.parse(invoice.data).required &&
            ((requestData.kind === 'live' && requestData.preparation !== 'home-processing') ||
             (h && (h.confirmed || Number(h.expires) > Date.now())))) {
            await tx`UPDATE holds SET confirmed = 1 WHERE request_id = ${r.id}`;
            await tx`UPDATE requests SET status = 'Confirmed' WHERE id = ${r.id}`;
          } else {
            await audit(tx, 'admin', 'Payment verified; capacity/payment review required', r.id);
          }
        });
        await audit(sql, 'admin', 'Payment verified', r.id);
        await notify(sql, r.id, 'Payment verified');
        const automation = JSON.parse(r.data).kind === 'live' ? await notifyAutomation(sql, r.id, 'payment_confirmed') : null;
        return send(200, { ok: true, automation });
      }

      if (path === '/api/admin/status') {
        const transitions = {
          'Requested': ['Under Review', 'Cancelled'],
          'Under Review': ['Cancelled', 'Reschedule Requested'],
          'Awaiting Payment': ['Cancelled', 'Reschedule Requested'],
          'Confirmed': ['Team En Route', 'Cancelled', 'Reschedule Requested'],
          'Team En Route': ['Processing', 'Cancelled'],
          'Processing': ['Completed'],
          'Reschedule Requested': ['Under Review', 'Cancelled']
        };
        if (!transitions[r.status]?.includes(body.status)) throw Error('Invalid state transition');
        await sql`UPDATE requests SET status = ${body.status} WHERE id = ${r.id}`;
        if (body.status === 'Cancelled') await sql`DELETE FROM holds WHERE request_id = ${r.id}`;
        await audit(sql, 'admin', 'Status: ' + body.status, r.id);
        await notify(sql, r.id, body.status);
        return send(200, { ok: true });
      }

      if (path === '/api/admin/note') {
        await sql`UPDATE requests SET internal_notes = ${String(body.note || '')} WHERE id = ${r.id}`;
        await audit(sql, 'admin', 'Internal notes updated', r.id);
        return send(200, { ok: true });
      }

      if (path === '/api/admin/email') {
        const recipient = process.env.NODE_ENV === 'production' ? JSON.parse(r.data).email : process.env.EMAIL_TEST_TO;
        if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM || !recipient) {
          await notify(sql, r.id, 'Manual invoice email');
          return send(503, { error: 'Email provider or recipient unavailable. Download PDF and share manually.' });
        }
        const [invoice] = await sql`SELECT * FROM invoices WHERE request_id = ${r.id} ORDER BY created DESC LIMIT 1`;
        if (!invoice) throw Error('Invoice required');
        const origin = process.env.PUBLIC_URL;
        if (!origin?.startsWith('https://')) throw Error('Configure HTTPS PUBLIC_URL for secure customer links');
        const link = origin.replace(/\/$/, '') + '/farms/customer#' + new URLSearchParams({ id: r.id, token: r.token });
        let accepted = false, detail = '';
        try {
          const response = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              from: process.env.EMAIL_FROM, to: [recipient],
              subject: 'Kings Delights Farms invoice ' + invoice.id,
              text: 'Your invoice ' + invoice.id + ' for booking ' + r.id + ' is ready. View and download your PDF securely: ' + link + '\nPayment requires administrator verification.'
            }),
            signal: AbortSignal.timeout(15000)
          });
          accepted = response.ok;
          detail = accepted ? 'Provider accepted request' : 'Provider rejected: HTTP ' + response.status;
        } catch { detail = 'Provider request failed'; }
        await sql`INSERT INTO notifications (request_id, event, status, detail, created) VALUES (${r.id}, 'Invoice email', ${accepted ? 'Accepted' : 'Failed'}, ${detail}, ${now()})`;
        await audit(sql, 'admin', 'Invoice email ' + (accepted ? 'accepted' : 'failed'), r.id);
        return send(accepted ? 200 : 502, accepted ? { ok: true, status: 'Provider accepted request' } : { error: detail });
      }
    }

    return send(404, { error: 'Not found' });
  } catch (e) {
    return send(400, { error: e.message });
  }
}
