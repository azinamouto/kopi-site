import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import orders from '../api/orders.js';
import staffProducts from '../api/staff-products.js';
import staffSession from '../api/staff-session.js';

const browserClient = (await readFile(new URL('../assets/kopi-client.js', import.meta.url), 'utf8'))
  .replace(/\/\/ Global Singleton[\s\S]*$/, '');
for (const pathname of ['/kkeopisecretportal', '/kkeopisecretportal.html', '/products.html']) {
  const context = vm.createContext({ window: { location: { origin: 'http://localhost:3002', pathname } } });
  vm.runInContext(browserClient, context);
  assert.equal(vm.runInContext('KkeopiClient.prototype.resolveBaseUrl.call({})', context),
    'http://localhost:3002', `API base must stay at the origin for ${pathname}`);
}

const username = 'fixture.owner';
const password = randomBytes(24).toString('base64url');
Object.assign(process.env, {
  ADMIN_USER: username,
  SUPABASE_URL: 'https://fixture.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_fixture',
  VERCEL: '1',
});
delete process.env.ADMIN_PASSWORD;

let limiterUnavailable = false;
const attempts = new Map();
const calls = [];
globalThis.fetch = async (input, options) => {
  const url = new URL(input);
  assert.equal(url.origin, process.env.SUPABASE_URL);
  calls.push(url.pathname);
  assert.equal(options.headers.apikey, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const body = options.body && JSON.parse(options.body);
  if (url.pathname === '/rest/v1/rpc/consume_order_request') {
    assert.match(body.p_bucket, /^[a-f0-9]{64}$/);
    assert.equal(body.p_limit, 5);
    if (limiterUnavailable) return Response.json({}, { status: 404 });
    const count = (attempts.get(body.p_bucket) || 0) + 1;
    attempts.set(body.p_bucket, count);
    return Response.json(count > body.p_limit ? 27 : 0);
  }
  if (url.pathname === '/rest/v1/orders') {
    if (options.method === 'GET') return Response.json([{ id: 1, status: 'PENDING' }]);
    assert.equal(options.method, 'PATCH');
    assert.equal(url.searchParams.get('id'), 'eq.1');
    return Response.json([{ id: 1, status: body.status }]);
  }
  if (url.pathname === '/rest/v1/products') {
    if (options.method === 'POST') return Response.json([body]);
    assert.equal(url.searchParams.get('id'), 'eq.fixture-latte');
    return Response.json([{ id: 'fixture-latte', ...body }]);
  }
  throw new Error('Owner sign-in must not call the Supabase Auth API.');
};

async function send(handler, method, body, headers) {
  const response = { headers: {} };
  await handler({ method, body, headers: {
    'content-type': 'application/json', 'sec-fetch-site': 'same-origin',
    'x-vercel-forwarded-for': '192.0.2.2', ...headers,
  } }, {
    setHeader(name, value) { response.headers[name] = value; },
    status(status) { response.status = status; return this; },
    json(payload) { response.json = payload; },
  });
  assert.match(response.headers['Cache-Control'], /no-store/);
  return response;
}

const credentials = { username, password };
const missingConfig = await send(staffSession, 'POST', credentials);
assert.equal(missingConfig.status, 503);
assert.match(missingConfig.json.error, /not configured/);
assert.equal(missingConfig.json.code, 'STAFF_CONFIG_MISSING');
assert.equal(calls.length, 0);
process.env.ADMIN_PASSWORD = password;
limiterUnavailable = true;
const missingLimiter = await send(staffSession, 'POST', credentials);
assert.equal(missingLimiter.status, 503);
assert.match(missingLimiter.json.error, /private-orders migration/);
assert.equal(missingLimiter.json.code, 'SUPABASE_SCHEMA_MISSING');
assert.equal(missingLimiter.headers['Set-Cookie'], undefined);
limiterUnavailable = false;

const incorrect = await send(staffSession, 'POST', { ...credentials, username: 'other.owner' });
assert.equal(incorrect.status, 401);
assert.equal(incorrect.headers['Set-Cookie'], undefined);
for (let attempt = 0; attempt < 4; attempt++) {
  assert.equal((await send(staffSession, 'POST', { ...credentials, password: 'incorrect' })).status, 401);
}
const blocked = await send(staffSession, 'POST', credentials);
assert.equal(blocked.status, 429);
assert.equal(blocked.headers['Retry-After'], '27');
assert.equal(blocked.headers['Set-Cookie'], undefined);
attempts.clear();

const login = await send(staffSession, 'POST', credentials);
assert.equal(login.status, 200);
assert.deepEqual(login.json.data, { name: username });
assert.match(login.headers['Set-Cookie'], /; Path=\/api; Max-Age=14400; HttpOnly; SameSite=Strict; Secure$/);
const cookie = login.headers['Set-Cookie'].split(';', 1)[0];
const staffHeaders = { cookie };
assert.deepEqual((await send(staffSession, 'GET', undefined, staffHeaders)).json.data, { name: username });
const [expiry, nonce, signature] = cookie.split('.');
const invalidSignature = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
assert.equal((await send(staffSession, 'GET', undefined, { cookie: `${expiry}.${nonce}.${invalidSignature}` })).json.data, null);

const orderUpdate = { id: 1, status: 'PREPARING' };
const productUpdate = { id: 'fixture-latte', price: 135 };
const newProduct = { name: 'Fixture Latte', category: 'Coffee', price: 130 };
const callsBeforeDenials = calls.length;
assert.equal((await send(orders, 'GET')).status, 403);
assert.equal((await send(orders, 'PATCH', orderUpdate)).status, 403);
assert.equal((await send(orders, 'PATCH', orderUpdate, { ...staffHeaders, 'sec-fetch-site': 'cross-site' })).status, 403);
for (const [method, body] of [['POST', newProduct], ['PATCH', productUpdate], ['DELETE', productUpdate]]) {
  assert.equal((await send(staffProducts, method, body)).status, 403);
}
assert.equal(calls.length, callsBeforeDenials);
assert.equal((await send(orders, 'GET', undefined, staffHeaders)).status, 200);
assert.equal((await send(orders, 'PATCH', orderUpdate, staffHeaders)).json.data.status, 'PREPARING');
assert.equal((await send(staffProducts, 'POST', newProduct, staffHeaders)).status, 201);
assert.equal((await send(staffProducts, 'PATCH', productUpdate, staffHeaders)).json.data.price, 135);
assert.equal((await send(staffProducts, 'DELETE', productUpdate, staffHeaders)).status, 200);

const systemNow = Date.now;
Date.now = () => systemNow() + 4 * 60 * 60 * 1000;
try {
  assert.equal((await send(orders, 'GET', undefined, staffHeaders)).status, 403);
} finally {
  Date.now = systemNow;
}
const logout = await send(staffSession, 'DELETE', {}, staffHeaders);
assert.equal(logout.status, 200);
assert.match(logout.headers['Set-Cookie'], /^kkeopi_staff_session=; Path=\/api; Max-Age=0; HttpOnly; SameSite=Strict; Secure$/);
process.env.ADMIN_PASSWORD = randomBytes(24).toString('base64url');
assert.equal((await send(staffSession, 'GET', undefined, staffHeaders)).json.data, null);
console.log('Passed: server-side owner sign-in, rate limiting, session expiry, sign-out, and staff-only writes without Supabase Auth.');
