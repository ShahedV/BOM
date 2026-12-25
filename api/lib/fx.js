// FX rates around USD, cached. Source: frankfurter.app (ECB), no key required.

let cache = null;
let cacheTime = 0;

export async function getRates() {
  if (cache && Date.now() - cacheTime < 6 * 3600 * 1000) return cache;
  try {
    const r = await fetch('https://api.frankfurter.app/latest?from=USD&to=EUR,GBP,PLN', { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('FX HTTP ' + r.status);
    const j = await r.json();
    cache = { USD: 1, ...(j.rates || {}) };
  } catch (e) {
    cache = cache || { USD: 1, EUR: 0.94, GBP: 0.79, PLN: 4.1 };
  }
  cacheTime = Date.now();
  return cache;
}

// "USD" base: rates[cur] = units of cur per 1 USD
export function toUSD(amount, currency, rates) {
  if (amount == null) return null;
  const cur = String(currency || 'USD').toUpperCase();
  if (cur === 'USD') return +Number(amount).toFixed(4);
  const r = rates[cur];
  if (!r) return +Number(amount).toFixed(4);
  return +(Number(amount) / r).toFixed(4);
}
