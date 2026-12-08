import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import orders from '../api/orders.js';
import track from '../api/track-order.js';

process.env.SUPABASE_URL = 'https://supabase.fixture.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_fixture';
process.env.VERCEL = '1';
const rows = [];
const requests = [];
let throttle = 0;
const time = new Date().toISOString();
globalThis.fetch = async (input, options) => {
  const url = new URL(input);
  const payload = options.body && JSON.parse(options.body);
  const request = { url, options, payload };
  requests.push(request);
  assert.equal(url.origin, process.env.SUPABASE_URL);
  assert.equal(options.headers.apikey, process.env.SUPABASE_SERVICE_ROLE_KEY);
  switch (url.pathname) {
    case '/auth/v1/user':
      if (options.headers.Authorization === 'Bearer staff-session') return Response.json({ id: 'staff-id', app_metadata: { role: 'staff' } });
      if (options.headers.Authorization === 'Bearer customer-session') return Response.json({ id: 'customer-id', user_metadata: { role: 'admin' } });
      return Response.json({}, { status: 401 });
    case '/rest/v1/rpc/consume_order_request':
      assert.match(payload.p_bucket, /^[a-f0-9]{64}$/);
      return Response.json(throttle);
    case '/rest/v1/products':
      return Response.json([{ id: 'iced-latte', name: 'Iced Latte', category: 'Coffee', price: 120, is_available: true }]);
    case '/rest/v1/rpc/save_checkout_order': {
      const items = payload.p_items.map(item => ({ ...item, subtotal: Number(item.price) * item.quantity }));
      const total = items.reduce((sum, item) => sum + item.subtotal, 0);
      rows.push({ ...payload.p_order, items, id: rows.length + 1, status: 'PENDING', created_at: time, total_amount: total });
      return Response.json({ fulfillment: payload.p_order.fulfillment, payment_method: 'Cash', items, total_amount: total });
    }
    case '/rest/v1/orders': {
      if (options.method === 'PATCH') {
        assert.equal(url.searchParams.get('id'), 'eq.1');
        if (payload.status === 'COMPLETED' && rows[0].status !== 'READY') return Response.json([]);
        rows[0].status = payload.status;
        return Response.json([rows[0]]);
      }
      if (url.searchParams.has('tracking_code_hash')) {
        assert.equal(url.searchParams.get('select'), 'status,fulfillment,created_at');
        assert.equal(url.searchParams.get('limit'), '1');
        return Response.json(rows.filter(order => url.searchParams.get('tracking_code_hash') === 'eq.' + order.tracking_code_hash));
      }
      assert.doesNotMatch(url.searchParams.get('select'), /tracking_code_hash/);
      return Response.json(rows.map(({ tracking_code_hash, ...order }) => order));
    }
    default: throw new Error('Unexpected upstream request');
  }
};

async function send(handler, method, body, authorization) {
  const response = { headers: {} };
  const res = {
    setHeader(name, value) { response.headers[name] = value; },
    status(status) { response.status = status; return this; },
    json(payload) { response.json = payload; },
  };
  await handler({ method, body, headers: {
    'content-type': 'application/json', authorization, 'x-vercel-forwarded-for': '192.0.2.2',
  } }, res);
  assert.match(response.headers['Cache-Control'], /no-store/);
  return response;
}

const address = { full_name: 'Test Person', mobile: '+63 (917) 000-0000', street: 'Test Street', barangay: 'Test Barangay', city: 'Test City' };
const cart = { fulfillment: 'delivery', delivery_address: address, customer_name: 'Pickup Name',
  user_id: 'unverified-id', payment_method: 'Cash',
  items: [{ product_id: 'iced-latte', quantity: 2, size: 'Large', milk: 'Oat Milk', addons: ['Extra Espresso Shot'], price: 1 }] };

assert.equal((await send(orders, 'POST', { ...cart, delivery_address: { ...address, mobile: '123' } })).status, 422);
assert.equal((await send(orders, 'POST', { ...cart, delivery_address: { ...address, barangay: ' ' } })).status, 422);
const delivery = await send(orders, 'POST', cart);
assert.equal(delivery.status, 201);
const code = delivery.json.data.code;
assert.match(code, /^[\w-]{32}$/);
assert.equal(delivery.json.data.total_amount, 390);
assert.equal(rows[0].customer_name, address.full_name);
assert.equal(rows[0].delivery_address.mobile, '+639170000000');
assert.equal(rows[0].user_id, undefined);
assert.equal(rows[0].tracking_code_hash, createHash('sha256').update(code).digest('hex'));
assert.doesNotMatch(JSON.stringify(delivery.json), /Test Street|\+639170000000|tracking_code_hash/);

const pickup = await send(orders, 'POST', { ...cart, fulfillment: 'pickup' }, 'Bearer customer-session');
assert.equal(pickup.status, 201);
assert.notEqual(pickup.json.data.code, code);
assert.equal(rows[1].delivery_address, null);
assert.equal(rows[1].user_id, 'customer-id');

assert.equal((await send(orders, 'GET')).status, 403);
assert.equal((await send(orders, 'GET', undefined, 'Bearer customer-session')).status, 403);
assert.equal((await send(orders, 'PATCH', { id: 1, status: 'PREPARING' }, 'Bearer customer-session')).status, 403);
assert.equal((await send(orders, 'PATCH', { id: 1, status: 'COMPLETED' }, 'Bearer staff-session')).status, 409);
assert.equal((await send(orders, 'PATCH', { id: 1, status: 'PREPARING' }, 'Bearer staff-session')).status, 200);
assert.equal((await send(orders, 'PATCH', { id: 1, status: 'READY' }, 'Bearer staff-session')).status, 200);
const staff = await send(orders, 'GET', undefined, 'Bearer staff-session');
assert.equal(staff.json.data[0].delivery_address.street, address.street);
assert.equal(staff.json.data[0].tracking_code_hash, undefined);

assert.equal((await send(track, 'GET')).status, 405);
assert.equal((await send(track, 'POST', { code: '1' })).status, 404);
const wrongCode = (code[0] === 'X' ? 'Y' : 'X') + code.slice(1);
assert.equal((await send(track, 'POST', { code: wrongCode })).status, 404);
assert.deepEqual((await send(track, 'POST', { code })).json.data, { status: 'READY', fulfillment: 'delivery', created_at: time });
assert.deepEqual((await send(track, 'POST', { code: pickup.json.data.code })).json.data, { status: 'PENDING', fulfillment: 'pickup', created_at: time });
throttle = 20;
const callsBeforeLimit = requests.length;
const blocked = await send(track, 'POST', { code });
assert.equal(blocked.status, 429);
assert.equal(blocked.headers['Retry-After'], '20');
assert.equal(requests.length, callsBeforeLimit + 1, 'Throttled requests do not query orders');
console.log('Passed: server codes, delivery-only addresses, pricing, staff-only reads/writes, single-order tracking, and rate limiting.');
