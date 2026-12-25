// Vercel serverless function: POST /api/quote
// Body: { rows:[{pn,qty}], keys:{mouser, digikeyClientId, digikeySecret, tmeClientId, tmeClientSecret, farnell}, demo?:bool }
// Returns: { results:[{pn,qty,providers:{mouser:{...},digikey:{...},tme:{...},farnell:{...}},best}], totals:{...}, fx, demo }

import * as mouser from './providers/mouser.js';
import * as digikey from './providers/digikey.js';
import * as tme from './providers/tme.js';
import * as farnell from './providers/farnell.js';
import { pickPrice } from './lib/normalize.js';
import { getRates, toUSD } from './lib/fx.js';
import { resolveKeys } from './lib/keys.js';

const PROVIDERS = [mouser, digikey, tme, farnell];
const CONCURRENCY = 4;

async function pool(items, limit, worker) {
  const out = new Array(items.length);
  let i = 0;
  async function run() {
    while (i < items.length) {
      const idx = i++;
      try { out[idx] = await worker(items[idx], idx); }
      catch (e) { out[idx] = { error: String((e && e.message) || e) }; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return out;
}

function mockLookup(pid, pn, qty) {
  const seed = pn.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  const factor = { mouser: 1, digikey: 1.08, tme: 0.97, farnell: 1.04 }[pid] || 1;
  const unit = +((0.5 + (seed % 90) / 10) * factor).toFixed(4);
  const stockQty = (seed * (pid.length + 11)) % 4000;
  const onOrder = stockQty === 0 ? 500 : 0;
  return {
    source: pid,
    ok: true,
    matched: pn + '-' + pid.slice(0, 2).toUpperCase(),
    mfrPart: pn,
    stock: {
      qty: stockQty,
      status: stockQty > 0 ? 'in_stock' : (onOrder ? 'on_order' : 'out_of_stock'),
      text: stockQty > 0 ? 'In Stock' : 'On Order',
      leadDays: stockQty > 0 ? 2 : 42,
      leadText: stockQty > 0 ? '0-2 days' : '6 weeks',
      onOrder,
    },
    lifecycle: seed % 17 === 0 ? 'nrnd' : (seed % 29 === 0 ? 'eol' : 'active'),
    breaks: [
      { qty: 1, price: unit, currency: 'USD' },
      { qty: 10, price: +(unit * 0.92).toFixed(4), currency: 'USD' },
      { qty: 100, price: +(unit * 0.8).toFixed(4), currency: 'USD' },
    ],
    url: null,
    mock: true,
  };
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

  const payloadKeys = payload.keys || {};
  const demo = payload.demo === true || payloadKeys.mouser === 'demo';
  const keys = resolveKeys(payloadKeys);
  const enabled = {};
  for (const p of PROVIDERS) {
    enabled[p.id] = demo || p.fields.every((f) => !!keys[f]);
  }
  if (!Object.values(enabled).some(Boolean)) {
    return res.status(400).json({ error: 'no provider configured: fill at least one key set (mouser / digikey / tme / farnell) or use demo mode' });
  }

  const rows = payload.rows.slice(0, 40).map((r) => ({
    pn: String(r.pn == null ? '' : r.pn).trim(),
    qty: Math.max(1, parseInt(r.qty, 10) || 1),
    perBoard: r.perBoard == null ? null : Math.max(0, parseInt(r.perBoard, 10) || 0),
  })).filter((r) => r.pn);

  const rates = demo ? { USD: 1, EUR: 0.94, GBP: 0.79, PLN: 4.1 } : await getRates();

  const results = await pool(rows, CONCURRENCY, async (row) => {
    const providers = {};
    await Promise.all(PROVIDERS.map(async (p) => {
      if (!enabled[p.id]) { providers[p.id] = { source: p.id, ok: false, error: 'no key' }; return; }
      try {
        const raw = demo ? mockLookup(p.id, row.pn, row.qty) : await p.lookup(row.pn, keys);
        if (raw && raw.ok) {
          const breaks = (raw.breaks || []).map((b) => ({
            qty: b.qty,
            price: toUSD(b.price, b.currency || 'USD', rates),
          })).filter((b) => b.price != null);
          raw.breaks = breaks;
          raw.unitPrice = pickPrice(breaks, row.qty);
          raw.extPrice = raw.unitPrice == null ? null : +(raw.unitPrice * row.qty).toFixed(2);
        }
        providers[p.id] = raw;
      } catch (e) {
        providers[p.id] = { source: p.id, ok: false, error: String((e && e.message) || e) };
      }
    }));

    let best = null, bestExt = Infinity;
    for (const p of PROVIDERS) {
      const pr = providers[p.id];
      if (pr && pr.ok && pr.extPrice != null && pr.extPrice < bestExt) { bestExt = pr.extPrice; best = p.id; }
    }
    return { pn: row.pn, qty: row.qty, perBoard: row.perBoard, providers, best };
  });

  const totals = { lines: rows.length, demo };
  for (const p of PROVIDERS) totals[p.id] = 0;
  for (const r of results) {
    if (!r || !r.providers) continue;
    for (const p of PROVIDERS) {
      const pr = r.providers[p.id];
      if (pr && pr.extPrice != null) totals[p.id] += pr.extPrice;
    }
  }
  for (const p of PROVIDERS) totals[p.id] = +totals[p.id].toFixed(2);

  const warnings = results.filter((r) => r && r.providers && PROVIDERS.some((p) => {
    const pr = r.providers[p.id];
    return pr && pr.ok && (pr.lifecycle === 'nrnd' || pr.lifecycle === 'eol' || pr.lifecycle === 'ltb');
  })).map((r) => r.pn);

  return res.status(200).json({ results, totals, fx: demo ? null : rates, warnings, demo, providers: PROVIDERS.map((p) => ({ id: p.id, label: p.label, enabled: enabled[p.id] })) });
}
