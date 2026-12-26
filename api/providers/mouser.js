import { normLifecycle, classifyStock, parseDays } from '../lib/normalize.js';
import { httpError } from '../lib/http.js';

export const id = 'mouser';
export const label = 'Mouser';
export const fields = ['mouser'];

function toNum(v) {
  if (v == null) return null;
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? null : n;
}

export async function lookup(pn, keys) {
  const key = keys.mouser;
  const url = 'https://api.mouser.com/api/v1/search/partnumber?apiKey=' + encodeURIComponent(key);
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ SearchByPartRequest: { mouserPartNumber: pn, partSearchOptions: 'None' } }),
  });
  if (!r.ok) throw await httpError('Mouser', r);
  const j = await r.json();
  const parts = (j.SearchResults && j.SearchResults.Parts) || [];
  if (!parts.length) {
    const errs = Array.isArray(j.Errors) ? j.Errors.map((e) => (e.Message || e.Code || '')).join('; ') : '';
    return { source: id, ok: false, error: 'not found' + (errs ? ' (' + errs.slice(0, 120) + ')' : '') };
  }

  const exact = parts.find((p) => String(p.ManufacturerPartNumber || '').toUpperCase() === pn.toUpperCase());
  const p = exact || parts[0];

  const qty = toNum(p.AvailabilityInStock) ?? toNum(p.Availability);
  const leadText = p.LeadTime || p.FactoryLeadTime || null;
  const breaks = (p.PriceBreaks || []).map((b) => ({
    qty: toNum(b.Quantity),
    price: toNum(b.Price),
    currency: b.Currency || 'USD',
  })).filter((b) => b.qty != null && b.price != null);

  const statusText = [p.Availability, p.LifecycleStatus, p.ProductStatus, p.Status, p.Description]
    .filter(Boolean).join(' | ');

  return {
    source: id,
    ok: true,
    matched: p.MouserPartNumber || null,
    mfrPart: p.ManufacturerPartNumber || null,
    stock: {
      qty,
      status: classifyStock(qty, statusText),
      text: p.Availability || null,
      leadDays: parseDays(leadText),
      leadText,
    },
    lifecycle: normLifecycle(p.LifecycleStatus || p.ProductStatus || p.Status),
    breaks,
    url: p.ProductDetailUrl || null,
  };
}
