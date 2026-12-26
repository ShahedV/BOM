import { normLifecycle, classifyStock, parseDays } from '../lib/normalize.js';
import { httpError } from '../lib/http.js';

export const id = 'digikey';
export const label = 'DigiKey';
export const fields = ['digikeyClientId', 'digikeySecret'];

// Production by default. Sandbox host: https://sandbox-api.digikey.com
const BASE = String(process.env.DIGIKEY_BASE || 'https://api.digikey.com').replace(/\/$/, '');
// 'v4' (Product Information V4, current) or 'v3' (legacy keyword search)
const VER = String(process.env.DIGIKEY_API_VERSION || 'v4').toLowerCase();

let token = null;
let tokenExp = 0;

async function getToken(clientId, secret) {
  if (token && Date.now() < tokenExp - 60000) return token;
  const body = new URLSearchParams({ client_id: clientId, client_secret: secret, grant_type: 'client_credentials' });
  const r = await fetch(BASE + '/v1/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!r.ok) throw await httpError('DigiKey token', r);
  const j = await r.json();
  token = j.access_token;
  tokenExp = Date.now() + (j.expires_in || 600) * 1000;
  return token;
}

function toNum(v) {
  if (v == null) return null;
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? null : n;
}

function headers(clientId, t) {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: 'Bearer ' + t,
    'X-DIGIKEY-Client-Id': clientId,
    'X-DIGIKEY-Locale-Site': 'US',
    'X-DIGIKEY-Locale-Language': 'en',
    'X-DIGIKEY-Locale-Currency': 'USD',
  };
}

function pickPricing(list) {
  return (list || []).map((b) => ({
    qty: toNum(b.BreakQuantity ?? b.breakQuantity ?? b.minQuantity),
    price: toNum(b.UnitPrice ?? b.unitPrice ?? b.price),
    currency: b.Currency ?? b.currency ?? 'USD',
  })).filter((b) => b.qty != null && b.price != null);
}

function normalizeV3(p) {
  const qty = toNum(p.QuantityAvailable);
  const onOrder = toNum(p.QuantityOnOrder);
  const leadDays = p.ManufacturerLeadDays != null ? toNum(p.ManufacturerLeadDays)
    : (p.ManufacturerLeadWeeks ? parseDays(p.ManufacturerLeadWeeks + ' week') : null);
  let breaks = pickPricing(p.StandardPricing);
  if (!breaks.length && toNum(p.UnitPrice) != null) breaks = [{ qty: 1, price: toNum(p.UnitPrice), currency: 'USD' }];
  const status = p.ProductStatus && p.ProductStatus.Status;
  return {
    matched: p.DigiKeyPartNumber || null,
    mfrPart: p.ManufacturerProductNumber || null,
    qty, onOrder, leadDays, breaks, status,
    url: p.ProductUrl || null,
  };
}

function normalizeV4(p) {
  const variations = p.productVariations || p.ProductVariations || [];
  const v = variations.find((x) => (x.standardPricing || x.StandardPricing || []).length)
    || variations[0] || {};
  const qty = toNum(v.quantityAvailable ?? v.QuantityAvailable ?? p.quantityAvailable);
  const leadDays = (v.manufacturerLeadDays ?? p.manufacturerLeadDays) != null
    ? toNum(v.manufacturerLeadDays ?? p.manufacturerLeadDays)
    : ((v.manufacturerLeadWeeks ?? p.manufacturerLeadWeeks) ? parseDays((v.manufacturerLeadWeeks ?? p.manufacturerLeadWeeks) + ' week') : null);
  let breaks = pickPricing(v.standardPricing || v.StandardPricing || p.standardPricing);
  if (!breaks.length) {
    const up = toNum(v.unitPrice ?? p.unitPrice);
    if (up != null) breaks = [{ qty: 1, price: up, currency: 'USD' }];
  }
  const status = (v.productStatus && v.productStatus.status) || (p.productStatus && p.productStatus.status) || null;
  return {
    matched: v.digiKeyProductNumber || v.digikeyProductNumber || p.digiKeyProductNumber || null,
    mfrPart: p.manufacturerProductNumber || v.manufacturerProductNumber || null,
    qty, onOrder: toNum(p.quantityOnOrder), leadDays, breaks, status,
    url: v.productUrl || p.productUrl || null,
  };
}

export async function lookup(pn, keys) {
  const clientId = keys.digikeyClientId;
  const t = await getToken(clientId, keys.digikeySecret);

  const isV4 = VER !== 'v3';
  const url = isV4 ? BASE + '/products/v4/search/keyword' : BASE + '/Search/v3/Products/Keyword';
  const body = isV4
    ? { Keywords: pn, limit: 10, offset: 0 }
    : { Keywords: pn, RecordCount: 10, RecordStartPosition: 0, ExcludeMarketPlaceProducts: true };

  const r = await fetch(url, { method: 'POST', headers: headers(clientId, t), body: JSON.stringify(body) });
  if (!r.ok) throw await httpError('DigiKey', r);
  const j = await r.json();

  const list = j.products || j.Products || [];
  if (!list.length) return { source: id, ok: false, error: 'not found' };

  const exact = list.find((p) => String(p.manufacturerProductNumber || p.ManufacturerProductNumber || '').toUpperCase() === pn.toUpperCase());
  const p = exact || list[0];
  const n = isV4 ? normalizeV4(p) : normalizeV3(p);

  const statusText = [n.status, n.qty, n.onOrder ? 'on order' : ''].filter(Boolean).join(' | ');

  return {
    source: id,
    ok: true,
    matched: n.matched,
    mfrPart: n.mfrPart,
    stock: {
      qty: n.qty,
      status: classifyStock(n.qty, statusText),
      text: n.qty != null ? String(n.qty) : null,
      leadDays: n.leadDays,
      leadText: n.leadDays != null ? n.leadDays + ' days' : null,
      onOrder: n.onOrder,
    },
    lifecycle: normLifecycle(n.status),
    breaks: n.breaks,
    url: n.url,
  };
}
