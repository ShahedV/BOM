
import handler from '/home/oem/workspaces/vafaee/bomquote/api/quote.js';
function mkRes(){ const h={}; return { statusCode:null, body:null, headers:h,
  setHeader(k,v){h[k]=v}, status(c){this.statusCode=c; return this},
  json(o){this.body=o; return this}, end(){return this} }; }
const req = { method:'POST', body:{ rows:[{pn:'LM76005-Q1', qty:100},{pn:'STM32F407VGT6', qty:25}], keys:{}, demo:true } };
const res = mkRes();
await handler(req,res);
console.log('status',res.statusCode);
console.log(JSON.stringify(res.body.totals));
const r=res.body.results[0];
console.log(r.pn, r.qty, 'mouser', r.mouser.stock, r.mouser.unitPrice, r.mouser.extPrice, '| digikey', r.digikey.stock, r.digikey.unitPrice, r.digikey.extPrice);
