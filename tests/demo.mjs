import handler from '../api/quote.js';

function mkRes() {
  return {
    statusCode: null, body: null, headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(o) { this.body = o; return this; },
    end() { return this; },
  };
}

const req = { method: 'POST', body: { rows: [{ pn: 'LM76005-Q1', qty: 100 }, { pn: 'STM32F407VGT6', qty: 25 }], keys: {}, demo: true } };
const res = mkRes();
await handler(req, res);
console.log('status', res.statusCode);
console.log('totals', JSON.stringify(res.body.totals));
console.log('warnings', JSON.stringify(res.body.warnings));
const r = res.body.results[0];
console.log('line', r.pn, r.qty, 'best', r.best);
for (const k of ['mouser', 'digikey', 'tme', 'farnell']) {
  const p = r.providers[k];
  console.log(' ', k, p.ok, 'qty=' + p.stock.qty, 'status=' + p.stock.status, 'life=' + p.lifecycle, 'unit=' + p.unitPrice, 'ext=' + p.extPrice);
}
const res2 = mkRes();
await handler({ method: 'POST', body: { rows: [{ pn: 'X', qty: 1 }], keys: {} } }, res2);
console.log('no-keys', res2.statusCode, JSON.stringify(res2.body));
