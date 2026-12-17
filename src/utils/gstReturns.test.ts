import test from 'node:test';
import assert from 'node:assert/strict';
import { CompletedBill } from '../types/billing';
import { ManagedProduct, PurchaseBill } from '../types/inventory';
import {
  buildGstr1Report,
  buildGstr3bReport,
  formatFilingPeriodMmYyyy,
  generateGstr1Csv,
  generateGstr3bCsv,
  getMonthDateBounds,
} from './gstReturns';

function makeItem(params: {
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
    shortcutCode: 'IT',
    sku: `SKU-${params.id}`,
    barcode: '',
    name: params.name,
    shortName: params.name,
    tamilName: '',
    categoryId: 'electronics',
    price: 1000,
    taxRate: params.taxRate,
    unit: params.unit,
    stock: 50,
    trackStock: true,
    sellable: true,
    sellMode: 'direct',
    hsnCode: params.hsnCode,
    purchasePrice: 800,
    minStock: 2,
    brand: '',
    rackNumber: '',
    marginType: 'percent',
    marginValue: 25,
    gstMode: 'exclusive',
    description: '',
    status: 'active',
    createdAt: '2026-11-01',
    updatedAt: '2026-11-01',
  };
}

function makeBill(params: {
  businessId: string;
  invoiceNumber: string;
  date: string;
  customerGstin?: string;
  taxEnabled?: boolean;
  status?: CompletedBill['status'];
  lines: { item: ManagedProduct; rate: number; qty: number; taxRate?: number; unit?: string }[];
}): CompletedBill {
  const taxEnabled = params.taxEnabled ?? true;
  let taxableTotal = 0;
  let taxTotal = 0;
  const items = params.lines.map((l) => {
    const rt = taxEnabled ? (l.taxRate ?? l.item.taxRate) : 0;
    const tx = l.rate * l.qty;
    const tax = Number(((tx * rt) / 100).toFixed(2));
    taxableTotal += tx;
    taxTotal += tax;
    return {
      productId: l.item.id,
      plu: l.item.plu,
      shortcutCode: l.item.shortcutCode,
      sku: l.item.sku,
      barcode: '',
      name: l.item.name,
      shortName: l.item.shortName,
      unit: l.unit ?? l.item.unit,
      rate: l.rate,
      qty: l.qty,
      discountPercent: 0,
      taxRate: rt,
      categoryId: l.item.categoryId,
    };
  });

  return {
    id: `id-${params.invoiceNumber}`,
    businessId: params.businessId,
    invoiceNumber: params.invoiceNumber,
    createdAt: params.date,
    customer: {
      id: 'cust-1',
      name: params.customerGstin ? 'B2B Buyer' : 'Walk-in Buyer',
      phone: '9840012345',
      gstin: params.customerGstin,
      type: params.customerGstin ? 'Business' : 'Cash Bill',
    },
    items,
    summary: {
      itemCount: items.length,
      totalQty: items.reduce((s, x) => s + x.qty, 0),
      subtotal: taxableTotal,
      lineDiscountTotal: 0,
      billDiscountAmount: 0,
      taxableTotal,
      taxTotal,
      rawGrandTotal: taxableTotal + taxTotal,
      roundOff: 0,
      grandTotal: taxableTotal + taxTotal,
    },
    billDiscount: { type: 'percent', value: 0 },
    taxEnabled,
    paymentMethod: 'Cash',
    amountTendered: taxableTotal + taxTotal,
    changeDue: 0,
    note: '',
    modeUsed: 'normal',
    status: params.status ?? 'Confirmed',
  };
}

function makePurchase(params: {
  businessId: string;
  billNumber: string;
  date: string;
  vendorGstin: string;
  subtotal: number;
  gstTotal: number;
  status?: PurchaseBill['status'];
}): PurchaseBill {
  return {
    id: `pb-${params.billNumber}`,
    businessId: params.businessId,
    vendorId: 'v-1',
    vendorName: 'Supplier',
    vendorPhone: '9840099999',
    vendorGstin: params.vendorGstin,
    billNumber: params.billNumber,
    billDate: params.date,
    entryDate: params.date,
    dueDate: params.date,
    notes: '',
    source: 'Manual',
    pricingModeUsed: 'margin',
    lines: [],
    subtotal: params.subtotal,
    discountTotal: 0,
    gstTotal: params.gstTotal,
    otherCharges: 0,
    roundOff: 0,
    grandTotal: params.subtotal + params.gstTotal,
    payments: [],
    paidAmount: 0,
    balanceDue: params.subtotal + params.gstTotal,
    status: params.status ?? 'Confirmed',
    paymentStatus: 'Pending',
    auditHistory: [],
    createdAt: params.date,
    updatedAt: params.date,
  };
}

test('GSTR-1 and GSTR-3B remain separate outputs with period filtering and With-GST/Without-GST isolation', () => {
  assert.equal(formatFilingPeriodMmYyyy('2026-11'), '112026');
  assert.deepEqual(getMonthDateBounds('2026-11'), {
    fromDate: '2026-11-01',
    toDate: '2026-11-30',
  });

  const bizGst = 'biz-gst-1';
  const bizNonGst = 'biz-nongst-2';
  const supplierGstin = '33AABCK7740M1Z4';

  const router = makeItem({
    id: 'it-router',
    businessId: bizGst,
    name: 'WiFi Router',
    hsnCode: '8517',
    unit: 'pcs',
    taxRate: 18,
  });
  const counterItem = makeItem({
    id: 'it-rice',
    businessId: bizNonGst,
    name: 'Non-GST Counter Item',
    hsnCode: '1006',
    unit: 'kg',
    taxRate: 0,
  });

  const invoices: CompletedBill[] = [
    // Out of range (Oct) -> must be excluded for Nov
    makeBill({
      businessId: bizGst,
      invoiceNumber: 'INV-OCT-1',
      date: '2026-10-25',
      lines: [{ item: router, rate: 5000, qty: 1 }],
    }),
    // Valid Nov B2B
    makeBill({
      businessId: bizGst,
      invoiceNumber: 'INV-NOV-01',
      date: '2026-11-05',
      customerGstin: '33AAACT1111A1Z1',
      lines: [{ item: router, rate: 1000, qty: 2 }],
    }),
    // Cancelled Nov bill -> affects doc_issue cancel count only, not taxable/HSN
    makeBill({
      businessId: bizGst,
      invoiceNumber: 'INV-NOV-02',
      date: '2026-11-06',
      status: 'Cancelled',
      lines: [{ item: router, rate: 9999, qty: 1 }],
    }),
    // Sibling Without-GST business invoice -> must NEVER appear in GST business reports
    makeBill({
      businessId: bizNonGst,
      invoiceNumber: 'NG-NOV-01',
      date: '2026-11-10',
      taxEnabled: false,
      lines: [{ item: counterItem, rate: 750, qty: 4 }],
    }),
  ];

  const purchases: PurchaseBill[] = [
    makePurchase({
      businessId: bizGst,
      billNumber: 'PB-NOV-1',
      date: '2026-11-04',
      vendorGstin: '33AADCM4402P1Z1',
      subtotal: 1000,
      gstTotal: 180,
    }),
    makePurchase({
      businessId: bizNonGst,
      billNumber: 'PB-NG-1',
      date: '2026-11-04',
      vendorGstin: '33AADCM4402P1Z1',
      subtotal: 5000,
      gstTotal: 900,
    }),
  ];

  const gstr1 = buildGstr1Report({
    businessId: bizGst,
    businessName: 'KS Electronics',
    gstinOverride: supplierGstin,
    invoices,
    items: [router, counterItem],
    fromDate: '2026-11-01',
    toDate: '2026-11-30',
    filingPeriod: '112026',
  });

  const gstr3b = buildGstr3bReport({
    businessId: bizGst,
    businessName: 'KS Electronics',
    gstinOverride: supplierGstin,
    invoices,
    purchaseBills: purchases,
    items: [router, counterItem],
    fromDate: '2026-11-01',
    toDate: '2026-11-30',
    filingPeriod: '112026',
  });

  // Separate JSON shapes
  assert.equal('b2b' in gstr1.payload && 'hsn' in gstr1.payload && 'doc_issue' in gstr1.payload, true);
  assert.equal('sup_details' in gstr1.payload || 'itc_elg' in gstr1.payload, false);
  assert.equal('sup_details' in gstr3b.payload && 'itc_elg' in gstr3b.payload && 'tax_pmt' in gstr3b.payload, true);
  assert.equal('b2b' in gstr3b.payload || 'doc_issue' in gstr3b.payload, false);

  // Period & isolation verification
  assert.equal(gstr1.payload.fp, '112026');
  assert.equal(gstr1.summary.b2bInvoiceCount, 1);
  assert.equal(gstr1.summary.b2bTaxableTotal, 2000);
  assert.equal(gstr1.summary.issuedDocCount, 2);
  assert.equal(gstr1.summary.cancelledDocCount, 1);
  assert.equal(gstr1.summary.netDocCount, 1);

  assert.equal(gstr3b.payload.ret_period, '112026');
  assert.equal(gstr3b.summary.outwardTaxableValue, 2000); // Only INV-NOV-01, excludes Oct, Cancelled, & bizNonGst
  assert.equal(gstr3b.summary.itcTotal, 180); // Only PB-NOV-1, excludes bizNonGst

  // Separate CSV outputs never merge GSTR-1 and GSTR-3B
  const csv1 = generateGstr1Csv(gstr1);
  const csv3b = generateGstr3bCsv(gstr3b);
  assert.match(csv1, /GSTR-1 Return Export/);
  assert.doesNotMatch(csv1, /GSTR-3B/);
  assert.doesNotMatch(csv1, /NG-NOV-01/);
  assert.match(csv3b, /GSTR-3B Summary Export/);
  assert.doesNotMatch(csv3b, /DOC_ISSUE/);
});

test('GSTR-1 merges matching HSN + UQC + rate rows cleanly while keeping tax/invoice totals consistent', () => {
  const bizId = 'biz-hsn-merge';
  const mouse = makeItem({
    id: 'it-mouse',
    businessId: bizId,
    name: 'USB Mouse',
    hsnCode: '8471',
    unit: 'pcs',
    taxRate: 18,
  });
  const keyboard = makeItem({
    id: 'it-kb',
    businessId: bizId,
    name: 'Wired Keyboard',
    hsnCode: '8471',
    unit: 'pcs',
    taxRate: 18,
  });
  const cable = makeItem({
    id: 'it-cable',
    businessId: bizId,
    name: 'HDMI Cable',
    hsnCode: '8471',
    unit: 'nos', // different UQC -> must stay separate
    taxRate: 18,
  });
  const pouch = makeItem({
    id: 'it-pouch',
    businessId: bizId,
    name: 'Sleeve Pouch',
    hsnCode: '8471',
    unit: 'pcs',
    taxRate: 12, // different GST rate -> must stay separate
  });

  const invoices: CompletedBill[] = [
    makeBill({
      businessId: bizId,
      invoiceNumber: 'INV-01',
      date: '2026-11-10',
      lines: [
        { item: mouse, rate: 500, qty: 2 }, // 1000 @ 18% -> tax 180
        { item: keyboard, rate: 800, qty: 1 }, // 800 @ 18% -> tax 144
      ],
    }),
    makeBill({
      businessId: bizId,
      invoiceNumber: 'INV-02',
      date: '2026-11-12',
      lines: [
        { item: mouse, rate: 500, qty: 3 }, // 1500 @ 18% -> merges into same 8471|PCS-PIECES|18
        { item: cable, rate: 400, qty: 2 }, // 800 @ 18% NOS-NUMBERS
        { item: pouch, rate: 300, qty: 1 }, // 300 @ 12% PCS-PIECES
      ],
    }),
  ];

  const gstr1 = buildGstr1Report({
    businessId: bizId,
    businessName: 'Tech Point',
    gstinOverride: '33AABCK7740M1Z4',
    invoices,
    items: [mouse, keyboard, cable, pouch],
    fromDate: '2026-11-01',
    toDate: '2026-11-30',
  });

  // 8471|PCS-PIECES|18 merges mouse+keyboard+mouse across INV-01 & INV-02 -> qty 6, txval 3300, tax 594
  assert.equal(gstr1.payload.hsn.hsn_b2c.length, 3);
  const mergedRow = gstr1.payload.hsn.hsn_b2c.find(
    (r) => r.hsn_sc === '8471' && r.uqc === 'PCS-PIECES' && r.rt === 18,
  )!;
  assert.ok(mergedRow);
  assert.equal(mergedRow.qty, 6);
  assert.equal(mergedRow.txval, 3300);
  assert.equal(mergedRow.camt, 297);
  assert.equal(mergedRow.samt, 297);

  // HSN taxable sum equals B2CS taxable sum
  const hsnTaxableSum = gstr1.payload.hsn.hsn_b2c.reduce((s, r) => s + r.txval, 0);
  const hsnTaxSum = gstr1.payload.hsn.hsn_b2c.reduce((s, r) => s + r.iamt + r.camt + r.samt, 0);
  assert.equal(hsnTaxableSum, gstr1.summary.b2csTaxableTotal); // 3300 + 800 + 300 = 4400
  assert.equal(hsnTaxSum, gstr1.summary.totalOutputTax);
});

test('GSTR-3B outward taxable, intra/inter-state split, purchase ITC, and net tax payable calculation', () => {
  const bizId = 'biz-3b-math';
  const laptop = makeItem({
    id: 'it-lap',
    businessId: bizId,
    name: 'Laptop',
    hsnCode: '8471',
    unit: 'pcs',
    taxRate: 18,
  });

  const invoices: CompletedBill[] = [
    // Intra-state (33 -> 33): taxable 10000 -> CGST 900 + SGST 900
    makeBill({
      businessId: bizId,
      invoiceNumber: 'INV-INTRA',
      date: '2026-11-15',
      customerGstin: '33AAACT1111A1Z1',
      lines: [{ item: laptop, rate: 10000, qty: 1 }],
    }),
    // Inter-state (33 -> 29 Karnataka): taxable 5000 -> IGST 900
    makeBill({
      businessId: bizId,
      invoiceNumber: 'INV-INTER',
      date: '2026-11-16',
      customerGstin: '29AABCM1234E1Z5',
      lines: [{ item: laptop, rate: 5000, qty: 1 }],
    }),
    // Nil / Exempt supply: 2000 @ 0%
    makeBill({
      businessId: bizId,
      invoiceNumber: 'INV-NIL',
      date: '2026-11-18',
      taxEnabled: false,
      lines: [{ item: laptop, rate: 2000, qty: 1 }],
    }),
  ];

  const purchases: PurchaseBill[] = [
    // Intra-state purchase ITC: 1000 -> CGST 500 + SGST 500
    makePurchase({
      businessId: bizId,
      billNumber: 'PB-1',
      date: '2026-11-10',
      vendorGstin: '33AABCV1111A1Z1',
      subtotal: 5555,
      gstTotal: 1000,
    }),
    // Inter-state purchase ITC exceeding outward IGST: IGST 1200 (excess credit 300)
    makePurchase({
      businessId: bizId,
      billNumber: 'PB-2',
      date: '2026-11-11',
      vendorGstin: '27AABCV2222B1Z2',
      subtotal: 6667,
      gstTotal: 1200,
    }),
  ];

  const rep = buildGstr3bReport({
    businessId: bizId,
    businessName: 'KS Main GST',
    gstinOverride: '33AABCK7740M1Z4',
    invoices,
    purchaseBills: purchases,
    items: [laptop],
    fromDate: '2026-11-01',
    toDate: '2026-11-30',
  });

  // Outward: taxable 15000, nil/exempt 2000, IGST 900, CGST 900, SGST 900 (total 2700)
  assert.equal(rep.payload.sup_details.osup_det.txval, 15000);
  assert.equal(rep.payload.sup_details.osup_nil_exmp.txval, 2000);
  assert.equal(rep.payload.tax_pmt.outwardTax.iamt, 900);
  assert.equal(rep.payload.tax_pmt.outwardTax.camt, 900);
  assert.equal(rep.payload.tax_pmt.outwardTax.samt, 900);
  assert.equal(rep.payload.tax_pmt.outwardTax.total, 2700);

  // ITC: IGST 1200, CGST 500, SGST 500 (total 2200)
  assert.equal(rep.payload.tax_pmt.itcAvailable.iamt, 1200);
  assert.equal(rep.payload.tax_pmt.itcAvailable.camt, 500);
  assert.equal(rep.payload.tax_pmt.itcAvailable.samt, 500);
  assert.equal(rep.payload.tax_pmt.itcAvailable.total, 2200);

  // Net Payable: IGST max(0, 900 - 1200) = 0, CGST 400, SGST 400 => 800; Excess IGST credit = 300
  assert.equal(rep.payload.tax_pmt.netPayable.iamt, 0);
  assert.equal(rep.payload.tax_pmt.netPayable.camt, 400);
  assert.equal(rep.payload.tax_pmt.netPayable.samt, 400);
  assert.equal(rep.payload.tax_pmt.netPayable.total, 800);
  assert.equal(rep.payload.tax_pmt.excessItcCredit.iamt, 300);
});
