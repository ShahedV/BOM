import { normLifecycle, classifyStock, parseDays } from '../lib/normalize.js';

export const id = 'tme';
export const label = 'TME';
export const fields = ['tmeClientId', 'tmeClientSecret'];

const BASE = process.env.TME_BASE || 'https://api.tme.eu';

let token = null;
let tokenExp = 0;

async function getToken(clientId, secret) {
  if (token && Date.now() < tokenExp - 60000) return token;
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: secret,
  });
  const r = await fetch(BASE + '/Token.json', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body,
  });
  if (!r.ok) throw new Error('TME token HTTP ' + r.status);
  const j = await r.json();
  token = j.access_token || j.token;
  tokenExp = Date.now() + (j.expires_in || 600) * 1000;
  if (!token) throw new Error('TME token missing in response');
  return token;
}

function firstNumber(obj, keys) {
  for (const k of keys) {
    if (obj && obj[k] != null) {
      const n = parseFloat(String(obj[k]).replace(/[^0-9.\-]/g, ''));
      if (!isNaN(n)) return n;
    }
  }
  return null;
}

function extractBreaks(item) {
  const raw = item.price_list || item.prices || item.price_breaks || item.priceList || null;
  const out = [];
  if (Array.isArray(raw)) {
    for (const b of raw) {
      const q = firstNumber(b, ['amount', 'quantity', 'qty', 'min_quantity']);
      const p = firstNumber(b, ['price', 'unit_price', 'value']);
      if (q != null && p != null) out.push({ qty: q, price: p, currency: 'USD' });
    }
  } else {
    const p = firstNumber(item, ['unit_price', 'price']);
    if (p != null) out.push({ qty: 1, price: p, currency: 'USD' });
  }
  return out;
}

export async function lookup(pn, keys) {
  const t = await getToken(keys.tmeClientId, keys.tmeClientSecret);
  const body = new URLSearchParams({
    token: t,
    country: 'PL',
    language: 'en',
    currency: 'USD',
    symbols: pn,
  });
  const r = await fetch(BASE + '/Products/Search.json', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body,
  });
  if (!r.ok) throw new Error('TME HTTP ' + r.status);
  const j = await r.json();
  const list = (j.data && (j.data.product_list || j.data.products)) || j.product_list || j.products || [];
  if (!list.length) return { source: id, ok: false, error: 'not found' };

  const exact = list.find((p) => String(p.original_symbol || p.symbol || '').toUpperCase() === pn.toUpperCase());
  const p = exact || list[0];

  const qty = firstNumber(p, ['stock', 'quantity', 'available_quantity', 'in_stock']);
  const leadText = p.lead_time || p.delivery_time || null;
  const breaks = extractBreaks(p);

  return {
    source: id,
    ok: true,
    matched: p.symbol || null,
    mfrPart: p.original_symbol || null,
    stock: {
      qty,
      status: classifyStock(qty, [p.status, p.product_status, leadText].filter(Boolean).join(' | ')),
      text: p.stock === undefined ? null : String(p.stock),
      leadDays: parseDays(leadText),
      leadText,
    },
    lifecycle: normLifecycle(p.product_status || p.status || p.lifecycle),
    breaks,
    url: p.symbol ? ('https://www.tme.eu/en/details/' + String(p.symbol).toLowerCase() + '/') : null,
  };
}
