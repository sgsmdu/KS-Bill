import {
  createDefaultInvoiceComplianceMeta,
} from '../services/ewayEinvoiceStore';
import { BusinessInvoiceConfig } from '../types/adminSettings';
import { CompletedBill } from '../types/billing';
import {
  EInvoiceDocumentDraft,
  EInvoiceJsonPayload,
  EwayBillJsonEntry,
  EwayBillJsonPayload,
  EwayDocType,
  EwayEinvoiceBusinessBucket,
  EwayTransportMode,
  EwayValidationWarning,
  InvoiceComplianceMeta,
} from '../types/ewayEinvoice';
import { ManagedProduct } from '../types/inventory';
import { PlatformRole } from '../types/platform';
import { calculateLineMetrics, round2 } from './billing';
import {
  extractStateCodeFromPos,
  normalizeGstUqc,
  requireSupplierStateCode,
} from './gstReturns';
import { extractMoneyFlowDateOnly } from './moneyFlowLogic';
import { escapeTallyXml } from './tallyXml';

const TRANSPORT_MODE_CODE: Record<EwayTransportMode, '1' | '2' | '3' | '4'> = {
  Road: '1',
  Rail: '2',
  Air: '3',
  Ship: '4',
};

function isValidGstin(gstin: string | undefined): boolean {
  const c = (gstin || '').trim().toUpperCase();
  return c.length === 15 && /^\d{2}[A-Z0-9]{13}$/.test(c);
}

function getSupplierGstin(config?: BusinessInvoiceConfig, override?: string): string {
  return (
    override ??
    config?.templates?.a4?.gstin ??
    config?.templates?.thermal80?.gstin ??
    ''
  )
    .trim()
    .toUpperCase();
}

function resolvePartyStateCodeNum(
  gstin: string | undefined,
  placeOfSupply: string | undefined,
  supplierState: number,
): number {
  const c = (gstin || '').trim().toUpperCase();
  if (/^\d{2}[A-Z0-9]{13}$/.test(c)) {
    const n = parseInt(c.slice(0, 2), 10);
    if (Number.isFinite(n) && n >= 1 && n <= 38) return n;
  }
  const explicit = extractStateCodeFromPos(placeOfSupply);
  if (explicit) return parseInt(explicit, 10);
  return supplierState;
}

function toDdMmYyyySlash(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function upsertInvoiceComplianceMeta(
  bucket: EwayEinvoiceBusinessBucket,
  input: {
    invoiceNumber: string;
    docType: EwayDocType;
    transportMode: EwayTransportMode;
    vehicleNo: string;
    transporterId: string;
    transporterName: string;
    distanceKm: number;
    irn: string;
    ackNo: string;
    ackDate: string;
    qrPayload: string;
  },
): EwayEinvoiceBusinessBucket {
  const invNo = input.invoiceNumber.trim();
  if (!invNo) throw new Error('Invoice number is required.');

  const existing =
    bucket.metaByInvoiceNumber[invNo] ??
    createDefaultInvoiceComplianceMeta(bucket.businessId, invNo);

  const nextMeta: InvoiceComplianceMeta = {
    ...existing,
    businessId: bucket.businessId,
    invoiceNumber: invNo,
    docType: input.docType,
    transportMode: input.transportMode,
    vehicleNo: input.vehicleNo.trim().toUpperCase(),
    transporterId: input.transporterId.trim().toUpperCase(),
    transporterName: input.transporterName.trim(),
    distanceKm: Math.max(0, Math.round(Number(input.distanceKm) || 0)),
    irn: input.irn.trim(),
    ackNo: input.ackNo.trim(),
    ackDate: input.ackDate.trim(),
    qrPayload: input.qrPayload.trim(),
    updatedAt: new Date().toISOString(),
  };

  return {
    ...bucket,
    metaByInvoiceNumber: {
      ...bucket.metaByInvoiceNumber,
      [invNo]: nextMeta,
    },
  };
}

export interface EwayExportPrepParams {
  businessId: string;
  businessName: string;
  gstType: 'with_gst' | 'without_gst';
  config?: BusinessInvoiceConfig;
  gstinOverride?: string;
  einvoiceApplicable?: boolean;
  bucket: EwayEinvoiceBusinessBucket;
  invoices: CompletedBill[];
  items: ManagedProduct[];
  fromDate: string;
  toDate: string;
  adminVerified?: boolean;
  actorRole?: PlatformRole;
}

export interface EwayPreExportValidation {
  activeInvoices: CompletedBill[];
  cancelledExcludedCount: number;
  blockingErrors: EwayValidationWarning[];
  warnings: EwayValidationWarning[];
  requiresAdminVerification: boolean;
}

function resolveLineBreakup(
  inv: CompletedBill,
  productMap: Map<string, ManagedProduct>,
  supplierState: number,
  buyerState: number,
) {
  const rawMetrics = inv.items.map((line) => ({
    line,
    metrics: calculateLineMetrics(line, inv.taxEnabled),
  }));
  const preDisc = rawMetrics.reduce((s, r) => s + r.metrics.taxableAmount, 0);
  const billDiscAmt = inv.summary?.billDiscountAmount ?? 0;
  const factor =
    billDiscAmt > 0 && preDisc > 0 ? Math.max(0, 1 - billDiscAmt / preDisc) : 1;
  const isInterState = buyerState !== supplierState;

  return rawMetrics.map(({ line, metrics }, idx) => {
    const cat = productMap.get(line.productId);
    const hsn = (cat?.hsnCode || '').trim();
    const uqc = normalizeGstUqc(line.unit);
    const taxable = round2(metrics.taxableAmount * factor);
    const rate = inv.taxEnabled ? Math.max(0, line.taxRate || 0) : 0;
    const tax = rate > 0 ? round2(taxable * (rate / 100)) : 0;
    const igst = isInterState ? tax : 0;
    const cgst = isInterState ? 0 : round2(tax / 2);
    const sgst = isInterState ? 0 : round2(tax - cgst);

    return {
      itemNo: idx + 1,
      productName: (cat?.name || line.name || 'Item').trim(),
      hsn,
      uqc,
      qty: round2(line.qty),
      unitPrice: line.qty > 0 ? round2(taxable / line.qty) : round2(line.rate),
      taxable,
      rate,
      igst,
      cgst,
      sgst,
      lineTotal: round2(taxable + igst + cgst + sgst),
    };
  });
}

export function validateEwayEinvoiceDraft(
  params: EwayExportPrepParams,
): EwayPreExportValidation {
  const bizId = params.businessId;
  const productMap = new Map(
    params.items
      .filter((i) => !i.businessId || i.businessId === bizId)
      .map((i) => [i.id, i]),
  );

  // Strict per-business scoping & date filter; exclude Cancelled/Returned so reissued numbers never duplicate
  const inRange = params.invoices.filter((inv) => {
    if (inv.businessId !== bizId) return false;
    const d = extractMoneyFlowDateOnly(inv.createdAt);
    return (!params.fromDate || d >= params.fromDate) && (!params.toDate || d <= params.toDate);
  });

  const activeInvoices = inRange.filter(
    (inv) => inv.status !== 'Cancelled' && inv.status !== 'Returned',
  );
  const cancelledExcludedCount = inRange.length - activeInvoices.length;
  const blockingErrors: EwayValidationWarning[] = [];
  const warnings: EwayValidationWarning[] = [];

  const supplierGstin = getSupplierGstin(params.config, params.gstinOverride);
  let supplierState: number | null = null;
  if (params.gstType === 'without_gst' || !isValidGstin(supplierGstin)) {
    const msg =
      params.gstType === 'without_gst'
        ? 'Active business is marked Without-GST (a valid 15-char Shop GSTIN is required to derive state code before exporting).'
        : 'Shop GSTIN is missing or invalid. Enter a valid 15-character Shop GSTIN to derive the state code before exporting.';
    blockingErrors.push({
      id: 'err-supplier-gstin',
      code: 'MISSING_SUPPLIER_GSTIN',
      message: msg,
    });
    warnings.push({
      id: 'warn-supplier-gstin',
      code: 'MISSING_SUPPLIER_GSTIN',
      message: msg,
    });
  } else {
    supplierState = parseInt(requireSupplierStateCode(supplierGstin), 10);
  }

  if (activeInvoices.length === 0) {
    warnings.push({
      id: 'warn-no-invoices',
      code: 'NO_INVOICES',
      message: 'No active invoices found in the selected period/date range.',
    });
  }

  const effectiveSupplierState = supplierState ?? 0;

  for (const inv of activeInvoices) {
    const meta =
      params.bucket.metaByInvoiceNumber[inv.invoiceNumber] ??
      createDefaultInvoiceComplianceMeta(bizId, inv.invoiceNumber);
    const custGstin = (inv.customer?.gstin || '').trim().toUpperCase();
    const explicitPos = extractStateCodeFromPos(
      inv.placeOfSupply ?? inv.customer?.placeOfSupply,
    );

    if (custGstin && !isValidGstin(custGstin)) {
      warnings.push({
        id: `warn-pos-${inv.invoiceNumber}`,
        invoiceNumber: inv.invoiceNumber,
        code: 'INVALID_POS_OR_GSTIN',
        message: `${inv.invoiceNumber}: Recipient GSTIN "${custGstin}" is not a valid 15-char GSTIN.`,
      });
    } else if (!custGstin && !explicitPos) {
      warnings.push({
        id: `warn-b2c-pos-${inv.invoiceNumber}`,
        invoiceNumber: inv.invoiceNumber,
        code: 'INVALID_POS_OR_GSTIN',
        message: `${inv.invoiceNumber}: Missing Place of Supply for unregistered buyer (uses shop state ${supplierState ? String(supplierState).padStart(2, '0') : 'required GSTIN'}).`,
      });
    }

    const buyerState = resolvePartyStateCodeNum(
      custGstin,
      inv.placeOfSupply ?? inv.customer?.placeOfSupply,
      effectiveSupplierState,
    );
    const lines = resolveLineBreakup(
      inv,
      productMap,
      effectiveSupplierState,
      buyerState,
    );

    let missingHsn = false;
    let zeroTaxRate = false;
    let sumTax = 0;
    for (const l of lines) {
      if (!l.hsn || !/^\d{4,8}$/.test(l.hsn) || !l.uqc) {
        missingHsn = true;
      }
      if (l.rate === 0) {
        zeroTaxRate = true;
      }
      sumTax = round2(sumTax + l.igst + l.cgst + l.sgst);
    }
    if (missingHsn) {
      warnings.push({
        id: `warn-hsn-${inv.invoiceNumber}`,
        invoiceNumber: inv.invoiceNumber,
        code: 'MISSING_HSN_UQC',
        message: `${inv.invoiceNumber}: One or more items are missing a 4-8 digit HSN code or valid UQC.`,
      });
    }
    if (zeroTaxRate) {
      warnings.push({
        id: `warn-zero-${inv.invoiceNumber}`,
        invoiceNumber: inv.invoiceNumber,
        code: 'ZERO_TAX_RATE',
        message: `${inv.invoiceNumber}: Contains 0% tax-rate / tax-disabled item line(s).`,
      });
    }

    const expectedBillTax = inv.taxEnabled ? round2(inv.summary?.taxTotal ?? 0) : 0;
    if (Math.abs(sumTax - expectedBillTax) > 1) {
      warnings.push({
        id: `warn-tax-${inv.invoiceNumber}`,
        invoiceNumber: inv.invoiceNumber,
        code: 'TAX_SPLIT_MISMATCH',
        message: `${inv.invoiceNumber}: Computed line tax (₹${sumTax.toFixed(2)}) differs from invoice tax total (₹${expectedBillTax.toFixed(2)}).`,
      });
    }

    const missingDistance = !meta.distanceKm || meta.distanceKm <= 0;
    const missingVehicleAndTransporter =
      meta.transportMode === 'Road' && !meta.vehicleNo && !meta.transporterId;
    if (missingDistance || missingVehicleAndTransporter) {
      warnings.push({
        id: `warn-trans-${inv.invoiceNumber}`,
        invoiceNumber: inv.invoiceNumber,
        code: 'INCOMPLETE_TRANSPORT',
        message: `${inv.invoiceNumber}: Incomplete transport details (${[
          missingDistance ? 'distance km missing' : '',
          missingVehicleAndTransporter ? 'Vehicle No or Transporter ID required for Road' : '',
        ]
          .filter(Boolean)
          .join(', ')}).`,
      });
    }
  }

  return {
    activeInvoices,
    cancelledExcludedCount,
    blockingErrors,
    warnings,
    requiresAdminVerification: warnings.length > 0,
  };
}

function assertExportGate(
  validation: EwayPreExportValidation,
  params: EwayExportPrepParams,
): void {
  if (params.actorRole === 'cashier' || params.actorRole === 'owner') {
    throw new Error('Only Shop Admin can export E-Way Bill and E-Invoice files.');
  }
  if (validation.blockingErrors.length > 0) {
    throw new Error(validation.blockingErrors[0].message);
  }
  if (validation.requiresAdminVerification && !params.adminVerified) {
    throw new Error(
      `Pre-export validation found ${validation.warnings.length} warning(s). Shop Admin verification confirmation is required before exporting.`,
    );
  }
}

export function buildEwayBillExport(params: EwayExportPrepParams): {
  payload: EwayBillJsonPayload;
  validation: EwayPreExportValidation;
} {
  const validation = validateEwayEinvoiceDraft(params);
  assertExportGate(validation, params);

  const bizId = params.businessId;
  const supplierGstin = getSupplierGstin(params.config, params.gstinOverride);
  const supplierState = parseInt(requireSupplierStateCode(supplierGstin), 10);
  const productMap = new Map(
    params.items
      .filter((i) => !i.businessId || i.businessId === bizId)
      .map((i) => [i.id, i]),
  );

  const billLists: EwayBillJsonEntry[] = validation.activeInvoices.map((inv) => {
    const meta =
      params.bucket.metaByInvoiceNumber[inv.invoiceNumber] ??
      createDefaultInvoiceComplianceMeta(bizId, inv.invoiceNumber);
    const custGstin = (inv.customer?.gstin || '').trim().toUpperCase();
    const buyerState = resolvePartyStateCodeNum(
      custGstin,
      inv.placeOfSupply ?? inv.customer?.placeOfSupply,
      supplierState,
    );
    const isInter = buyerState !== supplierState;
    const lines = resolveLineBreakup(inv, productMap, supplierState, buyerState);

    const totalValue = round2(lines.reduce((s, l) => s + l.taxable, 0));
    const cgstValue = round2(lines.reduce((s, l) => s + l.cgst, 0));
    const sgstValue = round2(lines.reduce((s, l) => s + l.sgst, 0));
    const igstValue = round2(lines.reduce((s, l) => s + l.igst, 0));
    const invDate = toDdMmYyyySlash(extractMoneyFlowDateOnly(inv.createdAt));

    return {
      supplyType: 'O',
      subSupplyType: '1',
      docType: meta.docType,
      docNo: inv.invoiceNumber,
      docDate: invDate,
      fromGstin: supplierGstin || 'URP',
      fromTrdName: params.businessName,
      fromStateCode: supplierState,
      actFromStateCode: supplierState,
      toGstin: isValidGstin(custGstin) ? custGstin : 'URP',
      toTrdName: inv.customer?.name || 'Cash Customer',
      toStateCode: buyerState,
      actToStateCode: buyerState,
      transMode: TRANSPORT_MODE_CODE[meta.transportMode],
      transDistance: meta.distanceKm,
      transporterId: meta.transporterId,
      transporterName: meta.transporterName,
      vehicleNo: meta.vehicleNo,
      totalValue,
      cgstValue,
      sgstValue,
      igstValue,
      cessValue: 0,
      totInvValue: round2(inv.summary?.grandTotal ?? totalValue + cgstValue + sgstValue + igstValue),
      itemList: lines.map((l) => ({
        itemNo: l.itemNo,
        productName: l.productName,
        hsnCode: /^\d+$/.test(l.hsn) ? Number(l.hsn) : l.hsn || 'NA',
        quantity: l.qty,
        qtyUnit: l.uqc.split('-')[0] || 'OTH',
        taxableAmount: l.taxable,
        cgstRate: isInter ? 0 : round2(l.rate / 2),
        sgstRate: isInter ? 0 : round2(l.rate / 2),
        igstRate: isInter ? l.rate : 0,
      })),
      ...(meta.irn ? { irnRef: meta.irn } : {}),
      ...(meta.ackNo ? { ackNoRef: meta.ackNo } : {}),
      ...(meta.qrPayload ? { qrPayloadRef: meta.qrPayload } : {}),
    };
  });

  return {
    validation,
    payload: {
      version: '1.0.0823',
      businessId: bizId,
      businessName: params.businessName,
      gstType: params.gstType,
      exportedAt: new Date().toISOString(),
      fromDate: params.fromDate,
      toDate: params.toDate,
      cancelledExcludedCount: validation.cancelledExcludedCount,
      billLists,
    },
  };
}

export function isEinvoiceApplicableForBusiness(
  config?: BusinessInvoiceConfig,
  override?: boolean,
): boolean {
  if (override !== undefined) return override;
  return Boolean(config?.featureFlags?.einvoiceApplicable);
}

export function buildEInvoiceExport(params: EwayExportPrepParams): {
  payload: EInvoiceJsonPayload;
  validation: EwayPreExportValidation;
} {
  if (!isEinvoiceApplicableForBusiness(params.config, params.einvoiceApplicable)) {
    throw new Error('E-Invoice is not enabled for this business. Enable "E-invoice applicable" in business settings first.');
  }
  const validation = validateEwayEinvoiceDraft(params);
  assertExportGate(validation, params);

  const bizId = params.businessId;
  const supplierGstin = getSupplierGstin(params.config, params.gstinOverride);
  const supplierState = parseInt(requireSupplierStateCode(supplierGstin), 10);
  const productMap = new Map(
    params.items
      .filter((i) => !i.businessId || i.businessId === bizId)
      .map((i) => [i.id, i]),
  );

  const documents: EInvoiceDocumentDraft[] = validation.activeInvoices.map((inv) => {
    const meta =
      params.bucket.metaByInvoiceNumber[inv.invoiceNumber] ??
      createDefaultInvoiceComplianceMeta(bizId, inv.invoiceNumber);
    const custGstin = (inv.customer?.gstin || '').trim().toUpperCase();
    const isB2B = isValidGstin(custGstin);
    const buyerState = resolvePartyStateCodeNum(
      custGstin,
      inv.placeOfSupply ?? inv.customer?.placeOfSupply,
      supplierState,
    );
    const lines = resolveLineBreakup(inv, productMap, supplierState, buyerState);

    const assVal = round2(lines.reduce((s, l) => s + l.taxable, 0));
    const cgstVal = round2(lines.reduce((s, l) => s + l.cgst, 0));
    const sgstVal = round2(lines.reduce((s, l) => s + l.sgst, 0));
    const igstVal = round2(lines.reduce((s, l) => s + l.igst, 0));
    const totInvVal = round2(inv.summary?.grandTotal ?? assVal + cgstVal + sgstVal + igstVal);
    const rndOffAmt = round2(totInvVal - (assVal + cgstVal + sgstVal + igstVal));

    return {
      Version: '1.1',
      TranDtls: {
        TaxSch: 'GST',
        SupTyp: isB2B ? 'B2B' : 'B2C',
      },
      DocDtls: {
        Typ: meta.docType,
        No: inv.invoiceNumber,
        Dt: toDdMmYyyySlash(extractMoneyFlowDateOnly(inv.createdAt)),
      },
      SellerDtls: {
        Gstin: supplierGstin || 'URP',
        LglNm: params.businessName,
        Pos: String(supplierState).padStart(2, '0'),
      },
      BuyerDtls: {
        Gstin: isB2B ? custGstin : 'URP',
        LglNm: inv.customer?.name || 'Cash Customer',
        Pos: String(buyerState).padStart(2, '0'),
      },
      ItemList: lines.map((l) => ({
        SlNo: String(l.itemNo),
        PrdDesc: l.productName,
        HsnCd: l.hsn || 'NA',
        Qty: l.qty,
        Unit: l.uqc.split('-')[0] || 'OTH',
        UnitPrice: l.unitPrice,
        AssAmt: l.taxable,
        GstRt: l.rate,
        IgstAmt: l.igst,
        CgstAmt: l.cgst,
        SgstAmt: l.sgst,
        TotItemVal: l.lineTotal,
      })),
      ValDtls: {
        AssVal: assVal,
        CgstVal: cgstVal,
        SgstVal: sgstVal,
        IgstVal: igstVal,
        RndOffAmt: rndOffAmt,
        TotInvVal: totInvVal,
      },
      EwbDtls: {
        TransId: meta.transporterId,
        TransName: meta.transporterName,
        TransMode: TRANSPORT_MODE_CODE[meta.transportMode],
        Distance: meta.distanceKm,
        VehNo: meta.vehicleNo,
      },
      RefIrnDtls: {
        Irn: meta.irn,
        AckNo: meta.ackNo,
        AckDt: meta.ackDate,
        SignedQRCode: meta.qrPayload,
      },
    };
  });

  return {
    validation,
    payload: {
      Version: '1.1',
      businessId: bizId,
      businessName: params.businessName,
      gstType: params.gstType,
      exportedAt: new Date().toISOString(),
      fromDate: params.fromDate,
      toDate: params.toDate,
      cancelledExcludedCount: validation.cancelledExcludedCount,
      documents,
    },
  };
}

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function buildCsvText(headers: string[], rows: (string | number)[][]): string {
  return [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ].join('\r\n');
}

function buildSpreadsheetMlExcel(
  sheetName: string,
  headers: string[],
  rows: (string | number)[][],
): string {
  const headerXml = `<Row>${headers
    .map((h) => `<Cell><Data ss:Type="String">${escapeTallyXml(h)}</Data></Cell>`)
    .join('')}</Row>`;
  const bodyXml = rows
    .map(
      (r) =>
        `<Row>${r
          .map((cell) => {
            const isNum = typeof cell === 'number' && Number.isFinite(cell);
            return `<Cell><Data ss:Type="${isNum ? 'Number' : 'String'}">${escapeTallyXml(cell)}</Data></Cell>`;
          })
          .join('')}</Row>`,
    )
    .join('\n      ');

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<?mso-application progid="Excel.Sheet"?>`,
    `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"`,
    `  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">`,
    `  <Worksheet ss:Name="${escapeTallyXml(sheetName.slice(0, 31))}">`,
    `    <Table>`,
    `      ${headerXml}`,
    `      ${bodyXml}`,
    `    </Table>`,
    `  </Worksheet>`,
    `</Workbook>`,
  ].join('\n');
}

const EWAY_HEADERS = [
  'Doc Type',
  'Doc No',
  'Doc Date',
  'From GSTIN',
  'From State',
  'To GSTIN',
  'Buyer Name',
  'To State',
  'Transport Mode',
  'Distance (km)',
  'Vehicle No',
  'Transporter ID',
  'Transporter Name',
  'Taxable Value',
  'CGST',
  'SGST',
  'IGST',
  'Invoice Total',
  'HSN Summary',
  'External IRN Ref',
];

function ewayRowsFromPayload(payload: EwayBillJsonPayload): (string | number)[][] {
  return payload.billLists.map((b) => [
    b.docType,
    b.docNo,
    b.docDate,
    b.fromGstin,
    b.fromStateCode,
    b.toGstin,
    b.toTrdName,
    b.toStateCode,
    b.transMode,
    b.transDistance,
    b.vehicleNo,
    b.transporterId,
    b.transporterName,
    b.totalValue,
    b.cgstValue,
    b.sgstValue,
    b.igstValue,
    b.totInvValue,
    b.itemList.map((i) => `${i.hsnCode}(${i.quantity} ${i.qtyUnit})`).join('; '),
    b.irnRef || '',
  ]);
}

export function generateEwayBillCsv(payload: EwayBillJsonPayload): string {
  return buildCsvText(EWAY_HEADERS, ewayRowsFromPayload(payload));
}

export function generateEwayBillExcelXml(payload: EwayBillJsonPayload): string {
  return buildSpreadsheetMlExcel('E-Way Bills', EWAY_HEADERS, ewayRowsFromPayload(payload));
}

const EINV_HEADERS = [
  'Supply Type',
  'Doc Type',
  'Doc No',
  'Doc Date',
  'Seller GSTIN',
  'Seller POS',
  'Buyer GSTIN',
  'Buyer Name',
  'Buyer POS',
  'Taxable Value',
  'CGST',
  'SGST',
  'IGST',
  'Round Off',
  'Total Invoice Value',
  'Vehicle No',
  'Distance (km)',
  'IRN',
  'Ack No',
  'QR Payload',
];

function eInvoiceRowsFromPayload(payload: EInvoiceJsonPayload): (string | number)[][] {
  return payload.documents.map((d) => [
    d.TranDtls.SupTyp,
    d.DocDtls.Typ,
    d.DocDtls.No,
    d.DocDtls.Dt,
    d.SellerDtls.Gstin,
    d.SellerDtls.Pos,
    d.BuyerDtls.Gstin,
    d.BuyerDtls.LglNm,
    d.BuyerDtls.Pos,
    d.ValDtls.AssVal,
    d.ValDtls.CgstVal,
    d.ValDtls.SgstVal,
    d.ValDtls.IgstVal,
    d.ValDtls.RndOffAmt,
    d.ValDtls.TotInvVal,
    d.EwbDtls.VehNo,
    d.EwbDtls.Distance,
    d.RefIrnDtls.Irn,
    d.RefIrnDtls.AckNo,
    d.RefIrnDtls.SignedQRCode,
  ]);
}

export function generateEInvoiceCsv(payload: EInvoiceJsonPayload): string {
  return buildCsvText(EINV_HEADERS, eInvoiceRowsFromPayload(payload));
}

export function generateEInvoiceExcelXml(payload: EInvoiceJsonPayload): string {
  return buildSpreadsheetMlExcel('E-Invoices IRN', EINV_HEADERS, eInvoiceRowsFromPayload(payload));
}
