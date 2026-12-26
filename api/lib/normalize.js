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

// ISO-8601 duration like P17W, P3M, P10D -> days
export function parseIsoDuration(text) {
  const s = String(text || '').toUpperCase();
  const m = s.match(/^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?/);
  if (!m) return null;
  const [, y, mo, w, d] = m.map((v) => (v ? parseInt(v, 10) : 0));
  const days = (y || 0) * 365 + (mo || 0) * 30 + (w || 0) * 7 + (d || 0);
  return days > 0 ? days : null;
}

// ISO date (YYYY-MM-DD) -> days from today
export function daysUntil(dateStr) {
  const t = Date.parse(dateStr);
  if (isNaN(t)) return null;
  return Math.max(0, Math.round((t - Date.now()) / 86400000));
}
