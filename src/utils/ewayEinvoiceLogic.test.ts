import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultEwayEinvoiceBucket,
  loadEwayEinvoiceBucket,
  saveEwayEinvoiceBucket,
} from '../services/ewayEinvoiceStore';
import { StorageLike } from '../services/platformStore';
import { CompletedBill } from '../types/billing';
import { ManagedProduct } from '../types/inventory';
import {
  buildEInvoiceExport,
  buildEwayBillExport,
  generateEInvoiceCsv,
  generateEInvoiceExcelXml,
  generateEwayBillCsv,
  generateEwayBillExcelXml,
  isEinvoiceApplicableForBusiness,
  upsertInvoiceComplianceMeta,
  validateEwayEinvoiceDraft,
} from './ewayEinvoiceLogic';

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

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

const SUPPLIER_TN_GSTIN = '33AABCS1429B1Z5';
const BUYER_TN_GSTIN = '33AACCM9988D1Z2';
const BUYER_KA_GSTIN = '29AAACK1234F1Z9';

test('E-Way Bill & E-Invoice: strict business-name isolation between With-GST and Without-GST', () => {
  const storage = makeMemoryStorage();
  const itemGst = makeProduct({
    id: 'p-gst',
    businessId: 'biz_gst',
    name: 'Servo Stabilizer',
    hsnCode: '85044090',
    unit: 'PCS',
    taxRate: 18,
  });
  const itemNonGst = makeProduct({
    id: 'p-non',
    businessId: 'biz_nogst',
    name: 'Cotton Bag',
    hsnCode: '63052000',
    unit: 'NOS',
    taxRate: 0,
  });

  const invGst = makeSale({
    id: 'b1',
    businessId: 'biz_gst',
    invoiceNumber: 'GST-2026-101',
    date: '2026-12-10T10:00:00.000Z',
    customerName: 'Apex Traders',
    customerGstin: BUYER_TN_GSTIN,
    item: itemGst,
    rate: 10000,
    qty: 6,
    taxEnabled: true,
  });
  const invNonGst = makeSale({
    id: 'b2',
    businessId: 'biz_nogst',
    invoiceNumber: 'CASH-2026-501',
    date: '2026-12-10T11:00:00.000Z',
    customerName: 'Local Cash Shop',
    item: itemNonGst,
    rate: 500,
    qty: 4,
    taxEnabled: false,
  });

  let gstBucket = createDefaultEwayEinvoiceBucket('biz_gst');
  gstBucket = upsertInvoiceComplianceMeta(gstBucket, {
    invoiceNumber: 'GST-2026-101',
    docType: 'INV',
    transportMode: 'Road',
    vehicleNo: 'TN09XY4321',
    transporterId: '33AAACT1111A1Z1',
    transporterName: 'Southern Freight',
    distanceKm: 42,
    irn: '',
    ackNo: '',
    ackDate: '',
    qrPayload: '',
  });
  saveEwayEinvoiceBucket('biz_gst', gstBucket, storage);

  const loadedGst = loadEwayEinvoiceBucket('biz_gst', storage);
  const loadedNoGst = loadEwayEinvoiceBucket('biz_nogst', storage);
  assert.ok(loadedGst.metaByInvoiceNumber['GST-2026-101']);
  assert.equal(Object.keys(loadedNoGst.metaByInvoiceNumber).length, 0);

  const ewayRes = buildEwayBillExport({
    businessId: 'biz_gst',
    businessName: 'KS Enterprise GST',
    gstType: 'with_gst',
    gstinOverride: SUPPLIER_TN_GSTIN,
    bucket: loadedGst,
    invoices: [invGst, invNonGst],
    items: [itemGst, itemNonGst],
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    actorRole: 'admin',
  });

  assert.equal(ewayRes.payload.businessId, 'biz_gst');
  assert.equal(ewayRes.payload.billLists.length, 1);
  assert.equal(ewayRes.payload.billLists[0].docNo, 'GST-2026-101');
  assert.ok(!JSON.stringify(ewayRes.payload).includes('CASH-2026-501'));
  assert.ok(!JSON.stringify(ewayRes.payload).includes('Local Cash Shop'));
});

test('E-Way Bill & E-Invoice: excludes Cancelled/Returned invoices so reissued numbers never duplicate', () => {
  const item = makeProduct({
    id: 'p1',
    businessId: 'biz_gst',
    name: 'Copper Cable',
    hsnCode: '85444999',
    unit: 'MTR',
    taxRate: 18,
  });

  const cancelledInv = makeSale({
    id: 's1',
    businessId: 'biz_gst',
    invoiceNumber: 'INV-001',
    date: '2026-12-12T09:00:00.000Z',
    customerName: 'Omega Corp',
    customerGstin: BUYER_TN_GSTIN,
    item,
    rate: 1000,
    qty: 5,
    status: 'Cancelled',
    reissuedTo: 'INV-002',
    cancellationReason: 'Wrong quantity',
  });
  const returnedInv = makeSale({
    id: 's2',
    businessId: 'biz_gst',
    invoiceNumber: 'INV-003',
    date: '2026-12-12T09:30:00.000Z',
    customerName: 'Beta Retail',
    customerGstin: BUYER_TN_GSTIN,
    item,
    rate: 1000,
    qty: 2,
    status: 'Returned',
  });
  const reissuedInv = makeSale({
    id: 's3',
    businessId: 'biz_gst',
    invoiceNumber: 'INV-002',
    date: '2026-12-12T10:00:00.000Z',
    customerName: 'Omega Corp',
    customerGstin: BUYER_TN_GSTIN,
    item,
    rate: 1000,
    qty: 6,
    status: 'Confirmed',
    reissuedFrom: 'INV-001',
  });

  let bucket = createDefaultEwayEinvoiceBucket('biz_gst');
  bucket = upsertInvoiceComplianceMeta(bucket, {
    invoiceNumber: 'INV-002',
    docType: 'INV',
    transportMode: 'Rail',
    vehicleNo: '',
    transporterId: '',
    transporterName: 'Southern Railway Parcel',
    distanceKm: 210,
    irn: '',
    ackNo: '',
    ackDate: '',
    qrPayload: '',
  });

  const ewayRes = buildEwayBillExport({
    businessId: 'biz_gst',
    businessName: 'KS Enterprise GST',
    gstType: 'with_gst',
    gstinOverride: SUPPLIER_TN_GSTIN,
    bucket,
    invoices: [cancelledInv, returnedInv, reissuedInv],
    items: [item],
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    actorRole: 'admin',
  });

  assert.equal(ewayRes.validation.cancelledExcludedCount, 2);
  assert.equal(ewayRes.payload.cancelledExcludedCount, 2);
  assert.equal(ewayRes.payload.billLists.length, 1);
  assert.equal(ewayRes.payload.billLists[0].docNo, 'INV-002');
  assert.equal(ewayRes.payload.billLists[0].transMode, '2'); // Rail
});

test('Pre-export validation triggers warnings and enforces Shop Admin verification confirmation & role gate', () => {
  const missingHsnProduct = makeProduct({
    id: 'p-bad',
    businessId: 'biz_gst',
    name: 'Unmapped Spare',
    hsnCode: '',
    unit: 'PCS',
    taxRate: 18,
  });
  const inv = makeSale({
    id: 's-warn',
    businessId: 'biz_gst',
    invoiceNumber: 'INV-WARN-1',
    date: '2026-12-14T12:00:00.000Z',
    customerName: 'Unregistered Customer',
    customerGstin: '',
    item: missingHsnProduct,
    rate: 1500,
    qty: 2,
  });

  const bucket = createDefaultEwayEinvoiceBucket('biz_gst');

  // Missing supplier GSTIN + Missing HSN + Unregistered POS + Missing Road transport
  const validation = validateEwayEinvoiceDraft({
    businessId: 'biz_gst',
    businessName: 'KS GST Store',
    gstType: 'with_gst',
    gstinOverride: '',
    bucket,
    invoices: [inv],
    items: [missingHsnProduct],
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    actorRole: 'admin',
  });

  assert.equal(validation.requiresAdminVerification, true);
  assert.ok(validation.warnings.some((w) => w.code === 'MISSING_SUPPLIER_GSTIN'));
  assert.ok(validation.warnings.some((w) => w.code === 'MISSING_HSN_UQC'));
  assert.ok(validation.warnings.some((w) => w.code === 'INVALID_POS_OR_GSTIN'));
  assert.ok(validation.warnings.some((w) => w.code === 'INCOMPLETE_TRANSPORT'));

  // Blocked without adminVerified: true or with missing Shop GSTIN (no '33' fallback!)
  assert.throws(
    () =>
      buildEwayBillExport({
        businessId: 'biz_gst',
        businessName: 'KS GST Store',
        gstType: 'with_gst',
        gstinOverride: '',
        bucket,
        invoices: [inv],
        items: [missingHsnProduct],
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        adminVerified: true,
        actorRole: 'admin',
      }),
    /Shop GSTIN is missing or invalid/i,
  );

  assert.throws(
    () =>
      buildEwayBillExport({
        businessId: 'biz_gst',
        businessName: 'KS GST Store',
        gstType: 'with_gst',
        gstinOverride: SUPPLIER_TN_GSTIN,
        bucket,
        invoices: [inv],
        items: [missingHsnProduct],
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        adminVerified: false,
        actorRole: 'admin',
      }),
    /verification confirmation is required/i,
  );

  // Per-business E-invoice applicable flag defaults to OFF (blocks E-Invoice when false, allows E-Way)
  assert.equal(isEinvoiceApplicableForBusiness(undefined), false);
  assert.throws(
    () =>
      buildEInvoiceExport({
        businessId: 'biz_gst',
        businessName: 'KS GST Store',
        gstType: 'with_gst',
        gstinOverride: SUPPLIER_TN_GSTIN,
        bucket,
        invoices: [inv],
        items: [missingHsnProduct],
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        adminVerified: true,
        actorRole: 'admin',
      }),
    /E-Invoice is not enabled/i,
  );

  // Cashier is always blocked even when einvoiceApplicable & adminVerified are true
  assert.throws(
    () =>
      buildEInvoiceExport({
        businessId: 'biz_gst',
        businessName: 'KS GST Store',
        gstType: 'with_gst',
        gstinOverride: SUPPLIER_TN_GSTIN,
        einvoiceApplicable: true,
        bucket,
        invoices: [inv],
        items: [missingHsnProduct],
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        adminVerified: true,
        actorRole: 'cashier',
      }),
    /Only Shop Admin/i,
  );

  // Allowed once Shop GSTIN set, einvoiceApplicable ON, and Admin confirms verification
  const confirmed = buildEInvoiceExport({
    businessId: 'biz_gst',
    businessName: 'KS GST Store',
    gstType: 'with_gst',
    gstinOverride: SUPPLIER_TN_GSTIN,
    einvoiceApplicable: true,
    bucket,
    invoices: [inv],
    items: [missingHsnProduct],
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    adminVerified: true,
    actorRole: 'admin',
  });
  assert.equal(confirmed.payload.documents.length, 1);
});

test('E-Way Bill & E-Invoice JSON, CSV, and Excel exports preserve IRN metadata without altering invoice totals', () => {
  const item = makeProduct({
    id: 'p-ka',
    businessId: 'biz_gst',
    name: 'Industrial Pump',
    hsnCode: '84137010',
    unit: 'PCS',
    taxRate: 18,
  });

  // Inter-state TN (33) -> KA (29) so IGST should apply automatically
  const inv = makeSale({
    id: 's-ka',
    businessId: 'biz_gst',
    invoiceNumber: 'INV-KA-77',
    date: '2026-12-15T14:30:00.000Z',
    customerName: 'Bengaluru Pumps Pvt Ltd',
    customerGstin: BUYER_KA_GSTIN,
    item,
    rate: 10000,
    qty: 2, // 20000 taxable + 3600 IGST = 23600
    taxEnabled: true,
  });

  let bucket = createDefaultEwayEinvoiceBucket('biz_gst');
  bucket = upsertInvoiceComplianceMeta(bucket, {
    invoiceNumber: 'INV-KA-77',
    docType: 'INV',
    transportMode: 'Road',
    vehicleNo: 'tn01aa9000',
    transporterId: '29AAACT5555K1Z1',
    transporterName: 'Kaveri Cargo',
    distanceKm: 345,
    irn: 'a'.repeat(64),
    ackNo: '112233445566778',
    ackDate: '2026-12-15',
    qrPayload: 'SIGNED_QR_TOKEN_XYZ',
  });

  const params = {
    businessId: 'biz_gst',
    businessName: 'KS Billing Main',
    gstType: 'with_gst' as const,
    gstinOverride: SUPPLIER_TN_GSTIN,
    einvoiceApplicable: true,
    bucket,
    invoices: [inv],
    items: [item],
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    actorRole: 'admin' as const,
  };

  const eway = buildEwayBillExport(params);
  assert.equal(eway.validation.warnings.length, 0);
  assert.equal(eway.payload.billLists[0].igstValue, 3600);
  assert.equal(eway.payload.billLists[0].cgstValue, 0);
  assert.equal(eway.payload.billLists[0].sgstValue, 0);
  assert.equal(eway.payload.billLists[0].totInvValue, 23600);
  assert.equal(eway.payload.billLists[0].vehicleNo, 'TN01AA9000');
  assert.equal(eway.payload.billLists[0].irnRef, 'a'.repeat(64));

  const einv = buildEInvoiceExport(params);
  assert.equal(einv.payload.documents[0].TranDtls.SupTyp, 'B2B');
  assert.equal(einv.payload.documents[0].BuyerDtls.Pos, '29');
  assert.equal(einv.payload.documents[0].ValDtls.IgstVal, 3600);
  assert.equal(einv.payload.documents[0].ValDtls.TotInvVal, 23600);
  assert.equal(einv.payload.documents[0].RefIrnDtls.AckNo, '112233445566778');
  assert.equal(einv.payload.documents[0].RefIrnDtls.SignedQRCode, 'SIGNED_QR_TOKEN_XYZ');

  // Verify CSV & SpreadsheetML Excel formats for both E-Way Bill and E-Invoice
  const ewayCsv = generateEwayBillCsv(eway.payload);
  assert.ok(ewayCsv.includes('INV-KA-77'));
  assert.ok(ewayCsv.includes('TN01AA9000'));

  const ewayExcel = generateEwayBillExcelXml(eway.payload);
  assert.ok(ewayExcel.includes('<?mso-application progid="Excel.Sheet"?>'));
  assert.ok(ewayExcel.includes('E-Way Bills'));
  assert.ok(ewayExcel.includes('Kaveri Cargo'));

  const einvCsv = generateEInvoiceCsv(einv.payload);
  assert.ok(einvCsv.includes('INV-KA-77'));
  assert.ok(einvCsv.includes('112233445566778'));
  assert.ok(einvCsv.includes('SIGNED_QR_TOKEN_XYZ'));

  const einvExcel = generateEInvoiceExcelXml(einv.payload);
  assert.ok(einvExcel.includes('<?mso-application progid="Excel.Sheet"?>'));
  assert.ok(einvExcel.includes('E-Invoices IRN'));
  assert.ok(einvExcel.includes('Bengaluru Pumps Pvt Ltd'));
});
