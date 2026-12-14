import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_CUSTOMERS } from '../data/catalog';
import { createInitialManagedProducts } from '../data/sampleModules';
import { Product } from '../types/billing';
import {
  IVoiceFallbackProvider,
  parseVoiceUtterance,
  parseVoiceWithOptionalFallback,
  splitMultiItemClauses,
} from './voiceParser';

const EXTENDED_PRODUCTS: Product[] = [
  ...createInitialManagedProducts(),
  {
    id: 'p-sam-ram-8',
    businessId: 'biz-ks-electronics',
    plu: '202',
    shortcutCode: 'SR8',
    sku: 'RAM-SAM-8G',
    barcode: '',
    name: 'Samsung 8GB DDR4 RAM',
    shortName: 'Samsung 8GB RAM',
    tamilName: 'சாம்சங் 8GB ரேம்',
    categoryId: 'accessories',
    price: 2650,
    taxRate: 18,
    unit: 'Nos',
    stock: 9,
    aliases: ['8gb ram'],
  },
  {
    id: 'p-cctv-bullet',
    businessId: 'biz-ks-electronics',
    plu: '203',
    shortcutCode: 'CB',
    sku: 'CCT-BLT',
    barcode: '',
    name: 'Hikvision 2MP Bullet CCTV Camera',
    shortName: 'Bullet CCTV',
    tamilName: 'புல்லட் சிசிடிவி',
    categoryId: 'cctv',
    price: 2200,
    taxRate: 18,
    unit: 'Nos',
    stock: 15,
  },
  {
    id: 'p-printer-hp',
    businessId: 'biz-ks-electronics',
    plu: '204',
    shortcutCode: 'HP',
    sku: 'PRT-HP108',
    barcode: '',
    name: 'HP LaserJet 108a Printer',
    shortName: 'HP Printer',
    tamilName: 'எச்பி பிரிண்டர்',
    categoryId: 'printer',
    price: 11800,
    taxRate: 18,
    unit: 'Nos',
    stock: 4,
  },
];

test('Splits multi-item utterances WITHOUT commas while preserving specs like 4gb', () => {
  assert.deepEqual(splitMultiItemClauses('samsung 4gb ram 2 cctv 3'), [
    'samsung 4gb ram 2',
    'cctv 3',
  ]);
  assert.deepEqual(splitMultiItemClauses('laptop 2 cctv 3'), ['laptop 2', 'cctv 3']);
  assert.deepEqual(splitMultiItemClauses('2 laptop 3 cctv'), ['2 laptop', '3 cctv']);
  assert.deepEqual(splitMultiItemClauses('router rendu keyboard moonu'), [
    'router rendu',
    'keyboard moonu',
  ]);
  assert.deepEqual(splitMultiItemClauses('mouse 2 pinne keyboard 3 matrum router 1'), [
    'mouse 2',
    'keyboard 3',
    'router 1',
  ]);
});

test('Parses "samsung 4gb ram 2 cctv 3": matches 4GB RAM specifically, marks generic CCTV ambiguous', () => {
  const res = parseVoiceUtterance({
    transcript: 'samsung 4gb ram 2 cctv 3',
    products: EXTENDED_PRODUCTS,
    customers: INITIAL_CUSTOMERS,
  });
  assert.equal(res.commandType, 'ADD_ITEMS');
  assert.equal(res.items.length, 2);

  // Item 1: Samsung 4GB RAM (spec "4gb" preserved, NOT stripped as qty!)
  assert.equal(res.items[0].status, 'matched');
  assert.equal(res.items[0].matchedProduct?.id, 'p-136');
  assert.equal(res.items[0].quantity, 2);

  // Item 2: generic "cctv" matches multiple CCTV products -> MUST be ambiguous (never auto-pick!)
  assert.equal(res.items[1].status, 'ambiguous');
  assert.equal(res.items[1].quantity, 3);
  const cctvCandidates = res.items[1].candidateProducts ?? [];
  assert.ok(cctvCandidates.length >= 2);
  assert.ok(cctvCandidates.length <= 5);
});

test('Parses "laptop 2 cctv 3" and "2 laptop 3 cctv" accurately without auto-picking ambiguous items', () => {
  const res1 = parseVoiceUtterance({
    transcript: 'laptop 2 cctv 3',
    products: EXTENDED_PRODUCTS,
    customers: INITIAL_CUSTOMERS,
  });
  assert.equal(res1.items.length, 2);
  assert.equal(res1.items[0].quantity, 2);
  assert.equal(res1.items[1].quantity, 3);
  assert.equal(res1.items[1].status, 'ambiguous');

  const res2 = parseVoiceUtterance({
    transcript: '2 laptop 3 cctv',
    products: EXTENDED_PRODUCTS,
    customers: INITIAL_CUSTOMERS,
  });
  assert.equal(res2.items.length, 2);
  assert.equal(res2.items[0].quantity, 2);
  assert.equal(res2.items[1].quantity, 3);
  assert.equal(res2.items[1].status, 'ambiguous');
});

test('Parses Tanglish and Tamil number words ("router rendu keyboard moonu", "oru printer")', () => {
  const res1 = parseVoiceUtterance({
    transcript: 'router rendu keyboard moonu',
    products: EXTENDED_PRODUCTS,
    customers: INITIAL_CUSTOMERS,
  });
  assert.equal(res1.items.length, 2);
  assert.equal(res1.items[0].quantity, 2);
  assert.equal(res1.items[1].quantity, 3);
  const routerList = res1.items[0].matchedProduct
    ? [res1.items[0].matchedProduct]
    : (res1.items[0].candidateProducts ?? []);
  assert.ok(routerList.some((p) => p.name.toLowerCase().includes('router')));

  const res2 = parseVoiceUtterance({
    transcript: 'oru printer',
    products: EXTENDED_PRODUCTS,
    customers: INITIAL_CUSTOMERS,
  });
  assert.equal(res2.items.length, 1);
  assert.equal(res2.items[0].quantity, 1);
  const printerList = res2.items[0].matchedProduct
    ? [res2.items[0].matchedProduct]
    : (res2.items[0].candidateProducts ?? []);
  assert.ok(printerList.some((p) => p.name.toLowerCase().includes('printer')));

  // Tamil script number words
  const resTa = parseVoiceUtterance({
    transcript: 'டெல் லேப்டாப் இரண்டு',
    products: EXTENDED_PRODUCTS,
    customers: INITIAL_CUSTOMERS,
  });
  assert.equal(resTa.items.length, 1);
  assert.equal(resTa.items[0].quantity, 2);
});

test('Fuzzy Levenshtein typo matching and unknown items return unknown status', () => {
  const fuzzy = parseVoiceUtterance({
    transcript: 'samsng 4gb ram 2',
    products: EXTENDED_PRODUCTS,
    customers: INITIAL_CUSTOMERS,
  });
  assert.equal(fuzzy.items.length, 1);
  assert.equal(fuzzy.items[0].status, 'matched');
  assert.equal(fuzzy.items[0].matchedProduct?.id, 'p-136');
  assert.equal(fuzzy.items[0].quantity, 2);

  const unknown = parseVoiceUtterance({
    transcript: 'xyzzyplugh 4',
    products: EXTENDED_PRODUCTS,
    customers: INITIAL_CUSTOMERS,
  });
  assert.equal(unknown.items[0].status, 'unknown');
  assert.equal(unknown.items[0].quantity, 4);
});

test('Optional Gemini voice fallback is OFF by default and only invokes provider when explicitly enabled', async () => {
  let providerCalled = false;
  const mockFallback: IVoiceFallbackProvider = {
    id: 'mock-fallback',
    async parseToItemPhrases() {
      providerCalled = true;
      return [{ query: 'Samsung 4GB RAM', quantity: 2 }];
    },
  };

  // OFF by default -> never calls provider
  await parseVoiceWithOptionalFallback({
    transcript: 'some complex unknown phrase',
    products: EXTENDED_PRODUCTS,
    customers: INITIAL_CUSTOMERS,
    fallbackEnabled: false,
    fallbackProvider: mockFallback,
  });
  assert.equal(providerCalled, false);

  // Explicitly ON + unresolved local items -> invokes provider and maps through local catalog safely
  const withFallback = await parseVoiceWithOptionalFallback({
    transcript: 'some complex unknown phrase',
    products: EXTENDED_PRODUCTS,
    customers: INITIAL_CUSTOMERS,
    fallbackEnabled: true,
    fallbackProvider: mockFallback,
  });
  assert.equal(providerCalled, true);
  assert.equal(withFallback.items[0].matchedProduct?.id, 'p-136');
  assert.equal(withFallback.items[0].quantity, 2);
});
