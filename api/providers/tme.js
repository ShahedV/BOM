import { normLifecycle, classifyStock, parseDays, parseIsoDuration, daysUntil } from '../lib/normalize.js';
import { httpError } from '../lib/http.js';

export const id = 'tme';
export const label = 'TME';
export const fields = ['tmeClientId', 'tmeClientSecret'];

// TME API v2 (tokens issued after 2026-05-14 only work with v2).
const BASE = String(process.env.TME_BASE || 'https://api.tme.eu').replace(/\/$/, '');
const COUNTRY = process.env.TME_COUNTRY || 'PL';

let token = null;
let tokenExp = 0;

async function getToken(clientId, secret) {
  if (token && Date.now() < tokenExp - 30000) return token;
  const basic = Buffer.from(clientId + ':' + secret).toString('base64');
  const r = await fetch(BASE + '/auth/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: 'Basic ' + basic,
      Accept: 'application/json',
    },
    body: 'grant_type=client_credentials',
  });
  if (!r.ok) throw await httpError('TME token', r);
  const j = await r.json();
  token = j.access_token;
  tokenExp = Date.now() + (j.expires_in || 300) * 1000;
  if (!token) throw new Error('TME token missing in response');
  return token;
}

function num(v) {
  if (v == null) return null;
  const n = parseFloat(String(v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? null : n;
}

function lifecycleFromStatuses(st) {
  const s = st.join(' ').toUpperCase();
  if (s.includes('NOT_IN_OFFER') || s.includes('PRODUCT_BLOCKED')) return 'eol';
  if (s.includes('ONLY_FOR_SPECIAL_ORDER') || s.includes('AVAILABLE_WHILE_STOCKS_LAST')) return 'ltb';
  if (s.includes('HARDLY_AVAILABLE')) return 'nrnd';
  return normLifecycle('');
}

export async function lookup(pn, keys) {
  const t = await getToken(keys.tmeClientId, keys.tmeClientSecret);
  const auth = {
    Authorization: 'Bearer ' + t,
    Accept: 'application/json',
    'Accept-Language': 'en',
    'request-context': 'anonymous',
  };

  // 1) resolve MPN -> TME symbol
  const p1 = new URLSearchParams();
  p1.append('mpns[]', pn);
  p1.append('country', COUNTRY);
  const r1 = await fetch(BASE + '/products?' + p1.toString(), { headers: auth });
  if (!r1.ok) throw await httpError('TME search', r1);
  const j1 = await r1.json();
  const elements = (j1.data && (j1.data.elements || j1.data.products)) || [];
  if (!elements.length) return { source: id, ok: false, error: 'not found' };

  const el = elements[0];
  const symbol = el.symbol || null;
  if (!symbol) return { source: id, ok: false, error: 'symbol missing in response' };

  // 2) prices / stock / delivery
  const p2 = new URLSearchParams();
  p2.append('symbols[]', symbol);
  p2.append('country', COUNTRY);
  p2.append('currency', 'USD');
  ['prices', 'stock', 'delivery'].forEach((s) => p2.append('scope[]', s));
  p2.append('amounts[]', '1');
  const r2 = await fetch(BASE + '/products/data?' + p2.toString(), { headers: auth });
  let d = {};
  if (r2.ok) {
    const j2 = await r2.json();
    d = (j2.data && (j2.data.elements || j2.data)) || {};
    if (Array.isArray(d)) d = d[0] || {};
  } else {
    throw await httpError('TME data', r2);
  }

  const qty = num(d.stock_quantity) ?? num(el.stock_quantity);
  const priceEls = (d.prices && d.prices.elements) || [];
  const currency = (d.prices && d.prices.currency) || 'USD';
  const breaks = priceEls.map((b) => ({ qty: num(b.amount), price: num(b.price), currency }))
    .filter((b) => b.qty != null && b.price != null);

  // deliveries: in-stock line, otherwise waiting period / supply date
  const del = (d.deliveries && d.deliveries.elements) || [];
  const inStockLine = del.find((x) => String(x.status).includes('IN_STOCK') && num(x.amount) > 0);
  const future = del.filter((x) => x.data && (x.data.waiting_period || x.data.supply_date))
    .sort((a, b) => (daysUntil(a.data.supply_date) || 9e9) - (daysUntil(b.data.supply_date) || 9e9))[0];
  let leadDays = null;
  let leadText = null;
  if (future && future.data) {
    const w = future.data.waiting_period;
    leadDays = parseIsoDuration(w) ?? daysUntil(future.data.supply_date);
    const weeks = leadDays != null ? Math.round(leadDays / 7) : null;
    leadText = weeks != null ? weeks + ' weeks (' + (future.data.supply_date || w) + ')' : (w || future.data.supply_date || null);
  }

  const statuses = [
    ...(el.product_status || []),
    ...(inStockLine ? ['IN_STOCK'] : []),
    ...(future ? ['ON_ORDER'] : []),
  ].map((s) => String(s));

  const moq = num(el.minimal_amount);

  return {
    source: id,
    ok: true,
    matched: symbol,
    mfrPart: (el.manufacturer_symbols && el.manufacturer_symbols[0]) || pn,
    stock: {
      qty,
      status: classifyStock(qty, statuses.join(' ') + (future ? ' on order' : '')),
      text: qty != null ? String(qty) : null,
      leadDays,
      leadText,
      moq: moq && moq > 1 ? moq : null,
    },
    lifecycle: lifecycleFromStatuses(statuses),
    breaks,
    url: 'https://www.tme.eu/en/details/' + String(symbol).toLowerCase() + '/',
  };
}
