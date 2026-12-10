import test from 'node:test';
import assert from 'node:assert/strict';
import { CASH_BILL_CUSTOMER, CATEGORIES, INITIAL_CUSTOMERS, PRODUCTS } from '../data/catalog';
import {
  addProductToCart,
  calculateBillSummary,
  calculateLineMetrics,
  computeKeypadQuantity,
  filterCategories,
  filterProducts,
  getDefaultBillingMode,
  handleTouchProductSelect,
  paginateItems,
  parseScanInput,
  removeCartItem,
  resolveMachineEntry,
  resolveOrCreateCustomer,
  restoreCartItem,
  searchCustomers,
  updateCartItemDiscount,
  updateCartItemQty,
} from './billing';
import {
  INITIAL_MACHINE_STATE,
  machineBackspace,
  machineClear,
  machineInputDigit,
  machinePressEnter,
  machineSetQtyOp,
  MachineCartEffect,
  MachineState,
} from './machineBilling';
import { CartItem } from '../types/billing';
import {
  buildWhatsAppShareUrl,
  createDefaultAdminSettings,
  createSamplePreviewInvoice,
  loadAdminSettings,
  renderWhatsAppMessage,
  resetBusinessTemplates,
  saveAdminSettings,
} from './adminSettings';

function applyTestEffect(cart: CartItem[], effect: MachineCartEffect): CartItem[] {
  if (effect.type === 'ADD') return addProductToCart(cart, effect.product, effect.qty);
  if (effect.type === 'SET_QTY') return updateCartItemQty(cart, effect.product.id, effect.qty);
  if (effect.type === 'REMOVE') return removeCartItem(cart, effect.product.id);
  return cart;
}

function typeDigits(state: MachineState, digits: string): MachineState {
  return digits.split('').reduce((s, d) => machineInputDigit(s, d), state);
}

test('default billing mode selects Touch on mobile/tablet and Normal on desktop', () => {
  assert.equal(getDefaultBillingMode(390), 'touch');
  assert.equal(getDefaultBillingMode(768), 'touch');
  assert.equal(getDefaultBillingMode(1023), 'touch');
  assert.equal(getDefaultBillingMode(1024), 'normal');
  assert.equal(getDefaultBillingMode(1440), 'normal');
});

test('Scenario 1 & 2: clicking new product adds qty 1; clicking existing selects without increasing qty', () => {
  const dell = PRODUCTS[0];

  // Scenario 1: Click new product -> qty 1
  const first = handleTouchProductSelect([], dell);
  assert.equal(first.addedNew, true);
  assert.equal(first.currentQty, 1);
  assert.equal(first.nextCart.length, 1);
  assert.equal(first.nextCart[0].qty, 1);

  // Set qty to 3, then Scenario 2: click same product again -> selects without increasing
  const cartQty3 = updateCartItemQty(first.nextCart, dell.id, 3);
  const second = handleTouchProductSelect(cartQty3, dell);
  assert.equal(second.addedNew, false);
  assert.equal(second.currentQty, 3);
  assert.equal(second.nextCart[0].qty, 3);
});

test('Scenarios 3, 4, 5: keypad DIRECT, PLUS, MINUS, multi-digit, and non-negative clamp', () => {
  // Scenario 3: Existing quantity 3 -> direct input 2 -> final quantity 2
  assert.equal(computeKeypadQuantity(3, 'DIRECT', '2'), 2);
  // Multi-digit direct input
  assert.equal(computeKeypadQuantity(3, 'DIRECT', '14'), 14);

  // Scenario 4: Existing quantity 3 -> press + -> input 2 -> final quantity 5
  assert.equal(computeKeypadQuantity(3, 'PLUS', '2'), 5);
  assert.equal(computeKeypadQuantity(3, 'PLUS', '12'), 15);

  // Scenario 5: Existing quantity 5 -> press - -> input 2 -> final quantity 3
  assert.equal(computeKeypadQuantity(5, 'MINUS', '2'), 3);

  // Non-negative protection: 5 - 9 -> 0 (never negative)
  assert.equal(computeKeypadQuantity(5, 'MINUS', '9'), 0);
});

test('Scenario 6 & 7: removing item sets qty to zero and Undo restores exact item', () => {
  const dell = PRODUCTS[0];
  const cart = addProductToCart([], dell, 3);
  const removed = cart[0];

  const afterRemove = removeCartItem(cart, dell.id);
  assert.equal(afterRemove.length, 0);

  const afterUndo = restoreCartItem(afterRemove, removed);
  assert.equal(afterUndo.length, 1);
  assert.equal(afterUndo[0].productId, dell.id);
  assert.equal(afterUndo[0].qty, 3);
});

test('Product search supports shortcut number, shortcut name, product name, Tamil name, and barcode', () => {
  assert.equal(filterProducts(PRODUCTS, 'all', '101')[0]?.id, 'p-101');
  assert.equal(filterProducts(PRODUCTS, 'all', 'DL')[0]?.id, 'p-101');
  assert.equal(filterProducts(PRODUCTS, 'all', 'Dell Laptop')[0]?.id, 'p-101');
  assert.equal(filterProducts(PRODUCTS, 'all', 'டெல் லேப்டாப்')[0]?.id, 'p-101');
  assert.equal(filterProducts(PRODUCTS, 'all', 'சிசிடிவி')[0]?.id, 'p-102');
  assert.equal(filterProducts(PRODUCTS, 'all', '8901003')[0]?.id, 'p-103');
});

test('Scenarios 11, 12, 13, 14: customer search by name/phone, create without duplicates, and empty -> Cash Bill', () => {
  // Scenario 11: Search existing customer by name
  const byName = searchCustomers(INITIAL_CUSTOMERS, 'Kum', '');
  assert.equal(byName.length, 1);
  assert.equal(byName[0].name, 'Kumar');

  // Scenario 12: Search existing customer by phone
  const byPhone = searchCustomers(INITIAL_CUSTOMERS, '', '98401');
  assert.equal(byPhone.length, 1);
  assert.equal(byPhone[0].name, 'Ravi');

  // Scenario 13: Create new customer & prevent duplicate
  const created = resolveOrCreateCustomer(INITIAL_CUSTOMERS, {
    name: 'Senthil',
    phone: '9789012345',
    gstin: '33AAACS1234K1Z1',
  });
  assert.equal(created.created, true);
  assert.equal(created.customer.name, 'Senthil');
  assert.equal(created.nextCustomers.length, INITIAL_CUSTOMERS.length + 1);

  const duplicateAttempt = resolveOrCreateCustomer(created.nextCustomers, {
    name: 'Senthil',
    phone: '9789012345',
  });
  assert.equal(duplicateAttempt.created, false);
  assert.equal(duplicateAttempt.nextCustomers.length, created.nextCustomers.length);

  // Scenario 14: Empty customer name -> Cash Bill
  const cashBill = resolveOrCreateCustomer(INITIAL_CUSTOMERS, { name: '   ', phone: '' });
  assert.equal(cashBill.customer.name, CASH_BILL_CUSTOMER.name);
  assert.equal(cashBill.customer.name, 'Cash Bill');
  assert.equal(cashBill.created, false);
});

test('bill summary calculates GST, bill-level discount, and round-off accurately', () => {
  const printer = PRODUCTS[2]; // 6490 @ 18%
  const cart = addProductToCart([], printer, 2); // gross 12980
  const cartWithDisc = updateCartItemDiscount(cart, printer.id, 0);
  const line = calculateLineMetrics(cartWithDisc[0], true);
  assert.equal(line.grossAmount, 12980);

  const summary = calculateBillSummary(cartWithDisc, { type: 'percent', value: 10 }, true, true);
  assert.equal(summary.subtotal, 12980);
  assert.equal(summary.billDiscountAmount, 1298);
  assert.equal(summary.taxableTotal, 11682);
  assert.equal(summary.taxTotal, 2102.76);
  assert.equal(summary.grandTotal, 13785);
});

test('category search, pagination, scan parser, and machine entry continue working cleanly', () => {
  assert.equal(filterCategories(CATEGORIES, 'C02')[0]?.id, 'cctv');
  assert.equal(paginateItems(PRODUCTS, 1, 25).pageItems.length, 25);
  assert.equal(parseScanInput('4*8901002', PRODUCTS).qty, 4);
  assert.equal(resolveMachineEntry('105', '2', '', PRODUCTS).rate, 6800);
});

test('Machine Mode Scenarios 1, 2, 11: rapid two-stage ENTER adds 3 items with default qty 1 and custom qty', () => {
  let state = INITIAL_MACHINE_STATE;
  let cart: CartItem[] = [];

  // 102 -> ENTER (Stage 1 selects product, does NOT add yet) -> ENTER (Stage 2 adds Qty 1)
  state = typeDigits(state, '102');
  let res = machinePressEnter(state, PRODUCTS, cart);
  state = res.state;
  assert.equal(state.stage, 'QUANTITY');
  assert.equal(state.selectedProduct?.plu, '102');
  assert.equal(res.effect.type, 'NONE');
  assert.equal(cart.length, 0);

  res = machinePressEnter(state, PRODUCTS, cart);
  state = res.state;
  cart = applyTestEffect(cart, res.effect);
  assert.equal(state.stage, 'PRODUCT_CODE');
  assert.equal(state.codeInput, '');
  assert.equal(cart.length, 1);
  assert.equal(cart[0].plu, '102');
  assert.equal(cart[0].qty, 1);

  // 105 -> ENTER -> 3 -> ENTER (adds Qty 3)
  state = typeDigits(state, '105');
  res = machinePressEnter(state, PRODUCTS, cart);
  state = typeDigits(res.state, '3');
  res = machinePressEnter(state, PRODUCTS, cart);
  state = res.state;
  cart = applyTestEffect(cart, res.effect);
  assert.equal(state.stage, 'PRODUCT_CODE');
  assert.equal(cart.find((c) => c.plu === '105')?.qty, 3);

  // 106 -> ENTER -> 2 -> ENTER (adds Qty 2)
  state = typeDigits(state, '106');
  res = machinePressEnter(state, PRODUCTS, cart);
  state = typeDigits(res.state, '2');
  res = machinePressEnter(state, PRODUCTS, cart);
  state = res.state;
  cart = applyTestEffect(cart, res.effect);
  assert.equal(state.stage, 'PRODUCT_CODE');
  assert.equal(cart.length, 3);
  assert.equal(cart.find((c) => c.plu === '106')?.qty, 2);
});

test('Machine Mode Scenarios 3, 4, 5, 6: DIRECT replace, PLUS add, MINUS subtract, and zero removal with no duplicates', () => {
  let state = INITIAL_MACHINE_STATE;
  let cart: CartItem[] = addProductToCart([], PRODUCTS[0], 3); // PLU 101 Dell Laptop, Qty 3

  // Scenario 3: Existing Qty 3 -> DIRECT 2 -> ENTER = Qty 2
  state = typeDigits(state, '101');
  let res = machinePressEnter(state, PRODUCTS, cart);
  state = typeDigits(res.state, '2');
  res = machinePressEnter(state, PRODUCTS, cart);
  state = res.state;
  cart = applyTestEffect(cart, res.effect);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].qty, 2);
  assert.equal(state.qtyOp, 'DIRECT');

  // Set back to 3, then Scenario 4: Existing Qty 3 -> PLUS 2 -> ENTER = Qty 5
  cart = updateCartItemQty(cart, PRODUCTS[0].id, 3);
  state = typeDigits(state, '101');
  res = machinePressEnter(state, PRODUCTS, cart);
  state = machineSetQtyOp(res.state, 'PLUS');
  state = typeDigits(state, '2');
  res = machinePressEnter(state, PRODUCTS, cart);
  state = res.state;
  cart = applyTestEffect(cart, res.effect);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].qty, 5);
  assert.equal(state.qtyOp, 'DIRECT');
  assert.equal(state.stage, 'PRODUCT_CODE');

  // Scenario 5: Existing Qty 5 -> MINUS 2 -> ENTER = Qty 3
  state = typeDigits(state, '101');
  res = machinePressEnter(state, PRODUCTS, cart);
  state = machineSetQtyOp(res.state, 'MINUS');
  state = typeDigits(state, '2');
  res = machinePressEnter(state, PRODUCTS, cart);
  state = res.state;
  cart = applyTestEffect(cart, res.effect);
  assert.equal(cart[0].qty, 3);

  // Scenario 6: Existing Qty 2 -> MINUS 2 -> ENTER = Remove item (and clamp never negative)
  cart = updateCartItemQty(cart, PRODUCTS[0].id, 2);
  state = typeDigits(state, '101');
  res = machinePressEnter(state, PRODUCTS, cart);
  state = machineSetQtyOp(res.state, 'MINUS');
  state = typeDigits(state, '2');
  res = machinePressEnter(state, PRODUCTS, cart);
  assert.equal(res.effect.type, 'REMOVE');
  cart = applyTestEffect(cart, res.effect);
  assert.equal(cart.length, 0);
  assert.equal(res.state.stage, 'PRODUCT_CODE');
  assert.equal(res.state.qtyOp, 'DIRECT');
});

test('Machine Mode Scenarios 7 & 8: invalid code shows Product Not Found; Backspace and Clear work cleanly', () => {
  let state = typeDigits(INITIAL_MACHINE_STATE, '999');
  const res = machinePressEnter(state, PRODUCTS, []);
  assert.equal(res.state.error, 'Product Not Found');
  assert.equal(res.state.stage, 'PRODUCT_CODE');
  assert.equal(res.state.codeInput, '999');

  // Backspace removes last digit and clears error
  state = machineBackspace(res.state);
  assert.equal(state.codeInput, '99');
  assert.equal(state.error, null);

  // Clear resets back to PRODUCT_CODE cleanly
  state = machineClear();
  assert.equal(state.stage, 'PRODUCT_CODE');
  assert.equal(state.codeInput, '');
  assert.equal(state.selectedProduct, null);
});

test('Admin Settings: multi-business template isolation, selective reset, and localStorage persistence', () => {
  const store = createDefaultAdminSettings();
  const bizIds = Object.keys(store.businesses);
  assert.equal(bizIds.length, 2);

  const bizA = store.businesses[bizIds[0]];
  const bizB = store.businesses[bizIds[1]];

  // Modify Biz A A4 and Thermal 80mm shop names
  const modifiedA = {
    ...bizA,
    templates: {
      ...bizA.templates,
      a4: { ...bizA.templates.a4, shopName: 'Custom A4 Shop' },
      thermal80: { ...bizA.templates.thermal80, shopName: 'Custom 80mm Shop' },
    },
  };

  // Reset only A4 -> A4 restores factory default while thermal80 stays custom
  const resetA4Only = resetBusinessTemplates(modifiedA, 'a4');
  assert.equal(resetA4Only.templates.a4.shopName, bizA.templates.a4.shopName);
  assert.equal(resetA4Only.templates.thermal80.shopName, 'Custom 80mm Shop');
  assert.notEqual(bizB.templates.a4.shopName, bizA.templates.a4.shopName);

  // Storage round-trip and malformed JSON resilience
  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };
  const updatedStore = {
    ...store,
    activeBusinessId: bizB.businessId,
    businesses: { ...store.businesses, [bizA.businessId]: resetA4Only },
  };
  saveAdminSettings(updatedStore, mockStorage);
  const reloaded = loadAdminSettings(mockStorage);
  assert.equal(reloaded.activeBusinessId, bizB.businessId);
  assert.equal(reloaded.businesses[bizA.businessId].templates.thermal80.shopName, 'Custom 80mm Shop');

  // Corrupted storage falls back cleanly to defaults
  const brokenStorage = { getItem: () => '{invalid-json' };
  const fallback = loadAdminSettings(brokenStorage);
  assert.equal(fallback.activeBusinessId, store.activeBusinessId);
});

test('Admin Settings: sample invoice preview uses accurate billing math and WhatsApp variables interpolate cleanly', () => {
  const sample = createSamplePreviewInvoice();
  assert.equal(sample.isSamplePreview, true);
  assert.equal(sample.items.length, 3);
  assert.ok(sample.summary.grandTotal > 0);
  assert.equal(
    sample.balanceDue,
    Math.max(0, sample.summary.grandTotal - sample.amountReceived),
  );

  const tpl = 'Hi {{customerName}}, Bill {{invoiceNumber}} Total {{total}} Paid {{paidAmount}} Bal {{balance}}';
  const rendered = renderWhatsAppMessage(tpl, sample, 'KS Electronics & Systems');
  assert.ok(rendered.includes('Aravind Traders'));
  assert.ok(rendered.includes('SAMPLE-2026-0108'));
  assert.ok(!rendered.includes('{{'));

  const url = buildWhatsAppShareUrl('+91 98407 61230', rendered);
  assert.ok(url.startsWith('https://wa.me/919840761230?text='));
});


