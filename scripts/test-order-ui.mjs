import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

class Element {
  value = '';
  style = { setProperty(name, value) { this[name] = String(value); } };
  dataset = {};
  children = [];
  handlers = {};
  attributes = {};
  classList = { add() {}, remove() {}, contains() { return false; } };
  addEventListener(name, handler) { this.handlers[name] = handler; }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; }
  setCustomValidity(message) { this.validationMessage = message; }
  reportValidity() { return !this.validationMessage; }
  focus() { this.focused = true; }
  append(...children) { children.forEach(child => this.appendChild(child)); }
  appendChild(child) { child.parent = this; this.children.push(child); }
  replaceChildren() { this.children = []; }
  remove() { this.parent.children = this.parent.children.filter(child => child !== this); }
  get firstElementChild() { return this.children[0]; }
}

function harness() {
  const elements = new Map();
  const document = {
    body: new Element(), handlers: {},
    createElement: () => new Element(),
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new Element());
      return elements.get(id);
    },
    querySelectorAll: () => [],
    addEventListener(name, handler) { this.handlers[name] = handler; },
  };
  const context = vm.createContext({ document, console, URLSearchParams, navigator: { onLine:true },
    setInterval() {}, clearInterval() {}, setTimeout() {}, clearTimeout() {},
    window: { addEventListener() {}, matchMedia: () => ({ matches:false }), location: { search: '?id=1', pathname: '/order-status.html' }, history: { replaceState() {} } },
  });
  return { document, context, get: id => document.getElementById(id) };
}

const products = await readFile(new URL('../products.js', import.meta.url), 'utf8');
const checkout = harness();
vm.runInContext(products, checkout.context);
vm.runInContext('initCheckoutAndCartSystem()', checkout.context);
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
vm.runInContext('cartItems = [{ qty: 1, unitPrice: 100 }]', checkout.context);
checkout.get('custName').value = 'Test Customer';
email.value = 'name@example';
await checkout.get('confirmPayBtn').handlers.click();
assert.equal(email.focused, true, 'Invalid email blocks checkout and focuses the field');
assert.equal(emailError.hidden, false);

const tracker = await readFile(new URL('../assets/order-status.js', import.meta.url), 'utf8');
for (const mode of ['unsupported', 'denied', 'granted', 'constructor-fails']) {
  const h = harness();
  const listeners = {};
  const chimes = [];
  let nativeCount = 0;
  let order = { id: 1, status: 'PENDING', created_at: '2026-10-07T00:00:00Z', items: [] };
  let pendingFetch;
  h.context.window.kopiClient = {
    on(name, handler) { listeners[name] = handler; },
    getOrder: async () => pendingFetch || { success: true, data: { ...order } },
    playChime: sound => chimes.push(sound),
  };
  if (mode !== 'unsupported') {
    class Notification {
      static permission = mode === 'denied' ? 'denied' : 'granted';
      constructor() {
        if (mode === 'constructor-fails') throw new Error('Unsupported constructor');
        nativeCount++;
      }
      close() {}
    }
    h.context.Notification = h.context.window.Notification = Notification;
  }
  vm.runInContext(tracker, h.context);
  await h.document.handlers.DOMContentLoaded();
  const region = h.document.body.children[0];
  assert.equal(region.children.length, 0, 'Initial load is silent');
  assert.equal(h.document.body.dataset.view, 'loaded');
  assert.equal(h.get('timelineProgressBar').style['--progress'], '0');
  order.status = 'CONFIRMED';
  await listeners['poll:tick']();
  assert.equal(region.children.length, 1, 'First poll detects changes from initial load');
  listeners['order:status_updated']({ order: { ...order } });
  await listeners['poll:tick']();
  assert.equal(region.children.length, 1, 'Duplicate deliveries are silent');
  listeners['order:status_updated']({ order: { id: 2, status: 'READY' } });
  assert.equal(region.children.length, 1, 'Other orders are ignored');
  let resolveFetch;
  pendingFetch = new Promise(resolve => { resolveFetch = resolve; });
  const poll = listeners['poll:tick']();
  listeners['order:status_updated']({ order: { id: 1, status: 'READY' } });
  resolveFetch({ success: true, data: { ...order } });
  await poll;
  pendingFetch = null;
  assert.equal(region.children.length, 2, 'Old poll cannot undo a realtime update');
  assert.equal(chimes.length, 2);
  assert.equal(h.document.body.dataset.orderStatus, 'READY');
  assert.equal(h.get('timelineProgressBar').style['--progress'], '75');
  assert.equal(nativeCount, mode === 'granted' ? 2 : 0);
  region.children[0].children[2].handlers.click();
  assert.equal(region.children.length, 1, 'Pop-ups can be dismissed');
  order = { ...order, id: 2, status: 'PREPARING' };
  h.get('orderSearchInput').value = '2';
  await h.get('orderLookupForm').handlers.submit({ preventDefault() {} });
  assert.equal(region.children.length, 0, 'Changing orders clears previous alerts');
  order.status = 'CANCELLED';
  await listeners['poll:tick']();
  assert.match(region.children[0].children[0].textContent, /Order #2: Order Cancelled/);
  h.context.window.kopiClient.getOrder = async () => ({success:false});
  h.get('orderSearchInput').value = 'missing';
  await h.get('orderLookupForm').handlers.submit({ preventDefault() {} });
  assert.equal(h.document.body.dataset.view, 'error');
  assert.equal(h.get('displayTotalAmount').textContent, '--', 'Missing order clears old receipt');
  assert.equal(h.get('timelineProgressBar').style['--progress'], '0');
  assert.equal(h.get('trackerMainCard').attributes['aria-busy'], 'false');
  h.context.window.kopiClient.getOrder = async () => { throw new Error('network'); };
  await h.get('orderLookupForm').handlers.submit({ preventDefault() {} });
  assert.equal(h.get('displayCurrentStatus').textContent, 'UNAVAILABLE');
  assert.match(h.get('statusMessageBanner').innerHTML, /retry/);
}
console.log('Passed: email validation and checkout blocking, phone input, status pop-ups, permissions, deduplication, polling races, dismissal, and order switching.');
