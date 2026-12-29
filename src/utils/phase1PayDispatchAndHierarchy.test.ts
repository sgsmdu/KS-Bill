import assert from 'node:assert/strict';
import test from 'node:test';
import { StorageLike } from '../services/platformStore';
import { createDefaultKotBucket } from '../services/kotStore';
import { BusinessInvoiceConfig } from '../types/adminSettings';
import { CompletedBill } from '../types/billing';
import { StoreRecord } from '../types/platform';
import { createDefaultAdminSettings } from './adminSettings';
import {
  loadDirectPrintPrefs,
  resolveCounterPrinterName,
  saveDirectPrintPrefs,
  triggerDirectPrint,
} from './directPrint';
import {
  authenticateKotLocalStaff,
  createKotLocalStaffAccount,
  resolveEmailLinkedSubAccountPrompt,
  resolveFourAccountHierarchy,
} from './kotScheduler';
import { applySplitQuickAmount, computeSplitPaymentState } from './paymentSplit';
import { resolvePostPayDispatchPlan } from './postPayDispatch';
import { computeShiftHandoverSummary } from './shiftHandover';

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, val) => {
      map.set(key, val);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function makeStore(overrides: Partial<StoreRecord> = {}): StoreRecord {
  return {
    id: 'store-hotel-1',
    companyName: 'Royal Spice Hotel',
    ownerGroupId: 'grp-hotel-1',
    ownerName: 'Chef Owner',
    ownerEmail: 'owner@royalspice.com',
    ownerPhone: '9876543210',
    shopType: 'Restaurant',
    fieldPack: 'Restaurant / Hotel',
    presetType: 'restaurant',
    businessUnits: [
      {
        slot: 1,
        businessId: 'biz-gst',
        name: 'Royal Spice AC',
        gstType: 'with_gst',
        gstin: '33AAA1111A1Z5',
      },
      {
        slot: 2,
        businessId: 'biz-nogst',
        name: 'Royal Spice Parcel',
        gstType: 'without_gst',
      },
    ],
    enabledAddons: ['kot_scheduler'],
    addOns: [],
    allowedBillingModes: ['normal', 'scan', 'touch', 'machine'],
    templateSelection: {
      format: 'thermal80',
      language: 'en',
      sharePdfStyle: 'thermal',
    },
    extraUserLimit: 2,
    extraBusinessLimit: 0,
    users: [
      {
        id: 'u-adm',
        name: 'Store Manager',
        email: 'admin@royalspice.com',
        role: 'admin',
        businessAccess: 'both',
        isExtraAddon: false,
        active: true,
      },
      {
        id: 'u-csh',
        name: 'Front Cashier',
        email: 'cashier@royalspice.com',
        role: 'cashier',
        businessAccess: 'both',
        isExtraAddon: false,
        active: true,
      },
    ],
    licence: {
      mode: 'yearly',
      startDate: '2026-01-01',
      endDate: '2099-12-31',
      noExpiry: false,
      amountInr: 3000,
      suspended: false,
      history: [],
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('Split payment live balance calculation, Half/Fill helpers, and finalize blocking', () => {
  const partial = computeSplitPaymentState({
    total: 500,
    cashInput: '200',
    upiInput: '150',
    extraInput: '0',
  });
  assert.equal(partial.totalEntered, 350);
  assert.equal(partial.remainingBalance, 150);
  assert.equal(partial.changeDue, 0);
  assert.equal(partial.canFinalize, false);

  const halfed = applySplitQuickAmount({
    total: 500,
    cash: 0,
    upi: 0,
    extra: 0,
    field: 'cash',
    mode: 'half',
  });
  assert.equal(halfed.cash, 250);

  const filled = applySplitQuickAmount({
    total: 500,
    cash: halfed.cash,
    upi: 100,
    extra: 0,
    field: 'extra',
    mode: 'fill',
  });
  assert.equal(filled.extra, 150);

  const settled = computeSplitPaymentState({
    total: 500,
    cashInput: filled.cash,
    upiInput: filled.upi,
    extraInput: filled.extra,
  });
  assert.equal(settled.remainingBalance, 0);
  assert.equal(settled.canFinalize, true);
  assert.deepEqual(settled.breakdown, { cash: 250, upi: 100, extra: 150 });
});

test('Post-Pay Dispatch matrix executes exact Done / Print / Kitchen / Kitchen+Print rules', () => {
  const doneOnly = resolvePostPayDispatchPlan('done_no_print', { kotEnabled: true });
  assert.deepEqual(doneOnly, {
    action: 'done_no_print',
    recordPaymentOnly: true,
    counterPrint: false,
    kitchenSend: false,
    kitchenPrint: false,
  });

  const counterOnly = resolvePostPayDispatchPlan('print', { kotEnabled: true });
  assert.deepEqual(counterOnly, {
    action: 'print',
    recordPaymentOnly: false,
    counterPrint: true,
    kitchenSend: false,
    kitchenPrint: false,
  });

  const kitchenDisplay = resolvePostPayDispatchPlan('kitchen', { kotEnabled: true });
  assert.deepEqual(kitchenDisplay, {
    action: 'kitchen',
    recordPaymentOnly: false,
    counterPrint: true,
    kitchenSend: true,
    kitchenPrint: false,
  });

  const kitchenAndPrint = resolvePostPayDispatchPlan('kitchen_and_print', { kotEnabled: true });
  assert.deepEqual(kitchenAndPrint, {
    action: 'kitchen_and_print',
    recordPaymentOnly: false,
    counterPrint: true,
    kitchenSend: true,
    kitchenPrint: true,
  });

  const retailFallback = resolvePostPayDispatchPlan('kitchen_and_print', { kotEnabled: false });
  assert.equal(retailFallback.kitchenSend, false);
  assert.equal(retailFallback.kitchenPrint, false);
  assert.equal(retailFallback.counterPrint, true);
});

test('Direct Print bypasses preview via silent transport, falls back safely, and blocks unmapped printer', () => {
  const unmapped = triggerDirectPrint({
    target: 'counter',
    printerName: '',
    content: 'Bill #1',
  });
  assert.equal(unmapped.ok, false);
  assert.match(unmapped.error ?? '', /not mapped/i);

  let silentTarget = '';
  const silentOk = triggerDirectPrint({
    target: 'counter',
    printerName: 'Epson TM-T82 Counter',
    content: 'Bill #101',
    directPrintEnabled: true,
    transport: {
      printSilent: ({ printerName }) => {
        silentTarget = printerName;
        return true;
      },
    },
  });
  assert.equal(silentOk.ok, true);
  assert.equal(silentOk.bypassedPreview, true);
  assert.equal(silentTarget, 'Epson TM-T82 Counter');

  let browserCalled = false;
  const fallbackOk = triggerDirectPrint({
    target: 'kitchen_station',
    printerName: 'Tandoor Printer',
    content: 'KOT #5',
    directPrintEnabled: true,
    transport: {
      printSilent: () => {
        throw new Error('spooler busy');
      },
      browserPrint: () => {
        browserCalled = true;
      },
    },
  });
  assert.equal(fallbackOk.ok, true);
  assert.equal(fallbackOk.bypassedPreview, false);
  assert.equal(browserCalled, true);

  const mem = makeMemoryStorage();
  const baseCfg = Object.values(createDefaultAdminSettings().businesses)[0];
  const cfg: BusinessInvoiceConfig = {
    ...baseCfg,
    printer: {
      ...baseCfg.printer,
      counterPrinterName: 'POS-80 Counter',
      directPrintEnabled: true,
    },
  };
  assert.equal(resolveCounterPrinterName(cfg), 'POS-80 Counter');
  saveDirectPrintPrefs(
    'biz-gst',
    {
      businessId: 'biz-gst',
      counterPrinterName: 'POS-80 Counter',
      directPrintEnabled: true,
      stationPrinters: { Main: 'Hot Range Printer' },
    },
    mem,
  );
  const loaded = loadDirectPrintPrefs('biz-gst', cfg, undefined, mem);
  assert.equal(loaded.counterPrinterName, 'POS-80 Counter');
  assert.equal(loaded.stationPrinters.Main, 'Hot Range Printer');
});

test('4-Account Hierarchy scopes KOT Common Mail to Servants and Kitchen Mail to Station Masters', () => {
  const store = makeStore();
  let bucketGst = createDefaultKotBucket('biz-gst');
  bucketGst = {
    ...bucketGst,
    settings: {
      ...bucketGst.settings,
      kotCommonEmail: 'servants@royalspice.com',
      kitchenMailEmail: 'kitchen@royalspice.com',
    },
  };

  const s1 = createKotLocalStaffAccount(
    bucketGst,
    {
      name: 'Servant Raju',
      username: 'raju',
      pinOrPassword: '1234',
      role: 'table_servant',
      linkedShopEmail: 'servants@royalspice.com',
      servantBillingStyle: 'touch',
    },
    'Admin',
  );
  assert.equal(s1.ok, true);
  bucketGst = s1.bucket;

  const k1 = createKotLocalStaffAccount(
    bucketGst,
    {
      name: 'Chef Kumar',
      username: 'kumar',
      pinOrPassword: '5678',
      role: 'kitchen_master',
      linkedShopEmail: 'kitchen@royalspice.com',
      assignedStation: 'Main',
      assignedDisplayIds: ['disp-main'],
    },
    'Admin',
  );
  assert.equal(k1.ok, true);
  bucketGst = k1.bucket;

  let bucketNoGst = createDefaultKotBucket('biz-nogst');
  bucketNoGst = {
    ...bucketNoGst,
    settings: {
      ...bucketNoGst.settings,
      kotCommonEmail: 'servants@royalspice.com',
    },
  };
  bucketNoGst = createKotLocalStaffAccount(
    bucketNoGst,
    {
      name: 'Servant Raju',
      username: 'raju',
      pinOrPassword: '1234',
      role: 'table_servant',
      linkedShopEmail: 'servants@royalspice.com',
    },
    'Admin',
  ).bucket;

  const promptCommon = resolveEmailLinkedSubAccountPrompt({
    store,
    shopEmail: 'servants@royalspice.com',
    bucket: bucketGst,
  });
  assert.equal(promptCommon.shouldPrompt, true);
  assert.deepEqual(
    promptCommon.accounts.map((a) => a.username),
    ['raju'],
  );

  const promptKitchen = resolveEmailLinkedSubAccountPrompt({
    store,
    shopEmail: 'kitchen@royalspice.com',
    bucket: bucketGst,
  });
  assert.equal(promptKitchen.shouldPrompt, true);
  assert.deepEqual(
    promptKitchen.accounts.map((a) => a.username),
    ['kumar'],
  );

  const authScoped = authenticateKotLocalStaff({
    stores: [store],
    bucketsByBusinessId: { 'biz-gst': bucketGst, 'biz-nogst': bucketNoGst },
    preferredBusinessId: 'biz-nogst',
    identifier: 'raju',
    pinOrPassword: '1234',
    shopEmail: 'servants@royalspice.com',
  });
  assert.equal(authScoped.ok, true);
  assert.equal(authScoped.businessId, 'biz-nogst');

  const wrongGroupAuth = authenticateKotLocalStaff({
    stores: [store],
    bucketsByBusinessId: { 'biz-gst': bucketGst },
    preferredBusinessId: 'biz-gst',
    identifier: 'kumar',
    pinOrPassword: '5678',
    shopEmail: 'servants@royalspice.com',
  });
  assert.equal(wrongGroupAuth.ok, false);

  const expiredStore = makeStore({
    licence: {
      mode: 'yearly',
      startDate: '2020-01-01',
      endDate: '2021-01-01',
      noExpiry: false,
      amountInr: 3000,
      suspended: false,
      history: [],
    },
  });
  const expiredAuth = authenticateKotLocalStaff({
    stores: [expiredStore],
    bucketsByBusinessId: { 'biz-gst': bucketGst },
    preferredBusinessId: 'biz-gst',
    identifier: 'raju',
    pinOrPassword: '1234',
    shopEmail: 'servants@royalspice.com',
  });
  assert.equal(expiredAuth.ok, false);
  assert.equal(expiredAuth.blockedReason, 'licence_expired');

  const hierarchy = resolveFourAccountHierarchy(store, bucketGst);
  assert.equal(hierarchy.admins.length, 1);
  assert.equal(hierarchy.cashiers.length, 1);
  assert.equal(hierarchy.kotCommon.email, 'servants@royalspice.com');
  assert.equal(hierarchy.kotCommon.servants.length, 1);
  assert.equal(hierarchy.kitchenMail.email, 'kitchen@royalspice.com');
  assert.deepEqual(hierarchy.kitchenMail.stationBindings.Main, ['Chef Kumar']);
});

test('Shift handover credits splitBreakdown.cash into expectedDrawerCash cleanly', () => {
  const bill: CompletedBill = {
    id: 'b-split-1',
    businessId: 'biz-gst',
    invoiceNumber: 'INV-101',
    createdAt: '2026-12-29T10:00:00.000Z',
    customer: { id: 'c1', name: 'Walk-in', phone: '', type: 'Cash Bill' },
    items: [],
    summary: {
      itemCount: 1,
      totalQty: 1,
      subtotal: 500,
      lineDiscountTotal: 0,
      billDiscountAmount: 0,
      taxableTotal: 500,
      taxTotal: 0,
      rawGrandTotal: 500,
      roundOff: 0,
      grandTotal: 500,
    },
    billDiscount: { type: 'flat', value: 0 },
    taxEnabled: false,
    paymentMethod: 'Split',
    amountTendered: 500,
    splitBreakdown: { cash: 200, upi: 300, extra: 0 },
    changeDue: 0,
    note: '',
    modeUsed: 'touch',
    status: 'Confirmed',
  };

  const summary = computeShiftHandoverSummary({
    businessId: 'biz-gst',
    businessName: 'Royal Spice AC',
    openingCash: 1000,
    shiftStartIso: '2026-12-29T00:00:00.000Z',
    bills: [bill],
  });
  assert.equal(summary.paymentSplit.Split, 500);
  assert.equal(summary.expectedDrawerCash, 1200);
});
