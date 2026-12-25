import { normLifecycle, classifyStock, parseDays } from '../lib/normalize.js';

export const id = 'digikey';
export const label = 'DigiKey';
export const fields = ['digikeyClientId', 'digikeySecret'];

let token = null;
let tokenExp = 0;

async function getToken(clientId, secret) {
  if (token && Date.now() < tokenExp - 60000) return token;
  const body = new URLSearchParams({ client_id: clientId, client_secret: secret, grant_type: 'client_credentials' });
  const r = await fetch('https://api.digikey.com/v1/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!r.ok) throw new Error('DigiKey token HTTP ' + r.status);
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

export async function lookup(pn, keys) {
  const clientId = keys.digikeyClientId;
  const t = await getToken(clientId, keys.digikeySecret);
  const r = await fetch('https://api.digikey.com/Search/v3/Products/Keyword', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: 'Bearer ' + t,
      'X-DIGIKEY-Client-Id': clientId,
      'X-DIGIKEY-Locale-Site': 'US',
      'X-DIGIKEY-Locale-Language': 'en',
      'X-DIGIKEY-Locale-Currency': 'USD',
    },
    body: JSON.stringify({ Keywords: pn, RecordCount: 10, RecordStartPosition: 0, ExcludeMarketPlaceProducts: true }),
  });
  if (!r.ok) throw new Error('DigiKey HTTP ' + r.status);
  const j = await r.json();
  const list = j.Products || [];
  if (!list.length) return { source: id, ok: false, error: 'not found' };

  const exact = list.find((p) => String(p.ManufacturerProductNumber || '').toUpperCase() === pn.toUpperCase());
  const p = exact || list[0];

  const qty = toNum(p.QuantityAvailable);
  const onOrder = toNum(p.QuantityOnOrder);
  const leadWeeks = p.ManufacturerLeadWeeks ? parseDays(p.ManufacturerLeadWeeks + ' week') : null;
  const leadDays = p.ManufacturerLeadDays != null ? toNum(p.ManufacturerLeadDays) : leadWeeks;

  const breaks = (p.StandardPricing || []).map((b) => ({
    qty: toNum(b.BreakQuantity),
    price: toNum(b.UnitPrice),
    currency: 'USD',
  })).filter((b) => b.qty != null && b.price != null);
  if (!breaks.length && toNum(p.UnitPrice) != null) breaks.push({ qty: 1, price: toNum(p.UnitPrice), currency: 'USD' });

  const statusText = [p.ProductStatus && p.ProductStatus.Status, p.QuantityAvailable, p.ReportedPrice, onOrder ? 'on order' : '']
    .filter(Boolean).join(' | ');

  return {
    source: id,
    ok: true,
    matched: p.DigiKeyPartNumber || null,
    mfrPart: p.ManufacturerProductNumber || null,
    stock: {
      qty,
      status: classifyStock(qty, statusText),
      text: qty != null ? String(qty) : null,
      leadDays,
      leadText: leadDays != null ? leadDays + ' days' : null,
      onOrder,
    },
    lifecycle: normLifecycle(p.ProductStatus && p.ProductStatus.Status),
    breaks,
    url: p.ProductUrl || null,
  };
}
