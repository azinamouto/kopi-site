import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

class Element {
  hidden = false;
  value = '';
  style = { setProperty(name, value) { this[name] = String(value); } };
  dataset = {};
  children = [];
  parts = new Map();
  handlers = {};
  attributes = {};
  classList = { add() {}, remove() {}, toggle() {}, contains() { return false; } };
  addEventListener(name, handler) { this.handlers[name] = handler; }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; }
  setCustomValidity(message) { this.validationMessage = message; }
  reportValidity() { return !this.validationMessage; }
  focus() { this.focused = true; }
  querySelector(selector) {
    if (!this.parts.has(selector)) this.parts.set(selector, new Element());
    return this.parts.get(selector);
  }
  querySelectorAll(selector) { return selector === '.cart-actions button' ? [this.querySelector('.add-btn'), this.querySelector('.customize-trigger-btn')] : []; }
  append(...children) { children.forEach(child => this.appendChild(child)); }
  appendChild(child) { child.parent = this; this.children.push(child); }
  replaceChildren() { this.children = []; }
  remove() { this.parent.children = this.parent.children.filter(child => child !== this); }
  get firstElementChild() { return this.children[0]; }
}

function harness(hash = '') {
  const elements = new Map();
  const timers = new Map();
  let timerId = 0;
  const document = {
    body: new Element(), handlers: {},
    createElement: () => new Element(),
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, Object.assign(new Element(), { id }));
      return elements.get(id);
    },
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener(name, handler) { this.handlers[name] = handler; },
  };
  const context = vm.createContext({ document, console, URL, URLSearchParams, AbortController, navigator: { onLine:true },
    setInterval() {}, clearInterval() {},
    setTimeout(callback, delay) { timerId++; timers.set(timerId, { callback, delay }); return timerId; },
    clearTimeout(id) { timers.delete(id); },
    window: { addEventListener() {}, matchMedia: () => ({ matches:false }), location: { hash, href: 'https://fixture.invalid/order-status.html' + hash }, history: { replaceState() {} } },
  });
  return { document, context, timers, get: id => document.getElementById(id), nextPoll() {
    const [id, timer] = [...timers.entries()].find(([, timer]) => timer.delay === 5000);
    timers.delete(id);
    return timer.callback();
  } };
}

const products = await readFile(new URL('../products.js', import.meta.url), 'utf8');
const orderingMarkup = await readFile(new URL('../products.html', import.meta.url), 'utf8');
assert.match(orderingMarkup, /id="receiptPasscode"[^>]*maxlength="8"[^>]*required/);
assert.match(orderingMarkup, /name="paymentMethod" value="Card \/ Apple Pay"/);
assert.match(orderingMarkup, /name="digitalPaymentType" value="apple"/);
assert.doesNotMatch(orderingMarkup, /id="demoCardNumber"|id="demoCardCvc"/);
const sampleFormMarkup = orderingMarkup.match(/<form\b[^>]*id="demoCardFields"[^>]*>[\s\S]*?<\/form>/)[0];
assert.doesNotMatch(sampleFormMarkup, /\bname=|autocomplete="cc-/);
assert.match(sampleFormMarkup, /id="sampleLastFour"[^>]*maxlength="4"/);
const checkout = harness();
const paymentRadios = Object.entries({paymentMethod: ['GCash / Maya', 'Cash', 'Card / Apple Pay'], digitalPaymentType: ['card', 'apple']})
  .flatMap(([name, values]) => values.map((value, index) => Object.assign(new Element(), { name, value, checked: index === 0, closest: () => new Element() })));
checkout.document.querySelectorAll = selector => paymentRadios.filter(radio => selector.split(', ').includes(`input[name="${radio.name}"]`));
checkout.document.querySelector = selector => paymentRadios.find(radio => radio.checked && selector === `input[name="${radio.name}"]:checked`);
function choosePayment(name, value) {
  const group = paymentRadios.filter(radio => radio.name === name);
  group.forEach(radio => { radio.checked = radio.value === value; });
  group.find(radio => radio.checked).handlers.change();
}
const sampleForm = checkout.get('demoCardFields');
sampleForm.reset = () => { checkout.get('sampleLastFour').value = ''; };
vm.runInContext(products, checkout.context);
vm.runInContext('initCheckoutAndCartSystem()', checkout.context);
assert.equal(sampleForm.hidden, true);
assert.equal(checkout.get('applePayDemo').hidden, true);
choosePayment('paymentMethod', 'Card / Apple Pay');
assert.equal(sampleForm.hidden, false);
assert.equal(checkout.get('applePayDemo').hidden, true);
assert.equal(checkout.get('showGcashQrBtn').hidden, true);
checkout.get('sampleLastFour').value = '4242';
const demoSubmit = new Event('submit', { cancelable: true });
sampleForm.handlers.submit(demoSubmit);
assert.equal(demoSubmit.defaultPrevented, true);
assert.match(checkout.get('demoCardStatus').textContent, /no payment/i);
choosePayment('digitalPaymentType', 'apple');
assert.equal(sampleForm.hidden, true);
assert.equal(checkout.get('demoCardStatus').textContent, '');
assert.equal(checkout.get('sampleLastFour').value, '');
assert.equal(checkout.get('applePayDemo').hidden, false);
checkout.get('demoWalletCard').selectedIndex = 1;
for (const method of ['Cash', 'GCash / Maya']) {
  choosePayment('paymentMethod', method);
  assert.equal(checkout.get('digitalPaymentChoice').hidden, true);
  assert.equal(sampleForm.hidden, true);
  assert.equal(checkout.get('applePayDemo').hidden, true);
  assert.equal(checkout.get('demoWalletCard').selectedIndex, 0);
  assert.equal(checkout.get('showGcashQrBtn').hidden, method !== 'GCash / Maya');
}

const phone = checkout.get('custPhone');
const error = checkout.get('phoneError');
phone.value = '091234567890';
phone.selectionStart = phone.selectionEnd = 12;
let prevented = false;
phone.handlers.beforeinput({ inputType: 'insertText', data: '1', preventDefault() { prevented = true; } });
assert.ok(prevented);
assert.match(error.textContent, /12 digits/);
phone.value = '09abc12.3+4';
phone.handlers.input();
assert.equal(phone.value, '091234');
assert.match(error.textContent, /digits only/);
phone.value = '';
phone.selectionStart = phone.selectionEnd = 0;
phone.handlers.paste({ clipboardData: { getData: () => '0912345678901234' }, preventDefault() {} });
assert.equal(phone.value, '091234567890');
assert.match(error.textContent, /12 digits/);
phone.selectionStart = 0;
phone.selectionEnd = 12;
phone.handlers.paste({ clipboardData: { getData: () => '00123' }, preventDefault() {} });
assert.equal(phone.value, '00123');
assert.equal(error.hidden, true);
phone.value = '';
phone.handlers.input();
assert.equal(phone.value, '');

const email = checkout.get('custEmail');
const emailError = checkout.get('emailError');
for (const value of ['name@example', 'name@example.', 'name@.com', 'name@example..com', 'name@-example.com', 'name@example.c', 'name@@example.com', 'name @example.com', 'name..test@example.com']) {
  email.value = value;
  email.handlers.blur();
  assert.equal(emailError.hidden, false, `Reject ${value}`);
  assert.match(email.validationMessage, /domain extension/);
  assert.equal(email.attributes['aria-invalid'], 'true');
}
for (const value of ['', 'name@example.com', 'first.last+receipt@example.co.uk']) {
  email.value = value;
  email.handlers.input();
  assert.equal(emailError.hidden, true, `Accept ${value}`);
  assert.equal(email.validationMessage, '');
  assert.equal(email.attributes['aria-invalid'], 'false');
}
email.value = ' name@example.com ';
email.handlers.blur();
assert.equal(email.value, 'name@example.com');
assert.equal(emailError.hidden, true);

checkout.document.querySelector = () => null;
vm.runInContext('cartItems = [{ qty: 1, unitPrice: 100 }]; checkoutItems = cartItems.map(item => ({ ...item }))', checkout.context);
checkout.get('custName').value = 'Test Customer';
email.value = 'name@example';
await checkout.get('confirmPayBtn').handlers.click();
assert.equal(email.focused, true, 'Invalid email blocks checkout and focuses the field');
assert.equal(emailError.hidden, false);

email.value = '';
for (const invalid of ['', '123456789', '<name>']) {
  checkout.get('receiptPasscode').value = invalid;
  await checkout.get('confirmPayBtn').handlers.click();
  assert.equal(checkout.get('passcodeError').hidden, false);
  assert.equal(checkout.get('receiptPasscode').focused, true);
}

// Direct purchase uses a separate checkout snapshot and leaves the saved bag intact.
vm.runInContext(`
  cartItems = [{ productId: 'bag-item', qty: 2, unitPrice: 90 }];
  menuState = 'ready';
  menuProducts = new Map([['direct-item', { price: 150, category: 'signature', is_available: true }]]);
  activeCustomizerState = { ...activeCustomizerState, mode: 'buy', productId: 'direct-item',
    title: 'Direct Latte', basePrice: 150, category: 'signature', size: 'Regular', sizeExtra: 0,
    milk: 'Whole Milk', milkExtra: 0, sugar: '50%', ice: 'Regular Ice', addons: [], note: '', qty: 1 };
  saveCustomizerState();
`, checkout.context);
assert.equal(vm.runInContext('checkoutSource', checkout.context), 'direct');
assert.equal(vm.runInContext('checkoutItems[0].productId', checkout.context), 'direct-item');
assert.equal(vm.runInContext('cartItems[0].productId', checkout.context), 'bag-item');
assert.match(checkout.get('checkoutItemsList').innerHTML, /Direct Latte/);
checkout.get('bagCheckoutBtn').handlers.click();
assert.equal(vm.runInContext('checkoutSource', checkout.context), 'bag');
assert.equal(vm.runInContext('checkoutItems[0].productId', checkout.context), 'bag-item');

let deliverySelected = false;
checkout.document.querySelector = selector => selector.includes('fulfillment') && deliverySelected ? { value: 'delivery' } : null;
const address = vm.runInContext('initDeliveryAddress()', checkout.context);
assert.equal(checkout.get('deliveryAddressCard').hidden, true);
deliverySelected = true;
address.sync();
assert.equal(checkout.get('deliveryAddressCard').hidden, false);
assert.equal(address.save(), null);
assert.equal(checkout.get('deliveryName').focused, true);
assert.match(checkout.get('deliveryStreetError').textContent, /house\/unit/);
for (const [id, value] of Object.entries({deliveryName: 'Sample Name', deliveryMobile: '+63 (917) 000-0000',
  deliveryStreet: 'Sample Street', deliveryBarangay: 'Sample Barangay', deliveryCity: 'Sample City'})) checkout.get(id).value = value;
assert.equal(address.save().mobile, '+639170000000');
assert.equal(checkout.get('deliveryAddressSummary').hidden, false);
checkout.get('editDeliveryAddress').handlers.click();
checkout.get('deliveryStreet').value = 'Updated Street';
assert.equal(address.save().street, 'Updated Street');
assert.match(checkout.get('deliveryAddressText').textContent, /Updated Street/);
deliverySelected = false;
address.sync();
assert.equal(checkout.get('deliveryAddressCard').hidden, true);

const tracker = await readFile(new URL('../assets/order-status.js', import.meta.url), 'utf8');
const trackerMarkup = await readFile(new URL('../order-status.html', import.meta.url), 'utf8');
assert.doesNotMatch(trackerMarkup, /On another device or browser\?|lookupContact|recoveryOptions/);
const deliveryCode = 'd'.repeat(32);
const pickupCode = 'p'.repeat(32);
const notFound = 'z'.repeat(32);
const time = new Date().toISOString();

const receipt = { code: 'MinJi', tracking_token: deliveryCode, fulfillment: 'delivery', payment_method: 'Cash', total_amount: 241,
  items: [{ product_name: 'Latte & Oat Milk', quantity: 2, subtotal: 241 }] };
checkout.context.receiptFixture = receipt;
vm.runInContext('showOrderReceipt(receiptFixture, "Sample Name")', checkout.context);
const expectedLink = 'https://fixture.invalid/order-status.html#code=' + deliveryCode;
assert.equal(checkout.get('trackOrderLiveBtn').href, expectedLink);
assert.equal(checkout.get('receiptTicketId').textContent, 'MinJi');
assert.equal(checkout.get('receiptOrderType').textContent, 'Delivery');
assert.equal(checkout.get('receiptTotalPaid').textContent, '₱241.00');
assert.match(checkout.get('receiptItemsList').innerHTML, /2×.*Latte &amp; Oat Milk/);
checkout.context.cardReceiptFixture = { ...receipt, payment_method: 'Card / Apple Pay' };
vm.runInContext('showOrderReceipt(cardReceiptFixture, "Sample Name", "apple")', checkout.context);
assert.match(checkout.get('receiptPaymentMethod').textContent, /Apple Pay.*payment due on delivery/);
assert.doesNotMatch(checkout.get('receiptPaymentMethod').textContent, /preview|paid/i);
let copiedCode;
checkout.context.navigator.clipboard = { async writeText(value) { copiedCode = value; } };
await checkout.get('copyOrderCodeBtn').handlers.click();
assert.equal(copiedCode, 'MinJi');
let printed = false;
checkout.context.window.print = () => { printed = true; };
checkout.get('printReceiptBtn').handlers.click();
assert.ok(printed);

for (const mode of ['unsupported', 'denied', 'granted', 'constructor-fails']) {
  const trackerHarness = harness('#code=' + deliveryCode);
  let nativeCount = 0;
  let status = 'PENDING';
  let nextResponse;
  const lookups = [];
  const tones = [];
  const vibrations = [];
  let audioContexts = 0;
  if (mode !== 'unsupported') {
    trackerHarness.context.navigator.vibrate = pattern => {
      if (mode === 'constructor-fails') throw new Error('Vibration blocked');
      vibrations.push(JSON.stringify(pattern));
    };
    trackerHarness.context.window.AudioContext = class {
      state = 'suspended';
      currentTime = 10;
      constructor() { audioContexts++; }
      async resume() { this.state = 'running'; }
      createOscillator() {
        const tone = { frequency: { setValueAtTime(value) { tone.hz = value; } },
          connect() {}, disconnect() {}, start(at) { tone.at = at; }, stop() {} };
        tones.push(tone);
        return tone;
      }
      createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
    };
  }
  trackerHarness.context.fetch = async (path, options) => {
    assert.equal(path, 'api/track-order');
    assert.equal(options.method, 'POST');
    assert.equal(options.credentials, 'omit');
    const { code } = JSON.parse(options.body);
    lookups.push(code);
    if (nextResponse) {
      const override = nextResponse;
      nextResponse = null;
      return override;
    }
    if (code === notFound) return new Response(null, { status: 404 });
    return Response.json({ data: { status, fulfillment: code === deliveryCode ? 'delivery' : 'pickup', created_at: time } });
  };
  if (mode !== 'unsupported') {
    class Notification {
      static permission = mode === 'denied' ? 'denied' : 'granted';
      static async requestPermission() { return this.permission; }
      constructor() {
        if (mode === 'constructor-fails') throw new Error('Unsupported constructor');
        nativeCount++;
      }
    }
    trackerHarness.context.Notification = trackerHarness.context.window.Notification = Notification;
  }
  vm.runInContext(tracker, trackerHarness.context);
  await trackerHarness.document.handlers.DOMContentLoaded();
  const region = trackerHarness.document.body.children[0];
  assert.equal(region.children.length, 0, 'Initial load is silent');
  assert.equal(tones.length, 0);
  assert.equal(vibrations.length, 0);
  assert.equal(trackerHarness.get('trackerVibrationBtn').hidden, mode === 'unsupported');
  trackerHarness.document.handlers.keydown();
  trackerHarness.document.handlers.pointerdown();
  assert.equal(audioContexts, mode === 'unsupported' ? 0 : 1, 'Interactions reuse the audio context');
  assert.equal(trackerHarness.get('displayCurrentStatus').textContent, 'Received');
  if (mode !== 'unsupported') await trackerHarness.get('notificationBtn').handlers.click();
  status = 'PREPARING';
  await trackerHarness.nextPoll();
  assert.equal(region.children.length, 1);
  assert.equal(tones.length, mode === 'unsupported' ? 0 : 2, 'Preparing plays a two-note chime');
  const preparingTones = tones.length;
  const preparingVibrations = vibrations.length;
  await trackerHarness.nextPoll();
  assert.equal(region.children.length, 1, 'Unchanged polls are silent');
  assert.equal(tones.length, preparingTones);
  assert.equal(vibrations.length, preparingVibrations);
  status = 'READY';
  await trackerHarness.nextPoll();
  assert.equal(trackerHarness.get('displayCurrentStatus').textContent, 'Out for delivery');
  assert.equal(region.children.length, 2);
  assert.equal(nativeCount, mode === 'granted' ? 2 : 0);
  if (mode !== 'unsupported') {
    assert.equal(tones.length - preparingTones, 6, 'Ready rings two bells with three partials each');
    assert.equal(tones.at(-6).hz, 1046.5);
    assert.ok(Math.abs(tones.at(-3).at - tones.at(-6).at - 0.4) < 0.001);
    if (mode !== 'constructor-fails') assert.equal(vibrations.at(-1), '[200,100,200,100,400]');
  }
  assert.match(region.children[1].className, /order-notification-attention/);
  region.children[0].children[2].handlers.click();
  assert.equal(region.children.length, 1, 'Pop-ups can be dismissed');

  let resolveStale;
  nextResponse = new Promise(resolve => { resolveStale = resolve; });
  const stale = trackerHarness.nextPoll();
  trackerHarness.get('orderSearchInput').value = pickupCode;
  const submit = () => trackerHarness.get('orderLookupForm').handlers.submit({ preventDefault() {} });
  await submit();
  assert.equal(trackerHarness.get('displayCurrentStatus').textContent, 'Ready for pickup');
  resolveStale(Response.json({ data: { status: 'COMPLETED', fulfillment: 'delivery', created_at: time } }));
  await stale;
  assert.equal(trackerHarness.get('displayCurrentStatus').textContent, 'Ready for pickup', 'Stale poll cannot overwrite a new order');
  assert.equal(region.children.length, 0, 'Changing orders clears previous alerts');
  trackerHarness.get('trackerAudioBtn').handlers.click();
  const mutedTones = tones.length;
  status = 'CANCELLED';
  await trackerHarness.nextPoll();
  assert.equal(tones.length, mutedTones, 'Muting sound prevents audio on status changes');
  assert.equal(region.children.length, 1, 'Muted updates still show a visual alert');
  if (!['unsupported', 'constructor-fails'].includes(mode)) {
    assert.equal(vibrations.at(-1), '[300,100,300]', 'Vibration works independently of sound');
    trackerHarness.get('trackerVibrationBtn').handlers.click();
    assert.equal(vibrations.at(-1), '0', 'Disabling vibration cancels an active pattern');
    assert.equal(trackerHarness.get('trackerVibrationBtn').attributes['aria-pressed'], 'false');
  }
  trackerHarness.get('orderSearchInput').value = notFound;
  await submit();
  assert.equal(trackerHarness.document.body.dataset.view, 'error');
  assert.equal(trackerHarness.get('copyTrackLinkBtn').disabled, true);
  assert.equal(trackerHarness.get('timelineProgressBar').style['--progress'], '0');
  assert.equal(trackerHarness.get('trackerMainCard').attributes['aria-busy'], 'false');
  trackerHarness.get('orderSearchInput').value = '123456789';
  await submit();
  assert.notEqual(lookups.at(-1), '123456789');
  nextResponse = new Response(null, { status: 429, headers: { 'Retry-After': '17' } });
  trackerHarness.get('orderSearchInput').value = pickupCode;
  await submit();
  assert.ok([...trackerHarness.timers.values()].some(timer => timer.delay === 17000));
}
const manual = harness();
const urls = [];
const requests = [];
manual.context.window.history.replaceState = (_state, _title, url) => urls.push(url);
manual.context.fetch = async (path, options) => {
  assert.equal(path, 'api/track-order');
  requests.push({ body: JSON.parse(options.body), credentials: options.credentials });
  return Response.json({ data: { status: 'PENDING', fulfillment: 'pickup', created_at: time }, tracking_token: pickupCode });
};
vm.runInContext(tracker, manual.context);
await manual.document.handlers.DOMContentLoaded();
manual.get('orderSearchInput').value = 'minji';
await manual.get('orderLookupForm').handlers.submit({ preventDefault() {} });
await manual.nextPoll();
assert.deepEqual(requests, [{ body: { code: 'minji' }, credentials: 'same-origin' },
  { body: { code: pickupCode }, credentials: 'omit' }]);
assert.doesNotMatch(urls.join(' '), /minji/i);
assert.equal(new URL(urls.at(-1)).hash, '#code=' + pickupCode);
const menu = harness();
const grid = new Element();
const apiProduct = { id: 'house', name: 'House Latte', price: 120, category: 'Coffee', is_available: true };
let menuResponse = () => new Response('<!doctype html>');
let menuReads = 0;
Object.assign(menu.context, menu.context.window, {
  AbortSignal, location: new URL('https://fixture.invalid/products.html'), KKEOPI_CONFIG: { disableLocalWebSocket: true },
  fetch: async url => {
    assert.equal(String(url), 'https://fixture.invalid/api/products');
    menuReads++;
    return menuResponse();
  },
});
menu.context.window = menu.context;
menu.document.querySelector = selector => selector === '.products-grid' ? grid : null;
menu.document.querySelectorAll = selector => selector === '.products-grid .cart-card' ? grid.children : [];
menu.get('menuCardTemplate').content = { firstElementChild: { cloneNode: () => new Element() } };
for (const source of ['assets/menu-catalog.js', 'assets/kopi-client.js', 'products.js']) {
  vm.runInContext(await readFile(new URL('../' + source, import.meta.url), 'utf8'), menu.context);
}
vm.runInContext('initLiveMenuSync(initCategoryFilters())', menu.context);
const refresh = () => vm.runInContext('refreshMenu()', menu.context);
assert.equal(await refresh(), null);
assert.ok(menuReads > 0, 'Without browser Supabase the real client still tries the public API');
assert.equal(grid.children.length, 11);
assert.ok(grid.children.every(card => card.querySelector('.add-btn').disabled));
menu.get('menuSearch').value = 'matcha';
menu.get('menuSearch').handlers.input();
assert.equal(grid.children.filter(card => card.style.display !== 'none').length, 1);
const liveMenu = data => () => Response.json({ success: true, source: 'live', data });
menuResponse = liveMenu([apiProduct, { ...apiProduct, id: 'sold', is_available: false }]);
assert.equal((await refresh()).size, 2);
assert.equal(grid.children[0].querySelector('.add-btn').disabled, false);
assert.equal(grid.children[1].querySelector('.add-btn').disabled, true);
menuResponse = () => Response.json({ success: true, source: 'preview', data: [{ ...apiProduct, id: 'local' }] });
assert.equal(await refresh(), null);
assert.deepEqual(grid.children.map(card => card.dataset.productId), ['house', 'sold']);
assert.ok(grid.children.every(card => card.querySelector('.add-btn').disabled));
menuResponse = liveMenu([]);
assert.equal((await refresh()).size, 0);
menuResponse = () => { throw new Error('offline'); };
assert.equal(await refresh(), null);
assert.equal(grid.children.length, 0, 'A confirmed empty menu is not repopulated with sample items');
console.log('Passed: real menu client and fallback, preview-only ordering guards, checkout, receipt passcodes, private polling, old links and notifications.');
