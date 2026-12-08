import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

const unavailable = 'The order service is unavailable. Please try again shortly.';
const notFound = 'Order not found. Check the code on your KKEOPI receipt.';
const staffCookie = 'kkeopi_staff_session';
const deviceCookie = 'kkeopi_receipt_device';
const tokenPattern = /^[A-Za-z0-9_-]{32}$/;
const progressFields = 'status,fulfillment,created_at';
const sessionSeconds = 4 * 60 * 60;
const staffFields = 'id,status,fulfillment,customer_name,customer_email,contact_phone,delivery_address,payment_method,notes,total_amount,created_at,updated_at,items:order_items(product_name,quantity,price,subtotal)';
const nextFrom = {
  PREPARING: 'in.(PENDING,CONFIRMED)',
  READY: 'eq.PREPARING',
  COMPLETED: 'eq.READY',
  CANCELLED: 'in.(PENDING,CONFIRMED,PREPARING,READY)',
};
const sizePrices = { Regular: 0, Large: 20, 'Extra Large': 35 };
const milkPrices = { 'Whole Milk': 0, 'Oat Milk': 25, 'Almond Milk': 25, 'Non-Fat Milk': 0 };
const addonPrices = { 'Extra Espresso Shot': 30, 'Artisan Caramel Drizzle': 15, 'Vanilla Cold Foam': 25 };

class OrderError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function serviceConfig() {
  const url = process.env.SUPABASE_URL?.trim().replace(/(?:\/rest\/v1)?\/+$/, '').replace(/\/rest\/v1$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new OrderError(503, unavailable, 'SERVER_CONFIG_MISSING');
  if (!URL.canParse(url) || new URL(url).protocol !== 'https:' ||
      !/^[a-z0-9-]+\.supabase\.co$/i.test(new URL(url).hostname) ||
      new URL(url).pathname !== '/') throw new OrderError(503, unavailable, 'SERVER_CONFIG_INVALID');
  return { url, key };
}

async function database(path, { method = 'GET', params, body, prefer } = {}) {
  const { url, key } = serviceConfig();
  const request = new URL(`${url}/rest/v1/${path}`);
  if (params) request.search = new URLSearchParams(params).toString();
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (!key.startsWith('sb_secret_')) headers.Authorization = `Bearer ${key}`;
  if (prefer) headers.Prefer = prefer;
  let response;
  try {
    response = await fetch(request, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error', signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new OrderError(503, unavailable, 'SUPABASE_NETWORK_ERROR');
  }
  if (path === 'rpc/save_passcode_order' && response.status === 409 && (await response.json()).code === '23505') {
    throw new OrderError(409, 'That passcode is already in use for one of your receipts. Choose a different one.', 'PASSCODE_TAKEN');
  }
  if (!response.ok) throw new OrderError(503, unavailable,
    response.status === 404 ? 'SUPABASE_SCHEMA_MISSING' : `SUPABASE_HTTP_${response.status}`);
  return response.json();
}

async function getUser(req) {
  const token = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_.-]+)$/i)?.[1];
  if (!token || token.length > 8192) return null;
  const { url, key } = serviceConfig();
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: key, Authorization: `Bearer ${token}` },
    redirect: 'error', signal: AbortSignal.timeout(5000),
  });
  if ([400, 401, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new OrderError(503, unavailable);
  const user = await response.json();
  return typeof user.id === 'string' ? user : null;
}

export async function getStaff(req) {
  const owner = readOwnerSession(req);
  if (owner) return owner;
  const user = await getUser(req);
  return user && ['staff', 'admin'].includes(user.app_metadata?.role) ? user : null;
}

function ownerConfig() {
  const username = process.env.ADMIN_USER?.trim();
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !/^[A-Za-z0-9._-]{1,100}$/.test(username) || !password ||
    password.trim().length < 16 || password.length > 256) return null;
  return { username, password };
}

function staffMac(purpose, ...values) {
  return createHmac('sha256', serviceConfig().key).update(JSON.stringify([purpose, ...values])).digest();
}

function signOwnerSession(owner, session) {
  return staffMac('kkeopi-staff-session-v1', owner.username, owner.password, session);
}

function readOwnerSession(req) {
  const token = req.headers.cookie?.split(';').map(part => part.trim())
    .find(part => part.startsWith(`${staffCookie}=`))?.slice(staffCookie.length + 1);
  const match = token?.match(/^([0-9]{1,12})\.([A-Za-z0-9_-]{24})\.([A-Za-z0-9_-]{43})$/);
  if (!match || Number(match[1]) <= Math.floor(Date.now() / 1000)) return null;
  const owner = ownerConfig();
  if (!owner || !timingSafeEqual(Buffer.from(match[3], 'base64url'), signOwnerSession(owner, `${match[1]}.${match[2]}`))) return null;
  return { name: owner.username, app_metadata: { role: 'admin' } };
}

function setApiCookie(req, res, name, value, maxAge) {
  const local = process.env.VERCEL !== '1' && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host || '');
  res.setHeader('Set-Cookie', `${name}=${value}; Path=/api; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${local ? '' : '; Secure'}`);
}

function receiptDevice(req) {
  const value = req.headers.cookie?.split(';').map(part => part.trim())
    .find(part => part.startsWith(`${deviceCookie}=`))?.slice(deviceCookie.length + 1);
  return value && tokenPattern.test(value) ? value : null;
}

function receiptPasscode(value) {
  const code = typeof value === 'string' ? value.trim().normalize('NFC') : '';
  return code.length <= 8 && /^[\p{L}\p{M}\p{N} _-]+$/u.test(code) ? code : '';
}

function recoveryContact(value) {
  if (typeof value !== 'string' || value.length > 254) return null;
  const contact = value.trim().toLowerCase();
  const mobile = contact.replace(/[\s()-]/g, '');
  if (/^(?:\+?63|0)9\d{9}$/.test(mobile)) return `+63${mobile.slice(-10)}`;
  return /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(contact) ? contact : null;
}

function receiptMac(purpose, ...values) {
  const secret = process.env.RECEIPT_LOOKUP_SECRET?.trim();
  if (secret && Buffer.byteLength(secret) < 32) throw new OrderError(503, unavailable, 'RECEIPT_SECRET_INVALID');
  return createHmac('sha256', secret || serviceConfig().key).update(JSON.stringify(['kkeopi-receipt-v1', purpose, ...values])).digest();
}

function passcodeHash(scope, identity, passcode) {
  return receiptMac(scope, identity, passcode.toLowerCase().normalize('NFC')).toString('hex');
}

function trackingToken(deviceHash) {
  return receiptMac('private-link', deviceHash).subarray(0, 24).toString('base64url');
}

function jsonBody(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
    throw new OrderError(415, 'Send a JSON request.');
  }
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new OrderError(400, 'Invalid request.');
  }
  return body;
}

function staffBody(req) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') throw new OrderError(403, 'Open the staff page directly.');
  return jsonBody(req);
}

async function applyRateLimit(req, res, action, limit) {
  const { key } = serviceConfig();
  const address = process.env.VERCEL === '1' ? req.headers['x-vercel-forwarded-for'] : req.socket?.remoteAddress;
  const ip = typeof address === 'string' && isIP(address) ? address : 'unknown';
  const bucket = createHmac('sha256', key).update(`${action}:${ip}`).digest('hex');
  const retryAfter = await database('rpc/consume_order_request', {
    method: 'POST', body: { p_bucket: bucket, p_limit: limit },
  });
  if (!Number.isInteger(retryAfter) || retryAfter < 0) throw new OrderError(503, unavailable);
  if (retryAfter > 0) {
    res.setHeader('Retry-After', String(retryAfter));
    throw new OrderError(429, 'Too many requests. Please try again shortly.');
  }
}

function text(value, label, max, required = false) {
  const cleaned = typeof value === 'string' ? value.trim() : '';
  if ((value != null && typeof value !== 'string') || cleaned.length > max || cleaned.includes('\0')) {
    throw new OrderError(422, `Enter a valid ${label} (up to ${max} characters).`);
  }
  if (required && !cleaned) throw new OrderError(422, `Enter your ${label}.`);
  return cleaned;
}

function deliveryAddress(input) {
  const mobile = text(input?.mobile, 'mobile number', 24, true).replace(/[\s()-]/g, '');
  if (!/^(?:\+?63|0)9\d{9}$/.test(mobile)) {
    throw new OrderError(422, 'Enter a Philippine mobile number, e.g. 09171234567 or +639171234567.');
  }
  return {
    full_name: text(input?.full_name, 'full name', 120, true),
    mobile: `+63${mobile.slice(-10)}`,
    street: text(input?.street, 'house/unit and street', 200, true),
    barangay: text(input?.barangay, 'barangay', 100, true),
    city: text(input?.city, 'city', 100, true),
    landmark: text(input?.landmark, 'landmark', 200),
    rider_notes: text(input?.rider_notes, 'rider notes', 300),
  };
}

function checkoutDetails(input) {
  if (!['pickup', 'delivery'].includes(input.fulfillment)) throw new OrderError(422, 'Choose Pickup or Delivery.');
  if (!['GCash / Maya', 'Cash', 'Card / Apple Pay'].includes(input.payment_method)) throw new OrderError(422, 'Choose a payment method.');
  const delivery = input.fulfillment === 'delivery' ? deliveryAddress(input.delivery_address) : null;
  const customerName = delivery ? delivery.full_name : text(input.customer_name, 'name', 120, true);
  const email = text(input.customer_email, 'email address', 254);
  if (email && !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)) throw new OrderError(422, 'Enter a valid email address.');
  const phone = delivery ? '' : text(input.contact_phone, 'mobile number', 12);
  if (!/^\d*$/.test(phone)) throw new OrderError(422, 'Enter digits only in the pickup mobile number.');
  const note = text(input.notes, 'barista note', 300);
  const pickupStyle = input.fulfillment === 'pickup' && ['To-Go Cup & Bag', 'Dine-In Bench'].includes(input.pickup_style)
    ? input.pickup_style : '';
  return {
    fulfillment: input.fulfillment, delivery_address: delivery, payment_method: input.payment_method,
    customer_name: customerName, customer_email: email || null, contact_phone: phone || null,
    notes: [pickupStyle, note].filter(Boolean).join(' • '),
  };
}

function menuChoice(value, choices, fallback) {
  const choice = value ?? fallback;
  if (typeof choice !== 'string' || !(Array.isArray(choices) ? choices.includes(choice) : Object.hasOwn(choices, choice))) {
    throw new OrderError(422, 'Choose valid menu customizations.');
  }
  return choice;
}

async function priceItems(items) {
  if (!Array.isArray(items) || !items.length || items.length > 40 || items.some(item =>
    typeof item?.product_id !== 'string' || !/^[a-z0-9_-]{1,100}$/i.test(item.product_id) ||
    !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99)) {
    throw new OrderError(422, 'Check your cart and item quantities before ordering.');
  }
  const ids = [...new Set(items.map(item => item.product_id))];
  const products = await database('products', { params: {
    select: 'id,name,price,category,is_available', id: `in.(${ids.join(',')})`,
  } });
  const catalog = new Map(products.map(product => [String(product.id), product]));
  return items.map(item => {
    const product = catalog.get(item.product_id);
    if (!product?.is_available) throw new OrderError(409, 'An item is no longer available. Review your cart and try again.');
    const basePrice = Math.round(Number(product.price) * 100);
    if (item.base_price != null && Math.round(Number(item.base_price) * 100) !== basePrice) {
      throw new OrderError(409, 'A menu price changed. Remove and re-add the item to see the new price.');
    }
    let extras = 0;
    let details;
    if (String(product.category).toLowerCase().includes('pastr')) {
      details = [menuChoice(item.serve, ['Warm Toasted', 'Room Temp', 'Extra Crispy Toast'], 'Warm Toasted')];
    } else {
      const size = menuChoice(item.size, sizePrices, 'Regular');
      const milk = menuChoice(item.milk, milkPrices, 'Whole Milk');
      const rawAddons = item.addons ?? [];
      if (!Array.isArray(rawAddons) || rawAddons.length > 3) throw new OrderError(422, 'Choose valid drink add-ons.');
      const addons = [...new Set(rawAddons.map(addon => menuChoice(addon, addonPrices)))];
      const sugar = menuChoice(item.sugar, ['0%', '25%', '50%', '75%', '100%'], '50%');
      const ice = menuChoice(item.ice, ['Regular Ice', 'Less Ice', 'No Ice', 'Hot Steamed'], 'Regular Ice');
      extras = sizePrices[size] + milkPrices[milk] + addons.reduce((sum, addon) => sum + addonPrices[addon], 0);
      details = [size, milk, `${sugar} sugar`, ice, ...addons];
    }
    const note = text(item.note, 'item note', 200);
    if (note) details.push(note);
    return { product_id: product.id, product_name: `${product.name} (${details.join(' • ')})`,
      quantity: item.quantity, price: ((basePrice + extras * 100) / 100).toFixed(2) };
  });
}

function codeHash(code) {
  return createHash('sha256').update(code).digest('hex');
}

function endpoint(methods, handle) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      if (!methods.includes(req.method)) {
        res.setHeader('Allow', methods.join(', '));
        throw new OrderError(405, 'Method not allowed.');
      }
      await handle(req, res);
    } catch (error) {
      const known = error instanceof OrderError;
      const status = known ? error.status : 503;
      const code = known && error.code || (status === 503 ? 'SERVICE_UNAVAILABLE' : undefined);
      if (status === 503) console.error('[KKEOPI API]', code);
      res.status(status).json({ success: false, error: known ? error.message : unavailable, ...(code && { code }) });
    }
  };
}

export function makeProductsEndpoint(localCatalog = null) {
  return endpoint(['GET'], async (req, res) => {
    const category = typeof req.query?.category === 'string' ? req.query.category : '';
    const params = { select: 'id,name,description,price,image,category,is_available', order: 'created_at.desc' };
    if (category && category !== 'all') params.category = `eq.${category}`;
    let data;
    try {
      data = await database('products', { params });
      if (!Array.isArray(data)) throw new OrderError(503, 'Menu unavailable.');
    } catch (error) {
      if (!localCatalog) throw error;
      return res.status(200).json({ success: true, source: 'preview', data: localCatalog(category) });
    }
    return res.status(200).json({ success: true, source: 'live', data });
  });
}

async function changeOrderArchive(req, res, staff, { action, id, password }) {
  if (staff.app_metadata.role !== 'admin') throw new OrderError(403, 'Only an administrator can change the order archive.');
  const restore = action === 'restore_archived';
  if ((!restore && (action !== 'archive_finished' || id !== undefined)) ||
      (restore && (!Number.isInteger(id) || id < 1 || id > 2147483647))) {
    throw new OrderError(422, 'Choose a valid archive action.');
  }
  const expected = process.env.ORDER_ARCHIVE_PASSWORD;
  if (!expected?.trim() || expected.length > 256) throw new OrderError(503, 'The archive password is not configured.', 'ARCHIVE_CONFIG_MISSING');
  await applyRateLimit(req, res, 'order-archive', 5);
  if (typeof password !== 'string' || !password || password.length > 256 ||
      !timingSafeEqual(staffMac('order-archive', password), staffMac('order-archive', expected))) {
    throw new OrderError(403, 'Incorrect archive password. No orders were changed.');
  }
  if (restore) {
    const [order] = await database('orders', { method: 'PATCH', params: { id: `eq.${id}`, archived_at: 'not.is.null', select: 'id' },
      body: { archived_at: null, archived_by: null }, prefer: 'return=representation' });
    if (!order) throw new OrderError(409, 'That order is not archived. Refresh and try again.');
    return res.status(200).json({ success: true, data: { count: 1 } });
  }
  const count = await database('rpc/archive_finished_orders', { method: 'POST', body: { p_actor: staff.id || staff.name } });
  return res.status(200).json({ success: true, data: { count } });
}

export const ordersEndpoint = endpoint(['GET', 'POST', 'PATCH'], async (req, res) => {
  if (req.method === 'POST') {
    await applyRateLimit(req, res, 'checkout', 20);
    const body = jsonBody(req);
    const order = checkoutDetails(body);
    const passcode = receiptPasscode(body.passcode);
    if (!passcode) throw new OrderError(422, 'Choose a receipt passcode of 1–8 characters: letters, numbers, spaces, hyphens or underscores.');
    const items = await priceItems(body.items);
    const user = await getUser(req);
    const device = receiptDevice(req) || randomBytes(24).toString('base64url');
    const deviceHash = passcodeHash('device', device, passcode);
    const contact = recoveryContact(order.delivery_address?.mobile || order.contact_phone) || recoveryContact(order.customer_email);
    const token = trackingToken(deviceHash);
    const receipt = await database('rpc/save_passcode_order', { method: 'POST', body: {
      p_order: { ...order, user_id: user?.id, tracking_code_hash: codeHash(token) }, p_items: items,
      p_device_hash: deviceHash, p_contact_hash: contact ? passcodeHash('contact', contact, passcode) : null,
    } });
    setApiCookie(req, res, deviceCookie, device, 365 * 24 * 60 * 60);
    return res.status(201).json({ success: true, data: { ...receipt, code: passcode, tracking_token: token } });
  }

  const staff = await getStaff(req);
  if (!staff) throw new OrderError(403, 'Sign in with a staff account.');
  if (req.method === 'GET') {
    const view = req.query?.view ?? 'recent';
    if (!['recent', 'queue', 'archived'].includes(view)) throw new OrderError(422, 'Choose a valid order view.');
    const params = { select: staffFields, order: 'created_at.desc,id.desc', limit: '250' };
    if (view === 'queue') params.archived_at = 'is.null';
    if (view === 'archived') Object.assign(params, { archived_at: 'not.is.null', order: 'archived_at.desc,id.desc' });
    const [orders, today] = await Promise.all([database('orders', { params }),
      view === 'queue' ? database('rpc/order_day_totals', { method: 'POST', body: {} }) : null]);
    return res.status(200).json({ success: true, data: orders, ...(today && { today }) });
  }

  const body = staffBody(req);
  if (Object.hasOwn(body, 'action')) return changeOrderArchive(req, res, staff, body);
  const { id, status } = body;
  if (!Number.isInteger(id) || id < 1 || id > 2147483647 || typeof status !== 'string' || !Object.hasOwn(nextFrom, status)) {
    throw new OrderError(422, 'Choose a valid order and status.');
  }
  const [order] = await database('orders', {
    method: 'PATCH', params: { id: `eq.${id}`, status: nextFrom[status], archived_at: 'is.null', select: staffFields },
    prefer: 'return=representation', body: { status, updated_at: new Date().toISOString() },
  });
  if (!order) throw new OrderError(409, 'The order is no longer at that step. Refresh the queue and try again.');
  res.status(200).json({ success: true, data: order });
});

export const trackingEndpoint = endpoint(['POST'], async (req, res) => {
  const { code, contact } = jsonBody(req);
  const privateLink = typeof code === 'string' && tokenPattern.test(code);
  await applyRateLimit(req, res, privateLink ? 'tracking' : 'passcode-lookup', privateLink ? 90 : 6);
  const params = { select: progressFields, limit: '1' };
  if (privateLink) {
    params.tracking_code_hash = `eq.${codeHash(code)}`;
  } else {
    const passcode = receiptPasscode(code);
    const scope = contact ? 'contact' : 'device';
    const identity = contact ? recoveryContact(contact) : receiptDevice(req);
    if (!passcode || !identity) throw new OrderError(404, notFound);
    params.select += ',device_passcode_hash';
    params[`${scope}_passcode_hash`] = `eq.${passcodeHash(scope, identity, passcode)}`;
  }
  const [order] = await database('orders', { params });
  if (!order) throw new OrderError(404, notFound);
  const { status, fulfillment, created_at } = order;
  res.status(200).json({ success: true, data: { status: status === 'CONFIRMED' ? 'PENDING' : status, fulfillment, created_at },
    ...(!privateLink && { tracking_token: trackingToken(order.device_passcode_hash) }) });
});

export const staffSessionEndpoint = endpoint(['GET', 'POST', 'DELETE'], async (req, res) => {
  if (req.method === 'GET') {
    const owner = readOwnerSession(req);
    return res.status(200).json({ success: true, data: owner ? { name: owner.name } : null });
  }
  const body = staffBody(req);
  if (req.method === 'DELETE') {
    setApiCookie(req, res, staffCookie, '', 0);
    return res.status(200).json({ success: true });
  }

  const owner = ownerConfig();
  if (!owner) throw new OrderError(503, 'Username sign-in is not configured. Set the staff username and a new server-side password.', 'STAFF_CONFIG_MISSING');
  try {
    await applyRateLimit(req, res, 'staff-login', 5);
  } catch (error) {
    if (error instanceof OrderError && error.status === 429) throw error;
    throw new OrderError(503, 'Username sign-in is unavailable. Check the server settings and private-orders migration.',
      error instanceof OrderError ? error.code : 'RATE_LIMIT_UNAVAILABLE');
  }
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = body.password;
  if (username.length > 100 || typeof password !== 'string' || password.length > 256 ||
    !timingSafeEqual(staffMac('kkeopi-staff-login', username, password), staffMac('kkeopi-staff-login', owner.username, owner.password))) {
    throw new OrderError(401, 'Invalid username or password.');
  }
  const expires = Math.floor(Date.now() / 1000) + sessionSeconds;
  const session = `${expires}.${randomBytes(18).toString('base64url')}`;
  setApiCookie(req, res, staffCookie, `${session}.${signOwnerSession(owner, session).toString('base64url')}`, sessionSeconds);
  res.status(200).json({ success: true, data: { name: owner.username } });
});

export const staffProductsEndpoint = endpoint(['POST', 'PATCH', 'DELETE'], async (req, res) => {
  const input = staffBody(req);
  if (!await getStaff(req)) throw new OrderError(403, 'Sign in with a staff account.');
  const creating = req.method === 'POST';
  const id = input.id;
  if (!creating && (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(id))) {
    throw new OrderError(422, 'Choose a valid menu item.');
  }
  const body = { updated_at: new Date().toISOString() };
  if (creating) body.id = randomUUID();
  if (req.method !== 'DELETE') {
    for (const [field, max, required] of [['name', 120, true], ['category', 80, true], ['description', 2000, false], ['image', 2048, false]]) {
      if (!Object.hasOwn(input, field) && !(creating && required)) continue;
      body[field] = text(input[field], field, max, required);
    }
    if (body.image && !(/^\/(?![\/\\])/.test(body.image) || /^https?:\/\//i.test(body.image) && URL.canParse(body.image))) {
      throw new OrderError(422, 'Use an HTTP or HTTPS image URL.');
    }
    if (creating || Object.hasOwn(input, 'price')) {
      if (!Number.isFinite(input.price) || input.price < 0 || input.price > 99999999.99) {
        throw new OrderError(422, 'Enter a valid price.');
      }
      body.price = input.price;
    }
    if (Object.hasOwn(input, 'is_available')) {
      if (typeof input.is_available !== 'boolean') throw new OrderError(422, 'Choose a valid stock status.');
      body.is_available = input.is_available;
    }
  }

  const [product] = await database('products', {
    method: req.method,
    params: creating ? undefined : { id: `eq.${id}` },
    body: req.method === 'DELETE' ? undefined : body,
    prefer: 'return=representation',
  });
  if (!product) throw new OrderError(404, 'This menu item no longer exists.');
  res.status(creating ? 201 : 200).json({ success: true, data: req.method === 'DELETE' ? { id } : product });
});
