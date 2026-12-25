// Vercel serverless function: POST /api/quote
// Body: { rows: [{pn, qty, mfr}], keys: {mouser, digikeyClientId, digikeySecret}, demo?: true }
// Returns: { results: [...], totals: {...}, errors: [...] }

const CONCURRENCY = 4;

function toNumber(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  const s = String(v).replace(/[^0-9.\-]/g, '');
  const n = parseFloat(s);
  return isNaN(n) ? null : n;
}

async function pool(items, limit, worker) {
  const out = new Array(items.length);
  let i = 0;
  async function run() {
    while (i < items.length) {
      const idx = i++;
      try { out[idx] = await worker(items[idx], idx); }
      catch (e) { out[idx] = { error: String(e && e.message || e) }; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return out;
}

async function mouserLookup(pn, apiKey) {
  const url = 'https://api.mouser.com/api/v1/search/partnumber?apiKey=' + encodeURIComponent(apiKey);
  const body = { SearchByPartRequest: { mouserPartNumber: pn, partSearchOptions: 'None' } };
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error('Mouser HTTP ' + r.status);
  const j = await r.json();
  const parts = (j.SearchResults && j.SearchResults.Parts) || [];
  if (!parts.length) return { source: 'mouser', ok: false, error: 'not found' };
  const p = parts[0];
  const breaks = (p.PriceBreaks || []).map((b) => ({
    qty: toNumber(b.Quantity),
    price: toNumber(b.Price),
    currency: b.Currency || 'USD',
  })).filter((b) => b.qty !== null && b.price !== null);
  return {
    source: 'mouser',
    ok: true,
    matched: p.MouserPartNumber || null,
    mfrPart: p.ManufacturerPartNumber || null,
    stock: toNumber(p.AvailabilityInStock) !== null ? toNumber(p.AvailabilityInStock) : toNumber(p.Availability),
    availabilityText: p.Availability || null,
    leadTime: p.LeadTime || null,
    currency: (breaks[0] && breaks[0].currency) || 'USD',
    breaks,
    url: p.ProductDetailUrl || null,
  };
}

let digiToken = null;
let digiTokenExp = 0;

async function digikeyToken(clientId, secret) {
  if (digiToken && Date.now() < digiTokenExp - 60000) return digiToken;
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: secret,
    grant_type: 'client_credentials',
  });
  const r = await fetch('https://api.digikey.com/v1/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!r.ok) throw new Error('DigiKey token HTTP ' + r.status);
  const j = await r.json();
  digiToken = j.access_token;
  digiTokenExp = Date.now() + (j.expires_in || 600) * 1000;
  return digiToken;
}

async function digikeyLookup(pn, clientId, secret) {
  const token = await digikeyToken(clientId, secret);
  const r = await fetch('https://api.digikey.com/Search/v3/Products/Keyword', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: 'Bearer ' + token,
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
  if (!list.length) return { source: 'digikey', ok: false, error: 'not found' };
  const exact = list.find((p) => (p.ManufacturerProductNumber || '').toUpperCase() === pn.toUpperCase());
  const p = exact || list[0];
  const breaks = (p.StandardPricing || []).map((b) => ({
    qty: toNumber(b.BreakQuantity),
    price: toNumber(b.UnitPrice),
    currency: 'USD',
  })).filter((b) => b.qty !== null && b.price !== null);
  if (!breaks.length && toNumber(p.UnitPrice) !== null) {
    breaks.push({ qty: 1, price: toNumber(p.UnitPrice), currency: 'USD' });
  }
  return {
    source: 'digikey',
    ok: true,
    matched: p.DigiKeyPartNumber || null,
    mfrPart: p.ManufacturerProductNumber || null,
    stock: toNumber(p.QuantityAvailable),
    leadTime: p.ManufacturerLeadWeeks || null,
    currency: 'USD',
    breaks,
    url: p.ProductUrl || null,
  };
}

function mockLookup(pn, qty, source) {
  const seed = pn.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  const base = 0.5 + (seed % 90) / 10;
  const unit = +(base * (source === 'mouser' ? 1 : 1.08)).toFixed(4);
  const stock = source === 'mouser' ? (seed * 37) % 5000 : (seed * 53) % 3000;
  return {
    source, ok: true, matched: pn + (source === 'mouser' ? '-M' : '-D'), mfrPart: pn,
    stock, leadTime: source === 'mouser' ? '8 Weeks' : '12',
    currency: 'USD',
    breaks: [
      { qty: 1, price: unit, currency: 'USD' },
      { qty: 10, price: +(unit * 0.92).toFixed(4), currency: 'USD' },
      { qty: 100, price: +(unit * 0.8).toFixed(4), currency: 'USD' },
    ],
    url: null, mock: true,
  };
}

function priceForQty(breaks, qty) {
  if (!breaks || !breaks.length) return null;
  const sorted = [...breaks].sort((a, b) => a.qty - b.qty);
  let chosen = sorted[0];
  for (const b of sorted) if (b.qty <= qty) chosen = b;
  return chosen.price;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  let payload = req.body;
  if (typeof payload === 'string') { try { payload = JSON.parse(payload); } catch (e) { return res.status(400).json({ error: 'bad json' }); } }
  if (!payload || !Array.isArray(payload.rows)) return res.status(400).json({ error: 'rows[] required' });

  const keys = payload.keys || {};
  const demo = payload.demo === true || keys.mouser === 'demo' || keys.digikeyClientId === 'demo';
  const hasMouser = demo || !!keys.mouser;
  const hasDigiKey = demo || (!!keys.digikeyClientId && !!keys.digikeySecret);
  if (!hasMouser && !hasDigiKey) return res.status(400).json({ error: 'no keys: fill Mouser or DigiKey credentials (or demo mode)' });

  const rows = payload.rows.slice(0, 40).map((r) => ({
    pn: String(r.pn == null ? '' : r.pn).trim(),
    qty: Math.max(1, parseInt(r.qty, 10) || 1),
  })).filter((r) => r.pn);

  const results = await pool(rows, CONCURRENCY, async (row) => {
    const [m, d] = await Promise.all([
      hasMouser
        ? (demo ? Promise.resolve(mockLookup(row.pn, row.qty, 'mouser'))
                : mouserLookup(row.pn, keys.mouser).catch((e) => ({ source: 'mouser', ok: false, error: String(e.message || e) })))
        : Promise.resolve({ source: 'mouser', ok: false, error: 'no key' }),
      hasDigiKey
        ? (demo ? Promise.resolve(mockLookup(row.pn, row.qty, 'digikey'))
                : digikeyLookup(row.pn, keys.digikeyClientId, keys.digikeySecret).catch((e) => ({ source: 'digikey', ok: false, error: String(e.message || e) })))
        : Promise.resolve({ source: 'digikey', ok: false, error: 'no key' }),
    ]);
    const mu = m.ok ? priceForQty(m.breaks, row.qty) : null;
    const du = d.ok ? priceForQty(d.breaks, row.qty) : null;
    return {
      pn: row.pn, qty: row.qty,
      mouser: { ...m, unitPrice: mu, extPrice: mu == null ? null : +(mu * row.qty).toFixed(2) },
      digikey: { ...d, unitPrice: du, extPrice: du == null ? null : +(du * row.qty).toFixed(2) },
    };
  });

  const totals = { mouser: 0, digikey: 0, lines: rows.length, demo };
  for (const r of results) {
    if (!r || !r.mouser) continue;
    if (r.mouser.extPrice != null) totals.mouser += r.mouser.extPrice;
    if (r.digikey && r.digikey.extPrice != null) totals.digikey += r.digikey.extPrice;
  }
  totals.mouser = +totals.mouser.toFixed(2);
  totals.digikey = +totals.digikey.toFixed(2);

  return res.status(200).json({ results, totals });
}
