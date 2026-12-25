// Shared helpers: stock/lifecycle classification and FX conversion.

export function normLifecycle(text) {
  const s = String(text || '').toLowerCase();
  if (!s) return 'unknown';
  if (s.includes('not recommended') || s.includes('nrnd')) return 'nrnd';
  if (s.includes('last time') || s.includes('ltb') || s.includes('last buy')) return 'ltb';
  if (s.includes('obsolete') || s.includes('eol') || s.includes('end of life') || s.includes('discontinu')) return 'eol';
  if (s.includes('active') || s.includes('production') || s.includes('in production') || s.includes('new')) return 'active';
  return 'unknown';
}

export function classifyStock(qty, text) {
  const t = String(text || '').toLowerCase();
  const n = typeof qty === 'number' && !isNaN(qty) ? qty : null;
  if (n !== null && n > 0) return 'in_stock';
  if (t.includes('on order') || t.includes('backorder') || t.includes('back order') || t.includes('factory lead') || t.includes('non-stock') || t.includes('nonstock')) return 'on_order';
  if (n === 0) return 'out_of_stock';
  if (t.includes('out of stock') || t.includes('no stock')) return 'out_of_stock';
  return 'unknown';
}

export function pickPrice(breaks, qty) {
  if (!breaks || !breaks.length) return null;
  const sorted = [...breaks].filter((b) => b.qty != null && b.price != null).sort((a, b) => a.qty - b.qty);
  if (!sorted.length) return null;
  let chosen = sorted[0];
  for (const b of sorted) if (b.qty <= qty) chosen = b;
  return chosen.price;
}

export function parseDays(text) {
  const s = String(text || '').toLowerCase();
  const m = s.match(/(\d+(?:\.\d+)?)\s*(week|wk|day|d\b)/);
  if (!m) return null;
  const v = parseFloat(m[1]);
  return m[2].startsWith('w') ? Math.round(v * 7) : Math.round(v);
}
