import test from 'node:test';
import assert from 'node:assert/strict';
import { CompletedBill } from '../types/billing';
import { CustomerRecord, VendorRecord } from '../types/directory';
import { ManagedProduct, PurchaseBill } from '../types/inventory';
import { isTallyExportAllowed } from './shopGating';
import { buildTallyPrimeXml, escapeTallyXml } from './tallyXml';

function makeProduct(params: {
  id: string;
  businessId: string;
  name: string;
  hsnCode: string;
  unit: string;
  taxRate: number;
}): ManagedProduct {
  return {
    id: params.id,
    businessId: params.businessId,
    plu: '1',
    shortcutCode: 'P1',
    sku: `SKU-${params.id}`,
    barcode: '',
    name: params.name,
    shortName: params.name,
    tamilName: '',
    categoryId: 'electronics',
    price: 1000,
    taxRate: params.taxRate,
    unit: params.unit,
    stock: 25,
    trackStock: true,
    sellable: true,
    sellMode: 'direct',
    hsnCode: params.hsnCode,
    purchasePrice: 700,
    minStock: 2,
    brand: '',
    rackNumber: '',
    marginType: 'percent',
    marginValue: 25,
    gstMode: 'exclusive',
    description: '',
    status: 'active',
    createdAt: '2026-12-01',
    updatedAt: '2026-12-01',
  };
}

function makeCustomer(businessId: string, id: string, name: string, gstin?: string): CustomerRecord {
  return {
    id,
    businessId,
    role: 'customer',
    name,
    phone: '9840011223',
    gstin,
    openingBalance: 0,
    status: 'active',
    customerType: gstin ? 'Business' : 'Retail',
    creditLimit: 5000,
    preferredLanguage: 'English',
    whatsappOptIn: true,
    createdAt: '2026-12-01',
    createdBy: 'Admin',
    updatedAt: '2026-12-01',
    updatedBy: 'Admin',
  };
}

function makeVendor(businessId: string, id: string, name: string, gstin?: string): VendorRecord {
  return {
    id,
    businessId,
    role: 'vendor',
    name,
    phone: '9840044556',
    gstin,
    openingBalance: 0,
    status: 'active',
    vendorType: gstin ? 'GST' : 'Non-GST',
    creditPeriodDays: 15,
    createdAt: '2026-12-01',
    createdBy: 'Admin',
    updatedAt: '2026-12-01',
    updatedBy: 'Admin',
  };
}

function makeSale(params: {
  id: string;
  businessId: string;
  invoiceNumber: string;
  date: string;
  customerName: string;
  customerGstin?: string;
  item: ManagedProduct;
  rate: number;
  qty: number;
  taxEnabled?: boolean;
  status?: CompletedBill['status'];
  reissuedFrom?: string;
  reissuedTo?: string;
  cancellationReason?: string;
}): CompletedBill {
  const taxEnabled = params.taxEnabled ?? true;
  const rt = taxEnabled ? params.item.taxRate : 0;
  const tx = params.rate * params.qty;
  const tax = Number(((tx * rt) / 100).toFixed(2));
  const grandTotal = Number((tx + tax).toFixed(2));

  return {
    id: params.id,
    businessId: params.businessId,
    invoiceNumber: params.invoiceNumber,
    createdAt: params.date,
    customer: {
      id: `c-${params.id}`,
      name: params.customerName,
      phone: '9840011223',
      gstin: params.customerGstin,
      type: params.customerGstin ? 'Business' : 'Retail',
    },
    items: [
      {
        productId: params.item.id,
        plu: params.item.plu,
        shortcutCode: params.item.shortcutCode,
        sku: params.item.sku,
        barcode: '',
        name: params.item.name,
        shortName: params.item.shortName,
        unit: params.item.unit,
        rate: params.rate,
        qty: params.qty,
        discountPercent: 0,
        taxRate: rt,
        categoryId: params.item.categoryId,
      },
    ],
    summary: {
      itemCount: 1,
      totalQty: params.qty,
      subtotal: tx,
      lineDiscountTotal: 0,
      billDiscountAmount: 0,
      taxableTotal: tx,
      taxTotal: tax,
      rawGrandTotal: grandTotal,
      roundOff: 0,
      grandTotal,
    },
    billDiscount: { type: 'percent', value: 0 },
    taxEnabled,
    paymentMethod: 'Credit',
    amountTendered: 0,
    changeDue: 0,
    note: '',
    modeUsed: 'normal',
    status: params.status ?? 'Confirmed',
    reissuedFromInvoiceNumber: params.reissuedFrom,
    reissuedToInvoiceNumber: params.reissuedTo,
    cancellationReason: params.cancellationReason,
  };
}

function makePurchase(params: {
  id: string;
  businessId: string;
  billNumber: string;
  date: string;
  vendorName: string;
  vendorGstin: string;
  item: ManagedProduct;
  rate: number;
  qty: number;
  status?: PurchaseBill['status'];
}): PurchaseBill {
  const tx = params.rate * params.qty;
  const tax = Number(((tx * params.item.taxRate) / 100).toFixed(2));
  const grandTotal = Number((tx + tax).toFixed(2));

  return {
    id: params.id,
    businessId: params.businessId,
    vendorId: `v-${params.id}`,
    vendorName: params.vendorName,
    vendorPhone: '9840099999',
    vendorGstin: params.vendorGstin,
    billNumber: params.billNumber,
    billDate: params.date,
    entryDate: params.date,
    dueDate: params.date,
    notes: 'Stock refill & warranty',
    source: 'Manual',
    pricingModeUsed: 'margin',
    lines: [
      {
        id: `pl-${params.id}`,
        productId: params.item.id,
        itemName: params.item.name,
        barcode: '',
        hsnCode: params.item.hsnCode || '',
        qty: params.qty,
        unit: params.item.unit,
        purchaseRate: params.rate,
        discountType: 'amount',
        discountValue: 0,
        gstRate: params.item.taxRate,
        taxInclusive: false,
        taxableAmount: tx,
        gstAmount: tax,
        lineTotal: grandTotal,
        setPricingNow: false,
        pendingSalePrice: false,
        pendingRack: false,
        pendingStockPutAway: false,
        rackNumber: '',
        putAwayLocation: '',
      },
    ],
    subtotal: tx,
    discountTotal: 0,
    gstTotal: tax,
    otherCharges: 0,
    roundOff: 0,
    grandTotal,
    payments: [],
    paidAmount: 0,
    balanceDue: grandTotal,
    status: params.status ?? 'Confirmed',
    paymentStatus: 'Pending',
    auditHistory: [],
    createdAt: params.date,
    updatedAt: params.date,
  };
}

test('Tally Prime XML enforces strict business-name isolation (With-GST vs Without-GST)', () => {
  const bizGst = 'biz-gst-1';
  const bizNonGst = 'biz-nongst-2';

  const gstItem = makeProduct({
    id: 'i-gst',
    businessId: bizGst,
    name: 'GST Router',
    hsnCode: '8517',
    unit: 'pcs',
    taxRate: 18,
  });
  const nonGstItem = makeProduct({
    id: 'i-nongst',
    businessId: bizNonGst,
    name: 'Non-GST Notebook',
    hsnCode: '4820',
    unit: 'nos',
    taxRate: 0,
  });

  const sharedCustomers = [
    makeCustomer(bizGst, 'c-gst', 'Apex GST Buyer', '33AAACT1111A1Z1'),
    makeCustomer(bizNonGst, 'c-ng', 'Cash Counter Buyer'),
  ];
  const sharedVendors = [
    makeVendor(bizGst, 'v-gst', 'NetGear India', '29AABCM1234E1Z5'),
    makeVendor(bizNonGst, 'v-ng', 'Paper Mill Local'),
  ];
  const sharedInvoices = [
    makeSale({
      id: 'inv-gst',
      businessId: bizGst,
      invoiceNumber: 'GST-101',
      date: '2026-12-10',
      customerName: 'Apex GST Buyer',
      customerGstin: '33AAACT1111A1Z1',
      item: gstItem,
      rate: 1000,
      qty: 2,
    }),
    makeSale({
      id: 'inv-ng',
      businessId: bizNonGst,
      invoiceNumber: 'NG-201',
      date: '2026-12-10',
      customerName: 'Cash Counter Buyer',
      item: nonGstItem,
      rate: 100,
      qty: 5,
      taxEnabled: false,
    }),
  ];
  const sharedPurchases = [
    makePurchase({
      id: 'pb-gst',
      businessId: bizGst,
      billNumber: 'PUR-GST-1',
      date: '2026-12-08',
      vendorName: 'NetGear India',
      vendorGstin: '29AABCM1234E1Z5',
      item: gstItem,
      rate: 700,
      qty: 4,
    }),
    makePurchase({
      id: 'pb-ng',
      businessId: bizNonGst,
      billNumber: 'PUR-NG-1',
      date: '2026-12-08',
      vendorName: 'Paper Mill Local',
      vendorGstin: '',
      item: nonGstItem,
      rate: 50,
      qty: 10,
    }),
  ];

  // With-GST export contains zero Without-GST records
  const gstResult = buildTallyPrimeXml({
    businessId: bizGst,
    businessName: 'KS Electronics GST',
    gstType: 'with_gst',
    gstinOverride: '33AABCK7740M1Z4',
    items: [gstItem, nonGstItem],
    customers: sharedCustomers,
    vendors: sharedVendors,
    invoices: sharedInvoices,
    purchaseBills: sharedPurchases,
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
  });
  assert.equal(gstResult.summary.salesVoucherCount, 1);
  assert.equal(gstResult.summary.purchaseVoucherCount, 1);
  assert.match(gstResult.xml, /GST-101/);
  assert.match(gstResult.xml, /PUR-GST-1/);
  assert.doesNotMatch(gstResult.xml, /NG-201/);
  assert.doesNotMatch(gstResult.xml, /PUR-NG-1/);
  assert.doesNotMatch(gstResult.xml, /Non-GST Notebook/);

  // Without-GST export contains zero GST records and strips GST tax ledgers
  const nonGstResult = buildTallyPrimeXml({
    businessId: bizNonGst,
    businessName: 'KS Retail Non-GST',
    gstType: 'without_gst',
    items: [gstItem, nonGstItem],
    customers: sharedCustomers,
    vendors: sharedVendors,
    invoices: sharedInvoices,
    purchaseBills: sharedPurchases,
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
  });
  assert.equal(nonGstResult.summary.salesVoucherCount, 1);
  assert.equal(nonGstResult.summary.purchaseVoucherCount, 1);
  assert.equal(nonGstResult.summary.taxLedgerCount, 0);
  assert.match(nonGstResult.xml, /NG-201/);
  assert.match(nonGstResult.xml, /PUR-NG-1/);
  assert.doesNotMatch(nonGstResult.xml, /GST-101/);
  assert.doesNotMatch(nonGstResult.xml, /<LEDGER NAME="CGST"/);
});

test('Tally Prime XML generates balanced Sales & Purchase vouchers, HSN/UQC masters, and escapes special XML characters', () => {
  assert.equal(
    escapeTallyXml(`A & B <Corp> "One" 'Two'`),
    'A &amp; B &lt;Corp&gt; &quot;One&quot; &apos;Two&apos;',
  );

  const bizId = 'biz-xml-1';
  const itemSpecial = makeProduct({
    id: 'it-sp',
    businessId: bizId,
    name: `Mouse & Pad <Pro> "5"`,
    hsnCode: '8471',
    unit: 'pcs',
    taxRate: 18,
  });

  const customerSpecial = makeCustomer(
    bizId,
    'c-sp',
    `Ravi & Sons <Main> "A"`,
    '33AAACT1111A1Z1',
  );
  const vendorSpecial = makeVendor(
    bizId,
    'v-sp',
    `Metro & Co <Inter> 'West'`,
    '27AABCM1234E1Z5',
  );

  const sales = [
    makeSale({
      id: 's1',
      businessId: bizId,
      invoiceNumber: 'KS-2026-001',
      date: '2026-12-12',
      customerName: customerSpecial.name,
      customerGstin: customerSpecial.gstin,
      item: itemSpecial,
      rate: 1000,
      qty: 1,
    }),
  ];

  const purchases = [
    makePurchase({
      id: 'p1',
      businessId: bizId,
      billNumber: 'PB & 01',
      date: '2026-12-11',
      vendorName: vendorSpecial.name,
      vendorGstin: vendorSpecial.gstin!,
      item: itemSpecial,
      rate: 700,
      qty: 2,
    }),
  ];

  const res = buildTallyPrimeXml({
    businessId: bizId,
    businessName: `KS & Co <Main>`,
    gstType: 'with_gst',
    gstinOverride: '33AABCK7740M1Z4',
    items: [itemSpecial],
    customers: [customerSpecial],
    vendors: [vendorSpecial],
    invoices: sales,
    purchaseBills: purchases,
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
  });

  assert.match(res.xml, /<SVCURRENTCOMPANY>KS &amp; Co &lt;Main&gt;<\/SVCURRENTCOMPANY>/);
  assert.match(res.xml, /Ravi &amp; Sons &lt;Main&gt; &quot;A&quot;/);
  assert.match(res.xml, /Metro &amp; Co &lt;Inter&gt; &apos;West&apos;/);
  assert.match(res.xml, /Mouse &amp; Pad &lt;Pro&gt; &quot;5&quot;/);
  assert.match(res.xml, /<HSNCODE>8471<\/HSNCODE>/);
  assert.match(res.xml, /<BASEUNITS>PCS-PIECES<\/BASEUNITS>/);

  // Sales intra-state: Debit -1180.00, Sales Credit 1000.00, CGST 90.00, SGST 90.00
  assert.match(res.xml, /<AMOUNT>-1180\.00<\/AMOUNT>/);
  assert.match(res.xml, /<AMOUNT>90\.00<\/AMOUNT>/);

  // Purchase inter-state (33 vs 27): Vendor Credit 1652.00, Purchase Debit -1400.00, IGST Debit -252.00
  assert.match(res.xml, /<AMOUNT>1652\.00<\/AMOUNT>/);
  assert.match(res.xml, /<AMOUNT>-1400\.00<\/AMOUNT>/);
  assert.match(res.xml, /<AMOUNT>-252\.00<\/AMOUNT>/);
});

test('Cancelled & reissued bills never duplicate in Tally XML, and Tally add-on/role gating blocks Cashier/unassigned stores', () => {
  const bizId = 'biz-cancel-1';
  const item = makeProduct({
    id: 'it-1',
    businessId: bizId,
    name: 'Router',
    hsnCode: '8517',
    unit: 'pcs',
    taxRate: 18,
  });

  const invoices: CompletedBill[] = [
    makeSale({
      id: 'b-old',
      businessId: bizId,
      invoiceNumber: 'INV-101',
      date: '2026-12-10',
      customerName: 'Ramesh',
      item,
      rate: 1000,
      qty: 1,
      status: 'Cancelled',
      reissuedTo: 'INV-102',
      cancellationReason: 'Wrong rate',
    }),
    makeSale({
      id: 'b-new',
      businessId: bizId,
      invoiceNumber: 'INV-102',
      date: '2026-12-10',
      customerName: 'Ramesh',
      item,
      rate: 1200,
      qty: 1,
      status: 'Confirmed',
      reissuedFrom: 'INV-101',
    }),
  ];

  // Default: cancelled INV-101 is excluded completely; only INV-102 is emitted
  const defaultRes = buildTallyPrimeXml({
    businessId: bizId,
    businessName: 'KS Main',
    gstType: 'with_gst',
    gstinOverride: '29AABCK7740M1Z4',
    items: [item],
    customers: [],
    vendors: [],
    invoices,
    purchaseBills: [],
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
  });
  assert.equal(defaultRes.summary.salesVoucherCount, 1);
  assert.equal(defaultRes.summary.cancelledExcludedCount, 1);
  assert.match(defaultRes.xml, /<VOUCHERNUMBER>INV-102<\/VOUCHERNUMBER>/);
  assert.doesNotMatch(defaultRes.xml, /<VOUCHERNUMBER>INV-101<\/VOUCHERNUMBER>/);

  // Explicit Tally cancelled audit mode: INV-101 is marked ISCANCELLED with distinct suffix
  const markedRes = buildTallyPrimeXml({
    businessId: bizId,
    businessName: 'KS Main',
    gstType: 'with_gst',
    gstinOverride: '29AABCK7740M1Z4',
    items: [item],
    customers: [],
    vendors: [],
    invoices,
    purchaseBills: [],
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    includeCancelledAsTallyCancelled: true,
  });
  assert.equal(markedRes.summary.cancelledMarkedCount, 1);
  assert.match(markedRes.xml, /<ISCANCELLED>Yes<\/ISCANCELLED>/);
  assert.match(markedRes.xml, /<VOUCHERNUMBER>INV-101-CANCELLED<\/VOUCHERNUMBER>/);

  // Role & Add-on gating
  assert.equal(isTallyExportAllowed('admin', ['tally_export']), true);
  assert.equal(isTallyExportAllowed('admin', ['inventory_stock']), false);
  assert.equal(isTallyExportAllowed('cashier', ['tally_export']), false);
  assert.equal(isTallyExportAllowed('owner', ['tally_export']), false);
});

test('Tally Prime XML enforces shop GSTIN state code and uses per-business Tally Ledger Mapping in masters & vouchers', () => {
  const bizId = 'biz-tally-map';
  const item = makeProduct({
    id: 'it-m1',
    businessId: bizId,
    name: 'Monitor 24',
    hsnCode: '8528',
    unit: 'pcs',
    taxRate: 18,
  });
  const sale = makeSale({
    id: 's-m1',
    businessId: bizId,
    invoiceNumber: 'T-001',
    date: '2026-12-15',
    customerName: 'Cash Bill',
    item,
    rate: 1000,
    qty: 1,
  });
  sale.paymentMethod = 'Cash';
  sale.summary.billDiscountAmount = 50;
  sale.summary.grandTotal = 1130.5;
  sale.summary.taxTotal = 171;

  // Missing GSTIN on With-GST business throws (no '33' fallback)
  assert.throws(
    () =>
      buildTallyPrimeXml({
        businessId: bizId,
        businessName: 'Custom Tally Biz',
        gstType: 'with_gst',
        gstinOverride: '',
        items: [item],
        customers: [],
        vendors: [],
        invoices: [sale],
        purchaseBills: [],
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
      }),
    /Shop GSTIN is missing or invalid/i,
  );

  // Custom ledger mapping appears in both Masters and Vouchers
  const customRes = buildTallyPrimeXml({
    businessId: bizId,
    businessName: 'Custom Tally Biz',
    gstType: 'with_gst',
    gstinOverride: '29AABCK7740M1Z4',
    ledgerMapping: {
      sales: 'Local GST Sales',
      purchase: 'Local GST Purchases',
      cgst: 'Output CGST 9%',
      sgst: 'Output SGST 9%',
      igst: 'Output IGST',
      roundOff: 'Rounding Diff',
      discount: 'Trade Discount',
      cash: 'Counter Cash Box',
      bank: 'HDFC Current A/c',
    },
    items: [item],
    customers: [],
    vendors: [],
    invoices: [sale],
    purchaseBills: [],
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
  });

  assert.match(customRes.xml, /<LEDGER NAME="Counter Cash Box" ACTION="Create">/);
  assert.match(customRes.xml, /<LEDGER NAME="HDFC Current A\/c" ACTION="Create">/);
  assert.match(customRes.xml, /<LEDGER NAME="Local GST Sales" ACTION="Create">/);
  assert.match(customRes.xml, /<LEDGER NAME="Output CGST 9%" ACTION="Create">/);
  assert.match(customRes.xml, /<LEDGER NAME="Trade Discount" ACTION="Create">/);
  assert.match(customRes.xml, /<LEDGER NAME="Rounding Diff" ACTION="Create">/);
  assert.match(customRes.xml, /<LEDGERNAME>Counter Cash Box<\/LEDGERNAME>/);
  assert.match(customRes.xml, /<LEDGERNAME>Local GST Sales<\/LEDGERNAME>/);
  assert.match(customRes.xml, /<LEDGERNAME>Output CGST 9%<\/LEDGERNAME>/);
  assert.match(customRes.xml, /<LEDGERNAME>Trade Discount<\/LEDGERNAME>/);
  assert.match(customRes.xml, /<LEDGERNAME>Rounding Diff<\/LEDGERNAME>/);
});
