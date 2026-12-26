import { normLifecycle, classifyStock, parseDays } from '../lib/normalize.js';
import { pickPrice } from '../lib/normalize.js';
import { httpError } from '../lib/http.js';

export const id = 'tme';
export const label = 'TME';
export const fields = ['tmeClientId', 'tmeClientSecret'];

// TME API v2 (tokens issued after 2026-05-14 work only with v2).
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

// walk an object and collect price-break-like arrays
function findBreaks(node, depth = 0) {
  if (!node || depth > 6) return null;
  if (Array.isArray(node)) {
    if (node.length && typeof node[0] === 'object') {
      const mapped = node.map((b) => ({
        qty: num(b.amount ?? b.quantity ?? b.qty ?? b.min_quantity),
        price: num(b.price ?? b.value ?? b.net_price ?? b.unit_price),
        currency: b.currency || 'USD',
      })).filter((b) => b.qty != null && b.price != null);
      if (mapped.length) return mapped;
    }
    for (const it of node) {
      const r = findBreaks(it, depth + 1);
      if (r) return r;
    }
    return null;
  }
  if (typeof node === 'object') {
    for (const k of Object.keys(node)) {
      const r = findBreaks(node[k], depth + 1);
      if (r) return r;
    }
  }
  return null;
}

function findNumber(node, keys, depth = 0) {
  if (!node || depth > 6) return null;
  if (typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const it of node) {
      const r = findNumber(it, keys, depth + 1);
      if (r != null) return r;
    }
    return null;
  }
  for (const k of Object.keys(node)) {
    if (keys.includes(k.toLowerCase())) {
      const n = num(node[k]);
      if (n != null) return n;
    }
  }
  for (const k of Object.keys(node)) {
    const r = findNumber(node[k], keys, depth + 1);
    if (r != null) return r;
  }
  return null;
}

function statusesOf(el) {
  const arr = el.statuses || el.status || el.product_statuses || [];
  if (Array.isArray(arr)) return arr.map((s) => (typeof s === 'string' ? s : (s.code || s.name || '')));
  return [String(arr)];
}

function lifecycleFromStatuses(st) {
  const s = st.join(' ').toUpperCase();
  if (s.includes('NOT_IN_OFFER') || s.includes('PRODUCT_BLOCKED')) return 'eol';
  if (s.includes('ONLY_FOR_SPECIAL_ORDER') || s.includes('AVAILABLE_WHILE_STOCKS_LAST')) return 'ltb';
  if (s.includes('HARDLY_AVAILABLE')) return 'nrnd';
  if (s.includes('NEW')) return 'active';
  return normLifecycle('');
}

export async function lookup(pn, keys) {
  const t = await getToken(keys.tmeClientId, keys.tmeClientSecret);
  const auth = { Authorization: 'Bearer ' + t, Accept: 'application/json', 'Accept-Language': 'en', 'request-context': 'anonymous' };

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
  const symbol = el.symbol || el.symbol_name || null;
  if (!symbol) return { source: id, ok: false, error: 'symbol missing in response' };

  // 2) prices / stock / delivery
  const p2 = new URLSearchParams();
  p2.append('symbols[]', symbol);
  p2.append('country', COUNTRY);
  p2.append('currency', 'USD');
  ['prices', 'stock', 'delivery'].forEach((s) => p2.append('scope[]', s));
  p2.append('amounts[]', '1');
  const r2 = await fetch(BASE + '/products/data?' + p2.toString(), { headers: auth });
  let el2 = {};
  if (r2.ok) {
    const j2 = await r2.json();
    el2 = (j2.data && (j2.data.elements || j2.data)) || {};
    if (Array.isArray(el2)) el2 = el2[0] || {};
  }

  const merged = { ...el, ...(el2 || {}) };
  const breaks = findBreaks(merged) || [];
  const qty = findNumber(merged, ['quantity', 'stock', 'available_quantity', 'qty', 'in_stock']);
  const st = statusesOf(merged);
  const statusText = st.join(' ');
  const leadDays = findNumber(merged, ['days', 'delivery_days', 'lead_time_days']);

  return {
    source: id,
    ok: true,
    matched: symbol,
    mfrPart: merged.mpn || merged.original_symbol || merged.manufacturer_part_number || pn,
    stock: {
      qty,
      status: classifyStock(qty, statusText),
      text: statusText || (qty != null ? String(qty) : null),
      leadDays,
      leadText: leadDays != null ? leadDays + ' days' : null,
    },
    lifecycle: lifecycleFromStatuses(st),
    breaks,
    url: symbol ? ('https://www.tme.eu/en/details/' + String(symbol).toLowerCase() + '/') : null,
  };
}
