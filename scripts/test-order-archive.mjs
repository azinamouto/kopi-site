import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import orders from '../api/orders.js';
import session from '../api/staff-session.js';
import track from '../api/track-order.js';

const password = randomBytes(24).toString('base64url');
const receipt = randomBytes(24).toString('base64url');
Object.assign(process.env, { SUPABASE_URL: 'https://fixture.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_fixture',
  ADMIN_USER: 'owner', ADMIN_PASSWORD: randomBytes(24).toString('base64url'), VERCEL: '1' });
delete process.env.ORDER_ARCHIVE_PASSWORD;
const statuses = ['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED'];
const rows = statuses.map((status, index) => ({ id: index + 1, status, archived: false }));
const daily = { orders: 6, sales: 425 };
const actors = [];
let throttle = 0;
globalThis.fetch = async (input, options) => {
  const url = new URL(input);
  assert.equal(url.origin, process.env.SUPABASE_URL);
  assert.ok(!(url.href + JSON.stringify(options)).includes(password), 'Archive passwords stay on the app server');
  const body = options.body && JSON.parse(options.body);
  const params = url.searchParams;
  switch (url.pathname) {
    case '/auth/v1/user': {
      const role = options.headers.Authorization.split(' ')[1];
      return Response.json({ id: `${role}-user`, app_metadata: { role }, user_metadata: { role: 'admin' } });
    }
    case '/rest/v1/rpc/consume_order_request':
      assert.ok([5, 90].includes(body.p_limit));
      return Response.json(throttle);
    case '/rest/v1/rpc/order_day_totals': return Response.json(daily);
    case '/rest/v1/rpc/archive_finished_orders': {
      assert.deepEqual(Object.keys(body), ['p_actor']);
      actors.push(body.p_actor);
      const finished = rows.filter(row => !row.archived && ['COMPLETED', 'CANCELLED'].includes(row.status));
      finished.forEach(row => { row.archived = true; });
      return Response.json(finished.length);
    }
    case '/rest/v1/orders': {
      if (params.has('tracking_code_hash')) {
        assert.equal(params.get('tracking_code_hash'), `eq.${createHash('sha256').update(receipt).digest('hex')}`);
        assert.equal(params.get('select'), 'status,fulfillment,created_at');
        assert.equal(params.has('archived_at'), false);
        return Response.json([{ status: rows[4].status, fulfillment: 'pickup', created_at: '2026-01-01T12:00:00Z' }]);
      }
      const filter = params.get('archived_at');
      if (options.method === 'PATCH') {
        assert.equal(filter, 'not.is.null');
        assert.deepEqual(body, { archived_at: null, archived_by: null });
        const order = rows.find(row => row.archived && `eq.${row.id}` === params.get('id'));
        if (order) order.archived = false;
        return Response.json(order ? [{ id: order.id }] : []);
      }
      assert.equal(params.get('limit'), '250');
      assert.ok([null, 'is.null', 'not.is.null'].includes(filter));
      return Response.json(rows.filter(row => !filter || row.archived === (filter === 'not.is.null')).map(({ id, status }) => ({ id, status })));
    }
    default: throw Error('Unexpected upstream call');
  }
};

async function send(handler, method, body, headers = {}, query = {}) {
  const result = { headers: {} };
  await handler({ method, body, query, headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...headers } }, {
    setHeader(name, value) { result.headers[name] = value; },
    status(value) { result.status = value; return this; }, json(value) { result.json = value; },
  });
  assert.match(result.headers['Cache-Control'], /no-store/);
  assert.ok(!JSON.stringify(result).includes(password));
  return result;
}
const admin = { authorization: 'Bearer admin' };
const staff = { authorization: 'Bearer staff' };
const archive = { action: 'archive_finished', password };
const restore = { action: 'restore_archived', id: 5, password };
const change = (body, headers = admin) => send(orders, 'PATCH', body, headers);
const list = async view => (await send(orders, 'GET', undefined, staff, { view })).json;
assert.equal((await change(archive)).json.code, 'ARCHIVE_CONFIG_MISSING');
process.env.ORDER_ARCHIVE_PASSWORD = password;
for (const action of [archive, restore]) {
  for (const headers of [{}, { authorization: 'Bearer customer' }, staff, { ...admin, 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await change(action, headers)).status, 403);
  }
  for (const incorrect of [undefined, '', 'incorrect', 42]) assert.equal((await change({ ...action, password: incorrect })).status, 403);
}
throttle = 17;
const limited = await change(archive);
assert.equal(limited.status, 429);
assert.equal(limited.headers['Retry-After'], '17');
throttle = 0;
assert.equal((await change({ ...restore, id: null })).status, 422);
assert.equal((await change({ ...archive, id: 1 })).status, 422);
assert.equal(actors.length, 0);
assert.equal((await list('queue')).data.length, 6);
assert.equal((await change({ ...archive, actor: 'untrusted' })).json.data.count, 2);
assert.deepEqual(actors, ['admin-user']);
assert.deepEqual((await list('queue')).data.map(row => row.status), statuses.slice(0, 4));
assert.deepEqual((await list('archived')).data.map(row => row.status), statuses.slice(4));
assert.equal((await list('recent')).data.length, 6);
assert.deepEqual((await list('queue')).today, daily);
assert.equal((await send(track, 'POST', { code: receipt })).json.data.status, 'COMPLETED');
assert.equal((await change({ action: 'archive_finished' })).status, 403);
assert.equal((await change(archive)).json.data.count, 0);
assert.equal((await change(restore)).json.data.count, 1);
assert.equal((await change(restore)).status, 409);
assert.equal((await list('queue')).data.at(-1).status, 'COMPLETED');
const owner = await send(session, 'POST', { username: 'owner', password: process.env.ADMIN_PASSWORD });
const cookie = owner.headers['Set-Cookie'].split(';')[0];
assert.equal((await change(archive, { cookie })).json.data.count, 1);
assert.equal(actors.at(-1), 'owner');
assert.deepEqual(rows.map(row => row.status), statuses);
console.log('Passed: admin and owner verification, per-action passwords, rate limiting, archive/restore, active queue, totals and receipt tracking.');
