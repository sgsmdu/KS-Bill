import test from 'node:test';
import assert from 'node:assert/strict';
import { CartItem, Product } from '../types/billing';
import {
  computeCartQtyPreview,
  createInitialNormalFlowState,
  evaluateOutOfStockPolicy,
  isDecimalUnit,
  parseAndValidateNormalQty,
  parseNormalSearchInput,
  rankNormalBillingProducts,
  reduceNormalQtyKey,
  reduceNormalSearchKey,
} from './normalBillingSearch';

const TEST_PRODUCTS: Product[] = [
  {
    id: 'p-dell-mouse',
    plu: '101',
    sku: 'DL-MS-01',
    barcode: '8901001001',
    shortcutCode: 'DM',
    name: 'Dell Wireless Optical Mouse',
    shortName: 'Dell Mouse',
    tamilName: 'டெல் வயர்லெஸ் மவுஸ்',
    aliases: ['wireless mouse', 'dell optical'],
    categoryId: 'accessories',
    price: 750,
    taxRate: 18,
    unit: 'Nos',
    stock: 5,
    trackStock: true,
    sellable: true,
    sellMode: 'direct',
  },
  {
    id: 'p-dell-laptop',
    plu: '102',
    sku: 'DL-LP-02',
    barcode: '8901001002',
    shortcutCode: 'DL',
    name: 'Dell Latitude 3440 Laptop',
    shortName: 'Dell Laptop',
    tamilName: 'டெல் லேப்டாப்',
    aliases: ['dell i5'],
    categoryId: 'laptops',
    price: 54000,
    taxRate: 18,
    unit: 'Nos',
    stock: 2,
    trackStock: true,
    sellable: true,
    sellMode: 'direct',
  },
  {
    id: 'p-basmati',
    plu: '201',
    sku: 'GR-RC-01',
    barcode: '8902002001',
    shortcutCode: 'BR',
    name: 'Basmati Rice Premium',
    shortName: 'Basmati Rice',
    tamilName: 'பாஸ்மதி அரிசி',
    aliases: ['biryani rice', 'arisi'],
    categoryId: 'grocery',
    price: 120,
    taxRate: 5,
    unit: 'kg',
    stock: 10,
    trackStock: true,
    sellable: true,
    sellMode: 'direct',
  },
  {
    id: 'p-service',
    plu: '301',
    sku: 'SRV-01',
    barcode: '',
    shortcutCode: 'OS',
    name: 'OS Installation Service',
    shortName: 'OS Install',
    tamilName: 'ஓஎஸ் நிறுவல்',
    aliases: ['windows install'],
    categoryId: 'services',
    price: 500,
    taxRate: 18,
    unit: 'Job',
    stock: 0,
    trackStock: false,
    sellable: true,
    sellMode: 'service',
  },
];

test('Empty search returns NOTHING; ranks exact > prefix > contains > fuzzy across shortcut #, English, Tamil, alias, barcode', () => {
  // Focusing empty box must return empty array
  assert.deepEqual(rankNormalBillingProducts(TEST_PRODUCTS, ''), []);
  assert.deepEqual(rankNormalBillingProducts(TEST_PRODUCTS, '   '), []);

  // Exact PLU match ranks first
  const pluMatches = rankNormalBillingProducts(TEST_PRODUCTS, '101');
  assert.equal(pluMatches[0].product.id, 'p-dell-mouse');
  assert.equal(pluMatches[0].tier, 'exact');

  // Tamil name match
  const tamilMatches = rankNormalBillingProducts(TEST_PRODUCTS, 'பாஸ்மதி');
  assert.equal(tamilMatches[0].product.id, 'p-basmati');
  assert.equal(tamilMatches[0].tier, 'prefix');

  // Alias match
  const aliasMatches = rankNormalBillingProducts(TEST_PRODUCTS, 'biryani rice');
  assert.equal(aliasMatches[0].product.id, 'p-basmati');
  assert.equal(aliasMatches[0].tier, 'exact');

  // Fuzzy typo match ("basmti" -> "basmati")
  const fuzzyMatches = rankNormalBillingProducts(TEST_PRODUCTS, 'basmti');
  assert.equal(fuzzyMatches[0].product.id, 'p-basmati');
  assert.equal(fuzzyMatches[0].tier, 'fuzzy');

  // Exact > Prefix > Contains ordering
  const customList: Product[] = [
    { ...TEST_PRODUCTS[0], id: 'contains', name: 'Super Dell Pad', shortName: 'Super Dell', plu: '901', shortcutCode: 'SD', aliases: [] },
    { ...TEST_PRODUCTS[0], id: 'prefix', name: 'Dell Charger', shortName: 'Dell Chg', plu: '902', shortcutCode: 'DC', aliases: [] },
    { ...TEST_PRODUCTS[0], id: 'exact', name: 'Dell', shortName: 'Dell', plu: '903', shortcutCode: 'DELL', aliases: [] },
  ];
  const ranked = rankNormalBillingProducts(customList, 'dell');
  assert.deepEqual(
    ranked.map((r) => r.product.id),
    ['exact', 'prefix', 'contains'],
  );
  assert.deepEqual(
    ranked.map((r) => r.tier),
    ['exact', 'prefix', 'contains'],
  );
});

test('Keyboard-only workflow: type -> ArrowDown -> Enter -> default Qty 1 Enter -> clear & return focus; Esc navigation', () => {
  const cart: CartItem[] = [];
  let state = createInitialNormalFlowState();

  // Type "dell"
  state = { ...state, query: 'dell', activeFocus: 'search' };
  const matches = rankNormalBillingProducts(TEST_PRODUCTS, 'dell');
  assert.equal(matches.length, 2);

  // ArrowDown moves highlight from 0 to 1
  state = reduceNormalSearchKey({
    state,
    key: 'ArrowDown',
    products: TEST_PRODUCTS,
    cart,
    instantExactAdd: false,
    outOfStockBehavior: 'block',
  }).state;
  assert.equal(state.highlightedIndex, 1);

  // Enter selects highlighted product and focuses Qty with default "1"
  const afterSelect = reduceNormalSearchKey({
    state,
    key: 'Enter',
    products: TEST_PRODUCTS,
    cart,
    instantExactAdd: false,
    outOfStockBehavior: 'block',
  });
  state = afterSelect.state;
  assert.equal(afterSelect.commit, undefined);
  assert.equal(state.activeFocus, 'qty');
  assert.equal(state.qtyInput, '1');
  assert.equal(state.selectedProduct?.id, matches[1].product.id);

  // Esc from Qty returns to Search WITHOUT clearing search text
  state = reduceNormalQtyKey({
    state,
    key: 'Escape',
    cart,
    outOfStockBehavior: 'block',
  }).state;
  assert.equal(state.activeFocus, 'search');
  assert.equal(state.selectedProduct, null);
  assert.equal(state.query, 'dell');

  // ArrowUp returns highlight to 0, Enter selects item 0, Enter on default Qty adds 1 & clears search
  state = reduceNormalSearchKey({
    state,
    key: 'ArrowUp',
    products: TEST_PRODUCTS,
    cart,
    instantExactAdd: false,
    outOfStockBehavior: 'block',
  }).state;
  assert.equal(state.highlightedIndex, 0);

  state = reduceNormalSearchKey({
    state,
    key: 'Enter',
    products: TEST_PRODUCTS,
    cart,
    instantExactAdd: false,
    outOfStockBehavior: 'block',
  }).state;

  const commitRes = reduceNormalQtyKey({
    state,
    key: 'Enter',
    cart,
    outOfStockBehavior: 'block',
  });
  assert.equal(commitRes.commit?.kind, 'add');
  assert.equal(commitRes.commit?.qty, 1);
  assert.equal(commitRes.commit?.product.id, matches[0].product.id);
  assert.equal(commitRes.state.query, '');
  assert.equal(commitRes.state.activeFocus, 'search');

  // Esc from Search clears search text
  const cleared = reduceNormalSearchKey({
    state: { ...createInitialNormalFlowState(), query: 'mouse' },
    key: 'Escape',
    products: TEST_PRODUCTS,
    cart,
    instantExactAdd: false,
    outOfStockBehavior: 'block',
  });
  assert.equal(cleared.state.query, '');
});

test('Supports "3*dell" prefix, in-cart ADD vs Set exact quantity, decimal weight units only, instant exact add, and out-of-stock rules', () => {
  // 1) Parse "3*dell" and "2.5*rice"
  const p1 = parseNormalSearchInput('3*dell');
  assert.equal(p1.qtyPrefix, 3);
  assert.equal(p1.searchTerm, 'dell');

  const p2 = parseNormalSearchInput('2.5*rice');
  assert.equal(p2.qtyPrefix, 2.5);
  assert.equal(p2.searchTerm, 'rice');

  // 2) Decimal validation: allowed for kg, rejected for Nos
  assert.equal(isDecimalUnit('kg'), true);
  assert.equal(isDecimalUnit('Nos'), false);
  assert.equal(parseAndValidateNormalQty('1.5', 'kg').valid, true);
  assert.equal(parseAndValidateNormalQty('1.5', 'Nos').valid, false);

  // 3) In-cart delta preview: "In cart 2 → will be 5" vs Set exact quantity
  const addPreview = computeCartQtyPreview(2, 3, 'add');
  assert.equal(addPreview.resultingQty, 5);
  assert.match(addPreview.previewText || '', /In cart 2.*will be 5/);

  const setPreview = computeCartQtyPreview(2, 3, 'set');
  assert.equal(setPreview.resultingQty, 3);
  assert.match(setPreview.previewText || '', /In cart 2.*will be 3/);

  // 4) Full keyboard flow with "3*dell" when Dell Mouse already has 2 in cart
  const cartWith2: CartItem[] = [
    {
      productId: 'p-dell-mouse',
      plu: '101',
      sku: 'DL-MS-01',
      shortcutCode: 'DM',
      barcode: '8901001001',
      categoryId: 'accessories',
      name: 'Dell Wireless Optical Mouse',
      shortName: 'Dell Mouse',
      qty: 2,
      rate: 750,
      discountPercent: 0,
      taxRate: 18,
      unit: 'Nos',
    },
  ];

  let st = { ...createInitialNormalFlowState(), query: '3*101' };
  st = reduceNormalSearchKey({
    state: st,
    key: 'Enter',
    products: TEST_PRODUCTS,
    cart: cartWith2,
    instantExactAdd: false,
    outOfStockBehavior: 'block',
  }).state;
  assert.equal(st.selectedProduct?.id, 'p-dell-mouse');
  assert.equal(st.qtyInput, '3');

  // 2 + 3 = 5 <= stock 5 -> allowed
  const added = reduceNormalQtyKey({
    state: st,
    key: 'Enter',
    cart: cartWith2,
    outOfStockBehavior: 'block',
  });
  assert.equal(added.commit?.kind, 'add');
  assert.equal(added.commit?.qty, 3);

  // Switch to Set exact quantity = 4
  const setRes = reduceNormalQtyKey({
    state: { ...st, qtyInput: '4', qtyMode: 'set' },
    key: 'Enter',
    cart: cartWith2,
    outOfStockBehavior: 'block',
  });
  assert.equal(setRes.commit?.kind, 'set');
  assert.equal(setRes.commit?.qty, 4);

  // 5) Optional instant exact barcode / shortcut-number add
  const instantRes = reduceNormalSearchKey({
    state: { ...createInitialNormalFlowState(), query: '8901001001' },
    key: 'Enter',
    products: TEST_PRODUCTS,
    cart: [],
    instantExactAdd: true,
    outOfStockBehavior: 'block',
  });
  assert.equal(instantRes.commit?.kind, 'add');
  assert.equal(instantRes.commit?.product.id, 'p-dell-mouse');
  assert.equal(instantRes.commit?.qty, 1);
  assert.equal(instantRes.state.query, '');
  assert.equal(instantRes.state.activeFocus, 'search');

  // 6) Out-of-stock policy: block vs warn vs allow (and service item always allowed)
  const laptop = TEST_PRODUCTS[1]; // stock 2
  const blocked = evaluateOutOfStockPolicy({ product: laptop, resultingCartQty: 3, behavior: 'block' });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.blockReason);

  const warned = evaluateOutOfStockPolicy({ product: laptop, resultingCartQty: 3, behavior: 'warn' });
  assert.equal(warned.allowed, true);
  assert.ok(warned.warning);

  const allowed = evaluateOutOfStockPolicy({ product: laptop, resultingCartQty: 3, behavior: 'allow' });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.warning, undefined);

  const service = TEST_PRODUCTS[3]; // stock 0, trackStock: false
  const serviceAllowed = evaluateOutOfStockPolicy({ product: service, resultingCartQty: 5, behavior: 'block' });
  assert.equal(serviceAllowed.allowed, true);
});
