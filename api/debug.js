// GET /api/debug?pn=<part>&provider=<mouser|tme|digikey>
// Returns raw upstream responses (trimmed) so we can see the real payload shape.
// Never returns our own credentials.

import { resolveKeys } from './lib/keys.js';

const cut = (s, n = 900) => String(s).replace(/\s+/g, ' ').slice(0, n);

async function mouser(pn, keys) {
  const url = 'https://api.mouser.com/api/v1/search/partnumber?apiKey=' + encodeURIComponent(keys.mouser || '');
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ SearchByPartRequest: { mouserPartNumber: pn, partSearchOptions: 'None' } }),
  });
  const t = await r.text();
  return { status: r.status, body: cut(t, 900) };
}

async function tme(pn, keys) {
  const basic = Buffer.from((keys.tmeClientId || '') + ':' + (keys.tmeClientSecret || '')).toString('base64');
  const out = {};
  const rt = await fetch('https://api.tme.eu/auth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + basic, Accept: 'application/json' },
    body: 'grant_type=client_credentials',
  });
  const tj = await rt.json().catch(() => ({}));
  out.token = { status: rt.status, hasToken: !!tj.access_token };
  if (!tj.access_token) { out.tokenBody = cut(JSON.stringify(tj), 400); return out; }
  const auth = { Authorization: 'Bearer ' + tj.access_token, Accept: 'application/json', 'Accept-Language': 'en', 'request-context': 'anonymous' };

  const p1 = new URLSearchParams();
  p1.append('mpns[]', pn); p1.append('country', process.env.TME_COUNTRY || 'PL');
  const r1 = await fetch('https://api.tme.eu/products?' + p1.toString(), { headers: auth });
  const t1 = await r1.text();
  out.products = { status: r1.status, body: cut(t1, 900) };

  let symbol = null;
  try { symbol = ((JSON.parse(t1).data || {}).elements || [])[0]?.symbol; } catch (e) {}
  if (symbol) {
    const p2 = new URLSearchParams();
    p2.append('symbols[]', symbol); p2.append('country', process.env.TME_COUNTRY || 'PL'); p2.append('currency', 'USD');
    ['prices', 'stock', 'delivery'].forEach((s) => p2.append('scope[]', s));
    p2.append('amounts[]', '1');
    const r2 = await fetch('https://api.tme.eu/products/data?' + p2.toString(), { headers: auth });
    const t2 = await r2.text();
    out.data = { status: r2.status, symbol, body: cut(t2, 1400) };
  }
  return out;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET only' });
  const pn = String(req.query.pn || 'STM32H735VGH6');
  const provider = String(req.query.provider || 'tme').toLowerCase();
  const keys = resolveKeys({});
  try {
    if (provider === 'mouser') return res.status(200).json(await mouser(pn, keys));
    if (provider === 'tme') return res.status(200).json(await tme(pn, keys));
    return res.status(400).json({ error: 'provider must be mouser or tme' });
  } catch (e) {
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}
