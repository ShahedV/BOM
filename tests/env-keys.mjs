import cfg from '../api/config.js';
import quote from '../api/quote.js';

const mk = () => ({ statusCode: null, body: null, setHeader() {}, status(c) { this.statusCode = c; return this; }, json(o) { this.body = o; return this; }, end() { return this; } });

let r = mk();
await cfg({ method: 'GET' }, r);
console.log('config', r.statusCode, JSON.stringify(r.body.providers), 'any=', r.body.anyConfigured);

r = mk();
await quote({ method: 'POST', body: { rows: [{ pn: 'LM358', qty: 10 }], keys: {} } }, r);
console.log('quote status', r.statusCode);
const p = r.body.results[0].providers;
console.log('mouser', p.mouser.ok, p.mouser.error || '', '| farnell', p.farnell.ok, p.farnell.error || '', '| digikey', p.digikey.error || '');
