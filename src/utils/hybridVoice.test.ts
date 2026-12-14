import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CASH_BILL_CUSTOMER, INITIAL_CUSTOMERS } from '../data/catalog';
import {
  createInitialManagedProducts,
  createInitialStockMovements,
} from '../data/sampleModules';
import {
  createInitialHybridState,
  deriveHybridStatus,
  enqueueOfflineTransaction,
  generateOfflineInvoiceNumber,
  reconcileOfflineQueue,
  setHybridCondition,
} from './hybridLogic';
import { parseVoiceUtterance } from './voiceParser';

describe('Hybrid Architecture & Idempotent Sync Engine', () => {
  it('generates collision-proof device-scoped offline invoice numbers', () => {
    const pos2 = generateOfflineInvoiceNumber('POS2', 1);
    const tab3 = generateOfflineInvoiceNumber('TAB3', 1);
    const mob4 = generateOfflineInvoiceNumber('MOB4', 12);

    assert.equal(pos2, 'KS-OFF-POS2-0001');
    assert.equal(tab3, 'KS-OFF-TAB3-0001');
    assert.equal(mob4, 'KS-OFF-MOB4-0012');
    assert.notEqual(pos2, tab3);
  });

  it('derives all 7 honest UI statuses accurately without faking connection', () => {
    const initial = createInitialHybridState();
    assert.equal(deriveHybridStatus(initial), 'ONLINE');

    const lan = setHybridCondition(initial, 'LAN_ONLY');
    assert.equal(deriveHybridStatus(lan), 'LOCAL SERVER CONNECTED');

    const offline = setHybridCondition(initial, 'OFFLINE_INDEPENDENT');
    assert.equal(deriveHybridStatus(offline), 'OFFLINE');

    const syncing = { ...offline, isSyncing: true };
    assert.equal(deriveHybridStatus(syncing), 'SYNCING');

    const queued = enqueueOfflineTransaction(offline, {
      deviceId: 'KS-CTR-PC-02',
      deviceCode: 'POS2',
      deviceName: 'Billing Counter 2 (Windows POS)',
      type: 'Offline Invoice',
      customer: CASH_BILL_CUSTOMER,
      paymentMethod: 'Cash',
      amountTendered: 1450,
      grandTotal: 1450,
      createdAt: 'Today, 11:00 AM',
      items: [
        {
          productId: 'p-136',
          productName: 'Samsung 4GB RAM',
          qty: 1,
          rate: 1450,
          snapshotStockAtSale: 14,
        },
      ],
    }).nextState;
    assert.equal(deriveHybridStatus(queued), 'PENDING SYNC');

    const restored = setHybridCondition(queued, 'MAIN_PC_ONLINE');
    const synced = reconcileOfflineQueue({
      hybridState: restored,
      products: createInitialManagedProducts(),
      movements: createInitialStockMovements(),
      existingInvoiceNumbers: ['KS-2026-0001'],
    });
    assert.equal(deriveHybridStatus(synced.nextHybridState), 'SYNC COMPLETED');
  });

  it('refuses sync honestly when Main PC is unavailable (OFFLINE_INDEPENDENT)', () => {
    const offline = setHybridCondition(createInitialHybridState(), 'OFFLINE_INDEPENDENT');
    const queued = enqueueOfflineTransaction(offline, {
      deviceId: 'KS-TAB-03',
      deviceCode: 'TAB3',
      deviceName: 'Floor Sales Tablet',
      type: 'Offline Invoice',
      customer: CASH_BILL_CUSTOMER,
      paymentMethod: 'Cash',
      amountTendered: 450,
      grandTotal: 450,
      createdAt: 'Today, 11:05 AM',
      items: [
        {
          productId: 'p-105',
          productName: 'Wireless Mouse',
          qty: 1,
          rate: 450,
          snapshotStockAtSale: 30,
        },
      ],
    }).nextState;

    const products = createInitialManagedProducts();
    const movements = createInitialStockMovements();
    const res = reconcileOfflineQueue({
      hybridState: queued,
      products,
      movements,
      existingInvoiceNumbers: [],
    });

    assert.ok(res.blockedReason);
    assert.equal(res.processedCount, 0);
    assert.equal(deriveHybridStatus(res.nextHybridState), 'PENDING SYNC');
  });

  it('enforces idempotency — never processes the same transactionId twice', () => {
    const products = createInitialManagedProducts();
    const movements = createInitialStockMovements();
    const mouseBefore = products.find((p) => p.id === 'p-105')!.stock;

    const base = createInitialHybridState();
    const first = enqueueOfflineTransaction(
      base,
      {
        deviceId: 'KS-CTR-PC-02',
        deviceCode: 'POS2',
        deviceName: 'Billing Counter 2',
        type: 'Offline Invoice',
        customer: CASH_BILL_CUSTOMER,
        paymentMethod: 'UPI',
        amountTendered: 900,
        grandTotal: 900,
        createdAt: 'Today, 11:10 AM',
        items: [
          {
            productId: 'p-105',
            productName: 'Wireless Mouse',
            qty: 2,
            rate: 450,
            snapshotStockAtSale: mouseBefore,
          },
        ],
      },
      'KS-OFF-POS2-0001',
      'TXN-IDEMP-001',
    ).nextState;

    const pass1 = reconcileOfflineQueue({
      hybridState: first,
      products,
      movements,
      existingInvoiceNumbers: [],
    });
    assert.equal(pass1.processedCount, 1);
    assert.equal(pass1.skippedDuplicates, 0);
    assert.equal(pass1.nextProducts.find((p) => p.id === 'p-105')!.stock, mouseBefore - 2);

    const replay = enqueueOfflineTransaction(
      pass1.nextHybridState,
      {
        deviceId: 'KS-CTR-PC-02',
        deviceCode: 'POS2',
        deviceName: 'Billing Counter 2',
        type: 'Offline Invoice',
        customer: CASH_BILL_CUSTOMER,
        paymentMethod: 'UPI',
        amountTendered: 900,
        grandTotal: 900,
        createdAt: 'Today, 11:10 AM',
        items: [
          {
            productId: 'p-105',
            productName: 'Wireless Mouse',
            qty: 2,
            rate: 450,
            snapshotStockAtSale: mouseBefore,
          },
        ],
      },
      'KS-OFF-POS2-0001',
      'TXN-IDEMP-001',
    ).nextState;

    const pass2 = reconcileOfflineQueue({
      hybridState: replay,
      products: pass1.nextProducts,
      movements: pass1.nextMovements,
      existingInvoiceNumbers: [],
    });
    assert.equal(pass2.processedCount, 0);
    assert.equal(pass2.skippedDuplicates, 1);
    assert.equal(pass2.nextProducts.find((p) => p.id === 'p-105')!.stock, mouseBefore - 2);
  });

  it('preserves both sales and flags LAST_STOCK_OVERSOLD on simultaneous last-stock offline sales', () => {
    const products = createInitialManagedProducts();
    const movements = createInitialStockMovements();
    const hp = products.find((p) => p.id === 'p-107')!; // stock 3
    assert.equal(hp.stock, 3);

    let state = setHybridCondition(createInitialHybridState(), 'OFFLINE_INDEPENDENT');
    state = enqueueOfflineTransaction(state, {
      deviceId: 'KS-CTR-PC-02',
      deviceCode: 'POS2',
      deviceName: 'Counter 2',
      type: 'Offline Invoice',
      customer: INITIAL_CUSTOMERS[0],
      paymentMethod: 'Card',
      amountTendered: hp.price * 2,
      grandTotal: hp.price * 2,
      createdAt: 'Today, 11:15 AM',
      items: [
        {
          productId: hp.id,
          productName: hp.shortName,
          qty: 2,
          rate: hp.price,
          snapshotStockAtSale: 3,
        },
      ],
    }).nextState;
    state = enqueueOfflineTransaction(state, {
      deviceId: 'KS-MOB-04',
      deviceCode: 'MOB4',
      deviceName: 'Mobile 4',
      type: 'Offline Invoice',
      customer: INITIAL_CUSTOMERS[1],
      paymentMethod: 'UPI',
      amountTendered: hp.price * 2,
      grandTotal: hp.price * 2,
      createdAt: 'Today, 11:16 AM',
      items: [
        {
          productId: hp.id,
          productName: hp.shortName,
          qty: 2,
          rate: hp.price,
          snapshotStockAtSale: 3,
        },
      ],
    }).nextState;

    const restored = setHybridCondition(state, 'MAIN_PC_ONLINE');
    const reconciled = reconcileOfflineQueue({
      hybridState: restored,
      products,
      movements,
      existingInvoiceNumbers: [],
    });

    assert.equal(reconciled.processedCount, 2);
    assert.equal(reconciled.newConflicts.length, 1);
    assert.equal(reconciled.newConflicts[0].kind, 'LAST_STOCK_OVERSOLD');
    assert.equal(deriveHybridStatus(reconciled.nextHybridState), 'CONFLICT NEEDS REVIEW');
  });

  it('flags revoked device uploads and invoice collisions without deleting history', () => {
    const products = createInitialManagedProducts();
    const movements = createInitialStockMovements();

    let state = createInitialHybridState();
    state = {
      ...state,
      devices: state.devices.map((d) =>
        d.deviceId === 'KS-MOB-04' ? { ...d, authStatus: 'Revoked' } : d,
      ),
    };

    state = enqueueOfflineTransaction(state, {
      deviceId: 'KS-MOB-04',
      deviceCode: 'MOB4',
      deviceName: 'Express Mobile',
      type: 'Offline Invoice',
      customer: CASH_BILL_CUSTOMER,
      paymentMethod: 'Cash',
      amountTendered: 1450,
      grandTotal: 1450,
      createdAt: 'Today, 11:20 AM',
      items: [
        {
          productId: 'p-136',
          productName: 'Samsung 4GB RAM',
          qty: 1,
          rate: 1450,
          snapshotStockAtSale: 14,
        },
      ],
    }).nextState;

    state = enqueueOfflineTransaction(
      state,
      {
        deviceId: 'KS-TAB-03',
        deviceCode: 'TAB3',
        deviceName: 'Floor Tablet',
        type: 'Offline Invoice',
        customer: CASH_BILL_CUSTOMER,
        paymentMethod: 'UPI',
        amountTendered: 450,
        grandTotal: 450,
        createdAt: 'Today, 11:21 AM',
        items: [
          {
            productId: 'p-105',
            productName: 'Wireless Mouse',
            qty: 1,
            rate: 450,
            snapshotStockAtSale: 30,
          },
        ],
      },
      'KS-2026-0001',
    ).nextState;

    const reconciled = reconcileOfflineQueue({
      hybridState: state,
      products,
      movements,
      existingInvoiceNumbers: ['KS-2026-0001'],
    });

    const kinds = reconciled.newConflicts.map((c) => c.kind).sort();
    assert.deepEqual(kinds, ['DUPLICATE_INVOICE_COLLISION', 'UNAUTHORIZED_DEVICE_QUEUE']);
    assert.equal(deriveHybridStatus(reconciled.nextHybridState), 'CONFLICT NEEDS REVIEW');
  });
});

describe('Multilingual Voice Billing Parser (Tamil / English / Tanglish)', () => {
  const products = createInitialManagedProducts();

  it('parses Tanglish multi-item speech: "Samsung 4GB RAM rendu, CCTV three, mouse one"', () => {
    const res = parseVoiceUtterance({
      transcript: 'Samsung 4GB RAM rendu, CCTV three, mouse one',
      products,
      customers: INITIAL_CUSTOMERS,
    });
    assert.equal(res.commandType, 'ADD_ITEMS');
    assert.equal(res.requiresConfirmation, true);
    assert.equal(res.items.length, 3);

    assert.equal(res.items[0].status, 'matched');
    assert.equal(res.items[0].matchedProduct?.id, 'p-136');
    assert.equal(res.items[0].quantity, 2);

    assert.equal(res.items[1].status, 'ambiguous');
    assert.ok((res.items[1].candidateProducts ?? []).some((p) => p.id === 'p-102'));
    assert.ok((res.items[1].candidateProducts ?? []).length <= 5);
    assert.equal(res.items[1].quantity, 3);

    assert.equal(res.items[2].status, 'matched');
    assert.equal(res.items[2].matchedProduct?.id, 'p-112');
    assert.equal(res.items[2].quantity, 1);
  });

  it('parses English phrases "Dell laptop two" and "Add two keyboards"', () => {
    const res1 = parseVoiceUtterance({
      transcript: 'Dell laptop two',
      products,
      customers: INITIAL_CUSTOMERS,
    });
    assert.equal(res1.items[0].status, 'matched');
    assert.equal(res1.items[0].quantity, 2);
    assert.equal(res1.items[0].matchedProduct?.id, 'p-101');

    const res2 = parseVoiceUtterance({
      transcript: 'Add two keyboards',
      products,
      customers: INITIAL_CUSTOMERS,
    });
    assert.equal(res2.items[0].status, 'matched');
    assert.equal(res2.items[0].quantity, 2);
    assert.equal(res2.items[0].matchedProduct?.id, 'p-106');
  });

  it('parses Tamil Unicode quantity update: "இந்த product quantity மூன்று"', () => {
    const res = parseVoiceUtterance({
      transcript: 'இந்த product quantity மூன்று',
      products,
      customers: INITIAL_CUSTOMERS,
    });
    assert.equal(res.commandType, 'SET_ITEM_QTY');
    assert.equal(res.quantityDeltaOrValue, 3);
    assert.equal(res.requiresConfirmation, true);
  });

  it('flags ambiguous matches ("Monitor two") without guessing', () => {
    const res = parseVoiceUtterance({
      transcript: 'Monitor two',
      products,
      customers: INITIAL_CUSTOMERS,
    });
    assert.equal(res.commandType, 'ADD_ITEMS');
    assert.equal(res.items[0].status, 'ambiguous');
    assert.equal(res.items[0].quantity, 2);
    assert.ok((res.items[0].candidateProducts?.length ?? 0) >= 2);
  });

  it('flags unknown product ("Apple Watch two") and never creates a product', () => {
    const res = parseVoiceUtterance({
      transcript: 'Apple Watch two',
      products,
      customers: INITIAL_CUSTOMERS,
    });
    assert.equal(res.items[0].status, 'unknown');
    assert.equal(res.items[0].matchedProduct, undefined);
  });

  it('marks unclear quantity ("Dell laptop") as needs_qty rather than guessing silently', () => {
    const res = parseVoiceUtterance({
      transcript: 'Dell laptop',
      products,
      customers: INITIAL_CUSTOMERS,
    });
    assert.equal(res.items[0].status, 'needs_qty');
    assert.equal(res.items[0].quantity, null);
    assert.equal(res.items[0].matchedProduct?.id, 'p-101');
  });

  it('requires explicit confirmation for payment, hold, and removal commands', () => {
    const pay = parseVoiceUtterance({
      transcript: 'Open payment',
      products,
      customers: INITIAL_CUSTOMERS,
    });
    assert.equal(pay.commandType, 'OPEN_PAYMENT');
    assert.equal(pay.requiresConfirmation, true);

    const hold = parseVoiceUtterance({
      transcript: 'Hold bill',
      products,
      customers: INITIAL_CUSTOMERS,
    });
    assert.equal(hold.commandType, 'HOLD_BILL');
    assert.equal(hold.requiresConfirmation, true);

    const rem = parseVoiceUtterance({
      transcript: 'Remove last item',
      products,
      customers: INITIAL_CUSTOMERS,
    });
    assert.equal(rem.commandType, 'REMOVE_LAST_ITEM');
    assert.equal(rem.requiresConfirmation, true);

    const cust = parseVoiceUtterance({
      transcript: 'Customer Apex Tech',
      products,
      customers: INITIAL_CUSTOMERS,
    });
    assert.equal(cust.commandType, 'SEARCH_CUSTOMER');
    assert.ok((cust.matchedCustomers?.length ?? 0) >= 1);

    const total = parseVoiceUtterance({
      transcript: 'Show bill total',
      products,
      customers: INITIAL_CUSTOMERS,
    });
    assert.equal(total.commandType, 'SHOW_BILL_TOTAL');
  });
});
