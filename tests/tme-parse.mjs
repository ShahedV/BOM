import * as tme from '../api/providers/tme.js';

// stub fetch with responses captured from the real API (see /api/debug output)
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.includes('/auth/token')) {
    return new Response(JSON.stringify({ access_token: 'x', expires_in: 300 }), { status: 200 });
  }
  if (u.includes('/products/data')) {
    return new Response(JSON.stringify({
      status: 'OK',
      data: { elements: [{
        stock_quantity: 0, symbol: 'STM32H735VGH6',
        prices: { elements: [{ amount: 212, price: 7.92 }, { amount: 250, price: 7.83 }], currency: 'USD' },
        deliveries: { elements: [
          { status: 'DS_AVAILABLE_IN_STOCK', amount: 0, data: null },
          { status: 'DS_DELIVERY_NEEDS_CONFIRMATION', amount: 1, data: { waiting_period: 'P17W', supply_date: '2027-04-21' } },
        ] },
      }] },
    }), { status: 200 });
  }
  if (u.includes('/products?')) {
    return new Response(JSON.stringify({
      status: 'OK',
      data: { elements: [{ product_status: ['BLOCKED_FOR_ZBL_BACKORDERS'], symbol: 'STM32H735VGH6', minimal_amount: 212, manufacturer_symbols: ['STM32H735VGH6'] }] },
    }), { status: 200 });
  }
  return new Response('{}', { status: 404 });
};

const r = await tme.lookup('STM32H735VGH6', { tmeClientId: 'a', tmeClientSecret: 'b' });
console.log(JSON.stringify({ ok: r.ok, qty: r.stock.qty, status: r.stock.status, leadDays: r.stock.leadDays, leadText: r.stock.leadText, moq: r.stock.moq, breaks: r.breaks.length, life: r.lifecycle }, null, 1));
