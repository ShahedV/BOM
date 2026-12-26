import { normLifecycle, classifyStock, parseDays } from '../lib/normalize.js';
import { httpError } from '../lib/http.js';

export const id = 'farnell';
export const label = 'Farnell';
export const fields = ['farnell'];

function findProductList(node, depth = 0) {
  if (!node || depth > 6) return null;
  if (Array.isArray(node)) {
    if (node.length && typeof node[0] === 'object' && (node[0].sku || node[0].manufacturerPartNumber)) return node;
    for (const it of node) {
      const r = findProductList(it, depth + 1);
      if (r) return r;
    }
    return null;
  }
  if (typeof node === 'object') {
    for (const k of Object.keys(node)) {
      const r = findProductList(node[k], depth + 1);
      if (r) return r;
    }
  }
  return null;
}

function toNum(v) {
  if (v == null) return null;
  const n = parseFloat(String(v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? null : n;
}

export async function lookup(pn, keys) {
  const params = new URLSearchParams({
    term: 'manuPartNum:' + pn,
    'storeInfo.id': 'www.newark.com',
    'resultsSettings.offset': '0',
    'resultsSettings.numberOfResults': '5',
    'resultsSettings.responseGroup': 'medium',
    'callInfo.responseDataFormat': 'JSON',
    'callInfo.apiKey': keys.farnell,
  });
  const r = await fetch('https://api.element14.com/catalog/products?' + params.toString(), {
    headers: { Accept: 'application/json' },
  });
  if (!r.ok) throw await httpError('Farnell', r);
  const j = await r.json();
  const list = findProductList(j);
  if (!list || !list.length) return { source: id, ok: false, error: 'not found' };

  const exact = list.find((p) => String(p.manufacturerPartNumber || '').toUpperCase() === pn.toUpperCase());
  const p = exact || list[0];

  const qty = p.stock ? toNum(p.stock.level) : toNum(p.quantityAvailable);
  const stockText = [p.stock && p.stock.levelDescription, p.stock && p.stock.buyToOrder].filter(Boolean).join(' | ') || null;

  const rawPrices = p.productPrice || p.prices || [];
  const breaks = (Array.isArray(rawPrices) ? rawPrices : []).map((b) => ({
    qty: toNum(b.from) ?? toNum(b.breakQuantity) ?? 1,
    price: toNum(b.price),
    currency: b.currency || 'USD',
  })).filter((b) => b.price != null);

  return {
    source: id,
    ok: true,
    matched: p.sku || null,
    mfrPart: p.manufacturerPartNumber || null,
    stock: {
      qty,
      status: classifyStock(qty, stockText),
      text: stockText,
      leadDays: parseDays(p.leadTime || p.factoryLeadTime),
      leadText: p.leadTime || p.factoryLeadTime || null,
    },
    lifecycle: normLifecycle([p.productStatus, p.lifecycle, p.statusText].filter(Boolean).join(' ')),
    breaks,
    url: p.sku ? ('https://www.newark.com/p/' + encodeURIComponent(p.sku)) : (p.displayName ? null : null),
    currencyHint: 'USD',
  };
}
