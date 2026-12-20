import { BusinessInvoiceConfig } from '../types/adminSettings';
import { CompletedBill } from '../types/billing';
import { CustomerLedgerEntry, CustomerRecord } from '../types/directory';
import { ManagedProduct, PurchaseBill } from '../types/inventory';
import { calculateLineMetrics, round2 } from './billing';
import { extractMoneyFlowDateOnly } from './moneyFlowLogic';

export const GSTR1_SCHEMA_VERSION = 'GST3.1.6' as const;
export const GSTR3B_SCHEMA_VERSION = 'GSTR3B-v1.0' as const;
export const GSTR1_B2CL_THRESHOLD = 250000;

export type GstValidationIssueCode =
  | 'MISSING_SHOP_GSTIN'
  | 'MISSING_HSN'
  | 'INVALID_GSTIN'
  | 'MISSING_PLACE_OF_SUPPLY'
  | 'ZERO_TAX_RATE';

export interface GstValidationIssue {
  id: string;
  code: GstValidationIssueCode;
  severity: 'error' | 'warning';
  documentNumber?: string;
  message: string;
}

export interface GstPreExportValidation {
  valid: boolean;
  canExport: boolean;
  supplierGstin: string;
  supplierStateCode: string | null;
  blockingErrors: GstValidationIssue[];
  warnings: GstValidationIssue[];
  counts: {
    missingHsn: number;
    invalidGstin: number;
    missingPos: number;
    zeroTaxRate: number;
  };
}

export interface Gstr1ItemDetail {
  num: number;
  itm_det: {
    txval: number;
    rt: number;
    iamt: number;
    camt: number;
    samt: number;
    csamt: number;
  };
}

export interface Gstr1B2bInvoice {
  inum: string;
  idt: string; // DD-MM-YYYY
  val: number;
  pos: string;
  rchrg: 'N' | 'Y';
  inv_typ: 'R';
  itms: Gstr1ItemDetail[];
}

export interface Gstr1B2bPartyGroup {
  ctin: string;
  inv: Gstr1B2bInvoice[];
}

export interface Gstr1B2csRow {
  sply_ty: 'INTRA' | 'INTER';
  pos: string;
  typ: 'OE';
  rt: number;
  txval: number;
  iamt: number;
  camt: number;
  samt: number;
  csamt: number;
}

export interface Gstr1HsnRow {
  num: number;
  hsn_sc: string;
  desc: string;
  uqc: string;
  qty: number;
  rt: number;
  txval: number;
  iamt: number;
  camt: number;
  samt: number;
  csamt: number;
}

export interface Gstr1DocIssueEntry {
  num: number;
  from: string;
  to: string;
  totnum: number;
  cancel: number;
  net_issue: number;
}

export interface Gstr1B2clInvoice {
  inum: string;
  idt: string; // DD-MM-YYYY
  val: number;
  itms: Gstr1ItemDetail[];
}

export interface Gstr1B2clGroup {
  pos: string;
  inv: Gstr1B2clInvoice[];
}

export interface Gstr1CdnNote {
  ntty: 'C' | 'D';
  nt_num: string;
  nt_dt: string; // DD-MM-YYYY
  inum?: string;
  idt?: string;
  val: number;
  pos: string;
  rchrg: 'N' | 'Y';
  inv_typ: 'R';
  itms: Gstr1ItemDetail[];
}

export interface Gstr1CdnrGroup {
  ctin: string;
  nt: Gstr1CdnNote[];
}

export interface Gstr1CdnurEntry {
  typ: 'B2CL' | 'B2CS' | 'EXPWP' | 'EXPWOP';
  ntty: 'C' | 'D';
  nt_num: string;
  nt_dt: string;
  inum?: string;
  idt?: string;
  val: number;
  pos: string;
  itms: Gstr1ItemDetail[];
}

export interface Gstr1JsonPayload {
  schemaVersion: string;
  gstin: string;
  fp: string; // MMYYYY e.g. "112026"
  version: string;
  businessId: string;
  businessName: string;
  b2b: Gstr1B2bPartyGroup[];
  b2cl: Gstr1B2clGroup[];
  b2cs: Gstr1B2csRow[];
  cdnr: Gstr1CdnrGroup[];
  cdnur: Gstr1CdnurEntry[];
  nil: {
    inv: {
      sply_ty: 'INTRB2B' | 'INTRAB2B' | 'INTRB2C' | 'INTRAB2C';
      nil_amt: number;
      expt_amt: number;
      ngsup_amt: number;
    }[];
  };
  hsn: {
    hsn_b2b: Gstr1HsnRow[];
    hsn_b2c: Gstr1HsnRow[];
  };
  doc_issue: {
    doc_det: {
      doc_num: number;
      docs: Gstr1DocIssueEntry[];
    }[];
  };
}

export interface Gstr1ReportResult {
  payload: Gstr1JsonPayload;
  summary: {
    b2bInvoiceCount: number;
    b2bTaxableTotal: number;
    b2clInvoiceCount: number;
    b2clTaxableTotal: number;
    b2csTaxableTotal: number;
    cdnrCount: number;
    cdnurCount: number;
    creditNoteTaxableTotal: number;
    nilExemptTotal: number;
    totalTaxableOutward: number;
    totalOutputTax: number;
    hsnB2bCount: number;
    hsnB2cCount: number;
    issuedDocCount: number;
    cancelledDocCount: number;
    netDocCount: number;
  };
}

export interface Gstr3bTaxBreakup {
  txval: number;
  iamt: number;
  camt: number;
  samt: number;
  csamt: number;
}

export interface Gstr3bJsonPayload {
  schemaVersion: string;
  gstin: string;
  ret_period: string; // MMYYYY e.g. "112026"
  version: string;
  businessId: string;
  businessName: string;
  sup_details: {
    osup_det: Gstr3bTaxBreakup;
    osup_zero: Gstr3bTaxBreakup;
    osup_nil_exmp: { txval: number };
    isup_rev: Gstr3bTaxBreakup;
    osup_nongst: { txval: number };
  };
  itc_elg: {
    itc_avl: {
      ty: 'IMPG' | 'IMPS' | 'ISRC' | 'ISD' | 'OTH';
      iamt: number;
      camt: number;
      samt: number;
      csamt: number;
    }[];
    itc_net: {
      iamt: number;
      camt: number;
      samt: number;
      csamt: number;
    };
  };
  tax_pmt: {
    outwardTax: {
      iamt: number;
      camt: number;
      samt: number;
      csamt: number;
      total: number;
    };
    itcAvailable: {
      iamt: number;
      camt: number;
      samt: number;
      csamt: number;
      total: number;
    };
    netPayable: {
      iamt: number;
      camt: number;
      samt: number;
      csamt: number;
      total: number;
    };
    excessItcCredit: {
      iamt: number;
      camt: number;
      samt: number;
      csamt: number;
      total: number;
    };
  };
}

export interface Gstr3bReportResult {
  payload: Gstr3bJsonPayload;
  summary: {
    confirmedInvoiceCount: number;
    confirmedPurchaseCount: number;
    outwardTaxableValue: number;
    outwardNilExemptValue: number;
    outwardTaxTotal: number;
    itcTotal: number;
    netTaxPayableTotal: number;
    excessCreditTotal: number;
  };
}

const UQC_MAP: Record<string, string> = {
  pcs: 'PCS-PIECES',
  pc: 'PCS-PIECES',
  nos: 'NOS-NUMBERS',
  no: 'NOS-NUMBERS',
  unit: 'UNT-UNITS',
  units: 'UNT-UNITS',
  kg: 'KGS-KILOGRAMS',
  kgs: 'KGS-KILOGRAMS',
  g: 'GMS-GRAMS',
  gm: 'GMS-GRAMS',
  gms: 'GMS-GRAMS',
  l: 'LTR-LITRES',
  ltr: 'LTR-LITRES',
  ml: 'MLT-MILILITRE',
  box: 'BOX-BOX',
  pkt: 'PAC-PACKS',
  pack: 'PAC-PACKS',
  set: 'SET-SETS',
  m: 'MTR-METRES',
  mtr: 'MTR-METRES',
  roll: 'ROL-ROLLS',
  bag: 'BAG-BAGS',
  btl: 'BTL-BOTTLES',
};

export function normalizeGstUqc(unit: string | undefined): string {
  const cleaned = (unit || '').trim().toLowerCase();
  if (!cleaned) return 'OTH-OTHERS';
  if (UQC_MAP[cleaned]) return UQC_MAP[cleaned];
  if (/^[A-Z]{3}-/.test(cleaned.toUpperCase())) return cleaned.toUpperCase();
  return 'OTH-OTHERS';
}

export function formatFilingPeriodMmYyyy(monthOrDate: string): string {
  const trimmed = (monthOrDate || '').trim();
  if (/^(0[1-9]|1[0-2])\d{4}$/.test(trimmed)) return trimmed;
  const ymMatch = trimmed.match(/^(\d{4})-(0[1-9]|1[0-2])/);
  if (ymMatch) {
    return `${ymMatch[2]}${ymMatch[1]}`;
  }
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  return `${mm}${now.getFullYear()}`;
}

export function getMonthDateBounds(monthKey: string): { fromDate: string; toDate: string } {
  const m = (monthKey || '').trim().match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  if (!m) {
    const now = new Date();
    const y = now.getFullYear();
    const mo = String(now.getMonth() + 1).padStart(2, '0');
    return getMonthDateBounds(`${y}-${mo}`);
  }
  const y = Number(m[1]);
  const moNum = Number(m[2]);
  const lastDay = new Date(Date.UTC(y, moNum, 0)).getUTCDate();
  return {
    fromDate: `${m[1]}-${m[2]}-01`,
    toDate: `${m[1]}-${m[2]}-${String(lastDay).padStart(2, '0')}`,
  };
}

function toDdMmYyyy(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export function isRegisteredGstin(gstin: string | undefined): boolean {
  const cleaned = (gstin || '').trim().toUpperCase();
  return cleaned.length === 15 && /^\d{2}[A-Z0-9]{13}$/.test(cleaned);
}

export function extractStateCodeFromPos(rawPos: string | undefined): string | null {
  const trimmed = (rawPos || '').trim().toUpperCase();
  if (!trimmed) return null;
  const m = trimmed.match(/^(\d{2})(?:\b|[-_\s])/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) && n >= 1 && n <= 38 ? m[1] : null;
}

export function requireSupplierStateCode(supplierGstin: string | undefined): string {
  const cleaned = (supplierGstin || '').trim().toUpperCase();
  if (!isRegisteredGstin(cleaned)) {
    throw new Error(
      'Shop GSTIN is missing or invalid. Enter a valid 15-character Shop GSTIN to derive state code before exporting.',
    );
  }
  const code = cleaned.slice(0, 2);
  const n = parseInt(code, 10);
  if (!Number.isFinite(n) || n < 1 || n > 38) {
    throw new Error(`Shop GSTIN "${cleaned}" has an invalid state code "${code}".`);
  }
  return code;
}

function resolvePartyPos(
  partyGstin: string | undefined,
  placeOfSupply: string | undefined,
  supplierPos: string,
): string {
  if (isRegisteredGstin(partyGstin)) {
    return partyGstin!.trim().toUpperCase().slice(0, 2);
  }
  const explicit = extractStateCodeFromPos(placeOfSupply);
  if (explicit) return explicit;
  return supplierPos;
}

export function getSupplierGstinForConfig(config?: BusinessInvoiceConfig): string {
  return (config?.templates?.a4?.gstin || config?.templates?.thermal80?.gstin || '')
    .trim()
    .toUpperCase();
}

export function validateGstPreExport(params: {
  businessId: string;
  config?: BusinessInvoiceConfig;
  gstinOverride?: string;
  invoices: CompletedBill[];
  purchaseBills?: PurchaseBill[];
  items: ManagedProduct[];
  fromDate: string;
  toDate: string;
}): GstPreExportValidation {
  const supplierGstin = (
    params.gstinOverride ?? getSupplierGstinForConfig(params.config)
  )
    .trim()
    .toUpperCase();

  const blockingErrors: GstValidationIssue[] = [];
  const warnings: GstValidationIssue[] = [];
  let supplierStateCode: string | null = null;

  try {
    supplierStateCode = requireSupplierStateCode(supplierGstin);
  } catch (err) {
    blockingErrors.push({
      id: 'err-missing-shop-gstin',
      code: 'MISSING_SHOP_GSTIN',
      severity: 'error',
      message:
        err instanceof Error
          ? err.message
          : 'Shop GSTIN is missing or invalid. Enter a valid 15-character Shop GSTIN.',
    });
  }

  const productMap = new Map(
    params.items
      .filter((i) => !i.businessId || i.businessId === params.businessId)
      .map((i) => [i.id, i]),
  );

  const inRangeInvoices = params.invoices.filter((inv) => {
    if (inv.businessId !== params.businessId) return false;
    if (inv.status === 'Cancelled') return false;
    const d = extractMoneyFlowDateOnly(inv.createdAt);
    return (!params.fromDate || d >= params.fromDate) && (!params.toDate || d <= params.toDate);
  });

  let missingHsn = 0;
  let invalidGstin = 0;
  let missingPos = 0;
  let zeroTaxRate = 0;

  for (const inv of inRangeInvoices) {
    const custGstin = (inv.customer?.gstin || '').trim().toUpperCase();
    const explicitPos = extractStateCodeFromPos(
      inv.placeOfSupply ?? inv.customer?.placeOfSupply,
    );

    if (custGstin && !isRegisteredGstin(custGstin)) {
      invalidGstin += 1;
      warnings.push({
        id: `warn-gstin-${inv.invoiceNumber}`,
        code: 'INVALID_GSTIN',
        severity: 'warning',
        documentNumber: inv.invoiceNumber,
        message: `${inv.invoiceNumber}: Customer GSTIN "${custGstin}" is not a valid 15-char GSTIN.`,
      });
    } else if (!custGstin && !explicitPos) {
      missingPos += 1;
      warnings.push({
        id: `warn-pos-${inv.invoiceNumber}`,
        code: 'MISSING_PLACE_OF_SUPPLY',
        severity: 'warning',
        documentNumber: inv.invoiceNumber,
        message: `${inv.invoiceNumber}: Place of supply not specified for unregistered buyer (defaults to shop state ${supplierStateCode ?? 'GSTIN required'}).`,
      });
    }

    let invMissingHsn = false;
    let invZeroRate = false;
    for (const line of inv.items) {
      const prod = productMap.get(line.productId);
      const hsn = (prod?.hsnCode || '').trim();
      if (!hsn || !/^\d{4,8}$/.test(hsn)) {
        invMissingHsn = true;
      }
      const effectiveRate = inv.taxEnabled ? Math.max(0, line.taxRate || 0) : 0;
      if (effectiveRate === 0) {
        invZeroRate = true;
      }
    }

    if (invMissingHsn) {
      missingHsn += 1;
      warnings.push({
        id: `warn-hsn-${inv.invoiceNumber}`,
        code: 'MISSING_HSN',
        severity: 'warning',
        documentNumber: inv.invoiceNumber,
        message: `${inv.invoiceNumber}: One or more items are missing a valid 4–8 digit HSN code.`,
      });
    }
    if (invZeroRate) {
      zeroTaxRate += 1;
      warnings.push({
        id: `warn-zero-${inv.invoiceNumber}`,
        code: 'ZERO_TAX_RATE',
        severity: 'warning',
        documentNumber: inv.invoiceNumber,
        message: `${inv.invoiceNumber}: Contains 0% tax-rate / tax-disabled item line(s).`,
      });
    }
  }

  for (const pb of params.purchaseBills ?? []) {
    if (pb.businessId !== params.businessId || pb.status !== 'Confirmed') continue;
    const d = extractMoneyFlowDateOnly(pb.billDate);
    if ((params.fromDate && d < params.fromDate) || (params.toDate && d > params.toDate)) {
      continue;
    }
    const vGstin = (pb.vendorGstin || '').trim().toUpperCase();
    if (vGstin && !isRegisteredGstin(vGstin)) {
      invalidGstin += 1;
      warnings.push({
        id: `warn-vgstin-${pb.billNumber}`,
        code: 'INVALID_GSTIN',
        severity: 'warning',
        documentNumber: pb.billNumber,
        message: `Purchase ${pb.billNumber}: Vendor GSTIN "${vGstin}" is invalid.`,
      });
    }
  }

  return {
    valid: blockingErrors.length === 0 && warnings.length === 0,
    canExport: blockingErrors.length === 0,
    supplierGstin,
    supplierStateCode,
    blockingErrors,
    warnings,
    counts: {
      missingHsn,
      invalidGstin,
      missingPos,
      zeroTaxRate,
    },
  };
}

function splitLineTaxByPos(
  taxAmount: number,
  supplierPos: string,
  partyPos: string,
): { isInterState: boolean; iamt: number; camt: number; samt: number } {
  const safeTax = round2(Math.max(0, taxAmount));
  const isInterState = Boolean(partyPos && supplierPos && partyPos !== supplierPos);
  if (isInterState) {
    return { isInterState: true, iamt: safeTax, camt: 0, samt: 0 };
  }
  const camt = round2(safeTax / 2);
  const samt = round2(safeTax - camt);
  return { isInterState: false, iamt: 0, camt, samt };
}

interface NormalizedInvoiceLine {
  hsn_sc: string;
  desc: string;
  uqc: string;
  qty: number;
  rt: number;
  txval: number;
  iamt: number;
  camt: number;
  samt: number;
  isInterState: boolean;
}

function extractNormalizedLinesForInvoice(
  inv: CompletedBill,
  productMap: Map<string, ManagedProduct>,
  supplierPos: string,
  partyPos: string,
): NormalizedInvoiceLine[] {
  const rawMetrics = inv.items.map((line) => ({
    line,
    metrics: calculateLineMetrics(line, inv.taxEnabled),
  }));
  const preBillDiscTaxable = rawMetrics.reduce((s, r) => s + r.metrics.taxableAmount, 0);
  const billDiscAmt = inv.summary?.billDiscountAmount ?? 0;
  const discountFactor =
    billDiscAmt > 0 && preBillDiscTaxable > 0
      ? Math.max(0, 1 - billDiscAmt / preBillDiscTaxable)
      : 1;

  return rawMetrics.map(({ line, metrics }) => {
    const prod = productMap.get(line.productId);
    const hsn_sc = (prod?.hsnCode || '').trim() || 'NA';
    const desc = (prod?.name || line.name || 'Item').trim();
    const uqc = normalizeGstUqc(line.unit);
    const rt = inv.taxEnabled ? Math.max(0, line.taxRate || 0) : 0;
    const txval = round2(metrics.taxableAmount * discountFactor);
    const rawTax = rt > 0 ? round2(txval * (rt / 100)) : 0;
    const split = splitLineTaxByPos(rawTax, supplierPos, partyPos);

    return {
      hsn_sc,
      desc,
      uqc,
      qty: round2(line.qty),
      rt,
      txval,
      iamt: split.iamt,
      camt: split.camt,
      samt: split.samt,
      isInterState: split.isInterState,
    };
  });
}

export interface CreditDebitNoteInput {
  noteType: 'C' | 'D';
  noteNumber: string;
  date: string;
  originalInvoiceNumber?: string;
  originalInvoiceDate?: string;
  customerGstin?: string;
  placeOfSupply?: string;
  taxableAmount: number;
  taxRate: number;
}

export function buildGstr1Report(params: {
  businessId: string;
  businessName: string;
  config?: BusinessInvoiceConfig;
  gstinOverride?: string;
  invoices: CompletedBill[];
  items: ManagedProduct[];
  fromDate: string;
  toDate: string;
  filingPeriod?: string;
  b2clThreshold?: number;
  customerLedger?: CustomerLedgerEntry[];
  customers?: CustomerRecord[];
  creditDebitNotes?: CreditDebitNoteInput[];
}): Gstr1ReportResult {
  const supplierGstin = (
    params.gstinOverride ?? getSupplierGstinForConfig(params.config)
  )
    .trim()
    .toUpperCase();
  const supplierPos = requireSupplierStateCode(supplierGstin);
  const b2clThreshold =
    typeof params.b2clThreshold === 'number' && params.b2clThreshold >= 0
      ? params.b2clThreshold
      : GSTR1_B2CL_THRESHOLD;
  const fp =
    params.filingPeriod ||
    formatFilingPeriodMmYyyy(params.fromDate);

  const productMap = new Map(
    params.items
      .filter((i) => !i.businessId || i.businessId === params.businessId)
      .map((i) => [i.id, i]),
  );
  const customerById = new Map(
    (params.customers ?? [])
      .filter((c) => !c.businessId || c.businessId === params.businessId)
      .map((c) => [c.id, c]),
  );

  // Strict businessId & date range filter
  const inRangeInvoices = params.invoices.filter((inv) => {
    if (inv.businessId !== params.businessId) return false;
    const d = extractMoneyFlowDateOnly(inv.createdAt);
    return (!params.fromDate || d >= params.fromDate) && (!params.toDate || d <= params.toDate);
  });

  const activeInvoices = inRangeInvoices.filter(
    (inv) => inv.status !== 'Cancelled' && inv.status !== 'Returned',
  );
  const returnedInvoices = inRangeInvoices.filter((inv) => inv.status === 'Returned');
  const cancelledInvoices = inRangeInvoices.filter((inv) => inv.status === 'Cancelled');

  const b2bByCtin = new Map<string, Gstr1B2bInvoice[]>();
  const b2clByPos = new Map<string, Gstr1B2clInvoice[]>();
  const b2csMap = new Map<string, Gstr1B2csRow>();
  const cdnrByCtin = new Map<string, Gstr1CdnNote[]>();
  const cdnurList: Gstr1CdnurEntry[] = [];
  const nilMap = new Map<
    'INTRB2B' | 'INTRAB2B' | 'INTRB2C' | 'INTRAB2C',
    { sply_ty: 'INTRB2B' | 'INTRAB2B' | 'INTRB2C' | 'INTRAB2C'; nil_amt: number; expt_amt: number; ngsup_amt: number }
  >();
  const hsnB2bMap = new Map<string, Gstr1HsnRow>();
  const hsnB2cMap = new Map<string, Gstr1HsnRow>();

  let b2bTaxableTotal = 0;
  let b2clTaxableTotal = 0;
  let b2csTaxableTotal = 0;
  let creditNoteTaxableTotal = 0;
  let nilExemptTotal = 0;
  let totalOutputTax = 0;

  for (const inv of activeInvoices) {
    const invDate = extractMoneyFlowDateOnly(inv.createdAt);
    const custGstin = (inv.customer?.gstin || '').trim().toUpperCase();
    const isB2B = isRegisteredGstin(custGstin);
    const partyPos = resolvePartyPos(
      custGstin,
      inv.placeOfSupply ?? inv.customer?.placeOfSupply,
      supplierPos,
    );
    const lines = extractNormalizedLinesForInvoice(inv, productMap, supplierPos, partyPos);

    if (isB2B) {
      const rateBucket = new Map<
        number,
        { txval: number; rt: number; iamt: number; camt: number; samt: number; csamt: number }
      >();
      let hasTaxableLine = false;

      for (const l of lines) {
        if (l.rt === 0) {
          nilExemptTotal = round2(nilExemptTotal + l.txval);
          const nilKey = l.isInterState ? 'INTRB2B' : 'INTRAB2B';
          const prevNil = nilMap.get(nilKey) ?? {
            sply_ty: nilKey,
            nil_amt: 0,
            expt_amt: 0,
            ngsup_amt: 0,
          };
          prevNil.nil_amt = round2(prevNil.nil_amt + l.txval);
          nilMap.set(nilKey, prevNil);
        } else {
          hasTaxableLine = true;
          b2bTaxableTotal = round2(b2bTaxableTotal + l.txval);
          totalOutputTax = round2(totalOutputTax + l.iamt + l.camt + l.samt);
          const prevRate = rateBucket.get(l.rt) ?? {
            txval: 0,
            rt: l.rt,
            iamt: 0,
            camt: 0,
            samt: 0,
            csamt: 0,
          };
          prevRate.txval = round2(prevRate.txval + l.txval);
          prevRate.iamt = round2(prevRate.iamt + l.iamt);
          prevRate.camt = round2(prevRate.camt + l.camt);
          prevRate.samt = round2(prevRate.samt + l.samt);
          rateBucket.set(l.rt, prevRate);
        }

        // Merge HSN + UQC + rate within hsn_b2b
        const hsnKey = `${l.hsn_sc}|${l.uqc}|${l.rt}`;
        const prevHsn = hsnB2bMap.get(hsnKey) ?? {
          num: hsnB2bMap.size + 1,
          hsn_sc: l.hsn_sc,
          desc: l.desc,
          uqc: l.uqc,
          qty: 0,
          rt: l.rt,
          txval: 0,
          iamt: 0,
          camt: 0,
          samt: 0,
          csamt: 0,
        };
        prevHsn.qty = round2(prevHsn.qty + l.qty);
        prevHsn.txval = round2(prevHsn.txval + l.txval);
        prevHsn.iamt = round2(prevHsn.iamt + l.iamt);
        prevHsn.camt = round2(prevHsn.camt + l.camt);
        prevHsn.samt = round2(prevHsn.samt + l.samt);
        hsnB2bMap.set(hsnKey, prevHsn);
      }

      if (hasTaxableLine) {
        const itemsList: Gstr1ItemDetail[] = Array.from(rateBucket.values())
          .sort((a, b) => a.rt - b.rt)
          .map((d, idx) => ({
            num: (idx + 1) * 100 + d.rt,
            itm_det: d,
          }));
        const existingGroup = b2bByCtin.get(custGstin) ?? [];
        existingGroup.push({
          inum: inv.invoiceNumber,
          idt: toDdMmYyyy(invDate),
          val: round2(inv.summary.grandTotal),
          pos: partyPos,
          rchrg: 'N',
          inv_typ: 'R',
          itms: itemsList,
        });
        b2bByCtin.set(custGstin, existingGroup);
      }
    } else {
      const isInterStateB2c = partyPos !== supplierPos;
      const isB2cl = isInterStateB2c && round2(inv.summary.grandTotal) > b2clThreshold;

      if (isB2cl) {
        const rateBucket = new Map<
          number,
          { txval: number; rt: number; iamt: number; camt: number; samt: number; csamt: number }
        >();
        let hasTaxableLine = false;
        for (const l of lines) {
          if (l.rt === 0) {
            nilExemptTotal = round2(nilExemptTotal + l.txval);
            const nilKey = 'INTRB2C';
            const prevNil = nilMap.get(nilKey) ?? {
              sply_ty: nilKey,
              nil_amt: 0,
              expt_amt: 0,
              ngsup_amt: 0,
            };
            prevNil.nil_amt = round2(prevNil.nil_amt + l.txval);
            nilMap.set(nilKey, prevNil);
          } else {
            hasTaxableLine = true;
            b2clTaxableTotal = round2(b2clTaxableTotal + l.txval);
            totalOutputTax = round2(totalOutputTax + l.iamt + l.camt + l.samt);
            const prevRate = rateBucket.get(l.rt) ?? {
              txval: 0,
              rt: l.rt,
              iamt: 0,
              camt: 0,
              samt: 0,
              csamt: 0,
            };
            prevRate.txval = round2(prevRate.txval + l.txval);
            prevRate.iamt = round2(prevRate.iamt + l.iamt);
            prevRate.camt = round2(prevRate.camt + l.camt);
            prevRate.samt = round2(prevRate.samt + l.samt);
            rateBucket.set(l.rt, prevRate);
          }

          const hsnKey = `${l.hsn_sc}|${l.uqc}|${l.rt}`;
          const prevHsn = hsnB2cMap.get(hsnKey) ?? {
            num: hsnB2cMap.size + 1,
            hsn_sc: l.hsn_sc,
            desc: l.desc,
            uqc: l.uqc,
            qty: 0,
            rt: l.rt,
            txval: 0,
            iamt: 0,
            camt: 0,
            samt: 0,
            csamt: 0,
          };
          prevHsn.qty = round2(prevHsn.qty + l.qty);
          prevHsn.txval = round2(prevHsn.txval + l.txval);
          prevHsn.iamt = round2(prevHsn.iamt + l.iamt);
          prevHsn.camt = round2(prevHsn.camt + l.camt);
          prevHsn.samt = round2(prevHsn.samt + l.samt);
          hsnB2cMap.set(hsnKey, prevHsn);
        }

        if (hasTaxableLine) {
          const itemsList: Gstr1ItemDetail[] = Array.from(rateBucket.values())
            .sort((a, b) => a.rt - b.rt)
            .map((d, idx) => ({
              num: (idx + 1) * 100 + d.rt,
              itm_det: d,
            }));
          const grp = b2clByPos.get(partyPos) ?? [];
          grp.push({
            inum: inv.invoiceNumber,
            idt: toDdMmYyyy(invDate),
            val: round2(inv.summary.grandTotal),
            itms: itemsList,
          });
          b2clByPos.set(partyPos, grp);
        }
      } else {
        // Unregistered B2CS (intra-state or inter-state <= threshold)
        for (const l of lines) {
          if (l.rt === 0) {
            nilExemptTotal = round2(nilExemptTotal + l.txval);
            const nilKey = l.isInterState ? 'INTRB2C' : 'INTRAB2C';
            const prevNil = nilMap.get(nilKey) ?? {
              sply_ty: nilKey,
              nil_amt: 0,
              expt_amt: 0,
              ngsup_amt: 0,
            };
            prevNil.nil_amt = round2(prevNil.nil_amt + l.txval);
            nilMap.set(nilKey, prevNil);
          } else {
            b2csTaxableTotal = round2(b2csTaxableTotal + l.txval);
            totalOutputTax = round2(totalOutputTax + l.iamt + l.camt + l.samt);
            const sply_ty: 'INTRA' | 'INTER' = l.isInterState ? 'INTER' : 'INTRA';
            const b2csKey = `${sply_ty}|${partyPos}|${l.rt}`;
            const prevRow = b2csMap.get(b2csKey) ?? {
              sply_ty,
              pos: partyPos,
              typ: 'OE',
              rt: l.rt,
              txval: 0,
              iamt: 0,
              camt: 0,
              samt: 0,
              csamt: 0,
            };
            prevRow.txval = round2(prevRow.txval + l.txval);
            prevRow.iamt = round2(prevRow.iamt + l.iamt);
            prevRow.camt = round2(prevRow.camt + l.camt);
            prevRow.samt = round2(prevRow.samt + l.samt);
            b2csMap.set(b2csKey, prevRow);
          }

          // Merge HSN + UQC + rate within hsn_b2c
          const hsnKey = `${l.hsn_sc}|${l.uqc}|${l.rt}`;
          const prevHsn = hsnB2cMap.get(hsnKey) ?? {
            num: hsnB2cMap.size + 1,
            hsn_sc: l.hsn_sc,
            desc: l.desc,
            uqc: l.uqc,
            qty: 0,
            rt: l.rt,
            txval: 0,
            iamt: 0,
            camt: 0,
            samt: 0,
            csamt: 0,
          };
          prevHsn.qty = round2(prevHsn.qty + l.qty);
          prevHsn.txval = round2(prevHsn.txval + l.txval);
          prevHsn.iamt = round2(prevHsn.iamt + l.iamt);
          prevHsn.camt = round2(prevHsn.camt + l.camt);
          prevHsn.samt = round2(prevHsn.samt + l.samt);
          hsnB2cMap.set(hsnKey, prevHsn);
        }
      }
    }
  }

  // Track emitted return/note numbers to avoid double-counting when ledger mirrors a Returned bill
  const seenNoteKeys = new Set<string>();
  const addCdnNote = (note: {
    ntty: 'C' | 'D';
    ntNum: string;
    ntDate: string;
    origInvNo?: string;
    origInvDate?: string;
    custGstin?: string;
    posRaw?: string;
    grandTotal: number;
    rateGroups: { rt: number; txval: number; iamt: number; camt: number; samt: number }[];
  }) => {
    const custGstin = (note.custGstin || '').trim().toUpperCase();
    const isB2B = isRegisteredGstin(custGstin);
    const partyPos = resolvePartyPos(custGstin, note.posRaw, supplierPos);
    const taxableSum = round2(note.rateGroups.reduce((s, r) => s + r.txval, 0));
    creditNoteTaxableTotal = round2(creditNoteTaxableTotal + taxableSum);

    const itms: Gstr1ItemDetail[] = note.rateGroups
      .sort((a, b) => a.rt - b.rt)
      .map((d, idx) => ({
        num: (idx + 1) * 100 + d.rt,
        itm_det: { ...d, csamt: 0 },
      }));

    if (isB2B) {
      const grp = cdnrByCtin.get(custGstin) ?? [];
      grp.push({
        ntty: note.ntty,
        nt_num: note.ntNum,
        nt_dt: toDdMmYyyy(note.ntDate),
        inum: note.origInvNo,
        idt: note.origInvDate ? toDdMmYyyy(note.origInvDate) : undefined,
        val: round2(note.grandTotal),
        pos: partyPos,
        rchrg: 'N',
        inv_typ: 'R',
        itms,
      });
      cdnrByCtin.set(custGstin, grp);
    } else {
      const isInterState = partyPos !== supplierPos;
      cdnurList.push({
        typ: isInterState && round2(note.grandTotal) > b2clThreshold ? 'B2CL' : 'B2CS',
        ntty: note.ntty,
        nt_num: note.ntNum,
        nt_dt: toDdMmYyyy(note.ntDate),
        inum: note.origInvNo,
        idt: note.origInvDate ? toDdMmYyyy(note.origInvDate) : undefined,
        val: round2(note.grandTotal),
        pos: partyPos,
        itms,
      });
    }
  };

  // 1) Sales returns from Returned bills
  for (const rInv of returnedInvoices) {
    const rDate = extractMoneyFlowDateOnly(rInv.cancelledAt || rInv.createdAt);
    const custGstin = (rInv.customer?.gstin || '').trim().toUpperCase();
    const partyPos = resolvePartyPos(
      custGstin,
      rInv.placeOfSupply ?? rInv.customer?.placeOfSupply,
      supplierPos,
    );
    const lines = extractNormalizedLinesForInvoice(rInv, productMap, supplierPos, partyPos);
    const rateMap = new Map<
      number,
      { rt: number; txval: number; iamt: number; camt: number; samt: number }
    >();
    for (const l of lines) {
      const prev = rateMap.get(l.rt) ?? { rt: l.rt, txval: 0, iamt: 0, camt: 0, samt: 0 };
      prev.txval = round2(prev.txval + l.txval);
      prev.iamt = round2(prev.iamt + l.iamt);
      prev.camt = round2(prev.camt + l.camt);
      prev.samt = round2(prev.samt + l.samt);
      rateMap.set(l.rt, prev);
    }
    seenNoteKeys.add(rInv.invoiceNumber);
    addCdnNote({
      ntty: 'C',
      ntNum: `CN-${rInv.invoiceNumber}`,
      ntDate: rDate,
      origInvNo: rInv.originalInvoiceNumber ?? rInv.invoiceNumber,
      origInvDate: rInv.originalInvoiceDate ?? extractMoneyFlowDateOnly(rInv.createdAt),
      custGstin,
      posRaw: rInv.placeOfSupply ?? rInv.customer?.placeOfSupply,
      grandTotal: rInv.summary.grandTotal,
      rateGroups: Array.from(rateMap.values()),
    });
  }

  // 2) Customer Ledger Sales Return / Credit Note entries (not already mirrored by Returned invoice)
  for (const entry of params.customerLedger ?? []) {
    if (entry.businessId && entry.businessId !== params.businessId) continue;
    if (entry.status === 'Cancelled') continue;
    if (entry.type !== 'Sales Return' && entry.type !== 'Credit Note') continue;
    const d = extractMoneyFlowDateOnly(entry.date);
    if ((params.fromDate && d < params.fromDate) || (params.toDate && d > params.toDate)) {
      continue;
    }
    const ref = (entry.reference || entry.id).trim();
    if (seenNoteKeys.has(ref) || seenNoteKeys.has(ref.replace(/^CN-/, ''))) continue;

    const cust = customerById.get(entry.customerId);
    const gross = round2(Math.max(entry.credit, entry.debit));
    if (gross <= 0) continue;
    const partyPos = resolvePartyPos(cust?.gstin, cust?.state, supplierPos);
    const split = splitLineTaxByPos(0, supplierPos, partyPos);
    seenNoteKeys.add(ref);
    addCdnNote({
      ntty: 'C',
      ntNum: ref,
      ntDate: d,
      custGstin: cust?.gstin,
      posRaw: cust?.state,
      grandTotal: gross,
      rateGroups: [{ rt: 0, txval: gross, iamt: split.iamt, camt: split.camt, samt: split.samt }],
    });
  }

  // 3) Explicit structured Credit / Debit notes (supports both CN and DN with tax rate breakdown)
  for (const n of params.creditDebitNotes ?? []) {
    const d = extractMoneyFlowDateOnly(n.date);
    if ((params.fromDate && d < params.fromDate) || (params.toDate && d > params.toDate)) {
      continue;
    }
    const partyPos = resolvePartyPos(n.customerGstin, n.placeOfSupply, supplierPos);
    const tx = round2(Math.max(0, n.taxableAmount));
    const rt = Math.max(0, n.taxRate || 0);
    const rawTax = rt > 0 ? round2(tx * (rt / 100)) : 0;
    const split = splitLineTaxByPos(rawTax, supplierPos, partyPos);
    addCdnNote({
      ntty: n.noteType,
      ntNum: n.noteNumber,
      ntDate: d,
      origInvNo: n.originalInvoiceNumber,
      origInvDate: n.originalInvoiceDate,
      custGstin: n.customerGstin,
      posRaw: n.placeOfSupply,
      grandTotal: round2(tx + rawTax),
      rateGroups: [{ rt, txval: tx, iamt: split.iamt, camt: split.camt, samt: split.samt }],
    });
  }

  const b2b: Gstr1B2bPartyGroup[] = Array.from(b2bByCtin.entries()).map(([ctin, invList]) => ({
    ctin,
    inv: invList.sort((a, b) => a.inum.localeCompare(b.inum)),
  }));
  const b2cl: Gstr1B2clGroup[] = Array.from(b2clByPos.entries()).map(([pos, invList]) => ({
    pos,
    inv: invList.sort((a, b) => a.inum.localeCompare(b.inum)),
  }));
  const b2cs = Array.from(b2csMap.values()).sort((a, b) => a.rt - b.rt);
  const cdnr: Gstr1CdnrGroup[] = Array.from(cdnrByCtin.entries()).map(([ctin, nt]) => ({
    ctin,
    nt,
  }));
  const hsn_b2b = Array.from(hsnB2bMap.values()).map((r, i) => ({ ...r, num: i + 1 }));
  const hsn_b2c = Array.from(hsnB2cMap.values()).map((r, i) => ({ ...r, num: i + 1 }));

  const sortedInvNums = inRangeInvoices
    .map((i) => i.invoiceNumber)
    .slice()
    .sort((a, b) => a.localeCompare(b));
  const totalDocs = inRangeInvoices.length;
  const cancelCount = cancelledInvoices.length;
  const netIssue = Math.max(0, totalDocs - cancelCount);

  const payload: Gstr1JsonPayload = {
    schemaVersion: GSTR1_SCHEMA_VERSION,
    gstin: supplierGstin,
    fp,
    version: GSTR1_SCHEMA_VERSION,
    businessId: params.businessId,
    businessName: params.businessName,
    b2b,
    b2cl,
    b2cs,
    cdnr,
    cdnur: cdnurList,
    nil: {
      inv: Array.from(nilMap.values()),
    },
    hsn: {
      hsn_b2b,
      hsn_b2c,
    },
    doc_issue: {
      doc_det:
        totalDocs > 0
          ? [
              {
                doc_num: 1,
                docs: [
                  {
                    num: 1,
                    from: sortedInvNums[0],
                    to: sortedInvNums[sortedInvNums.length - 1],
                    totnum: totalDocs,
                    cancel: cancelCount,
                    net_issue: netIssue,
                  },
                ],
              },
            ]
          : [],
    },
  };

  return {
    payload,
    summary: {
      b2bInvoiceCount: b2b.reduce((s, g) => s + g.inv.length, 0),
      b2bTaxableTotal,
      b2clInvoiceCount: b2cl.reduce((s, g) => s + g.inv.length, 0),
      b2clTaxableTotal,
      b2csTaxableTotal,
      cdnrCount: cdnr.reduce((s, g) => s + g.nt.length, 0),
      cdnurCount: cdnurList.length,
      creditNoteTaxableTotal,
      nilExemptTotal,
      totalTaxableOutward: round2(b2bTaxableTotal + b2clTaxableTotal + b2csTaxableTotal),
      totalOutputTax,
      hsnB2bCount: hsn_b2b.length,
      hsnB2cCount: hsn_b2c.length,
      issuedDocCount: totalDocs,
      cancelledDocCount: cancelCount,
      netDocCount: netIssue,
    },
  };
}

export function buildGstr3bReport(params: {
  businessId: string;
  businessName: string;
  config?: BusinessInvoiceConfig;
  gstinOverride?: string;
  invoices: CompletedBill[];
  purchaseBills: PurchaseBill[];
  items: ManagedProduct[];
  fromDate: string;
  toDate: string;
  filingPeriod?: string;
}): Gstr3bReportResult {
  const supplierGstin = (
    params.gstinOverride ?? getSupplierGstinForConfig(params.config)
  )
    .trim()
    .toUpperCase();
  const supplierPos = requireSupplierStateCode(supplierGstin);
  const retPeriod =
    params.filingPeriod ||
    formatFilingPeriodMmYyyy(params.fromDate);

  const productMap = new Map(
    params.items
      .filter((i) => !i.businessId || i.businessId === params.businessId)
      .map((i) => [i.id, i]),
  );

  // Strict businessId & date range filter on Outward Sales Invoices
  const confirmedInvoices = params.invoices.filter((inv) => {
    if (inv.businessId !== params.businessId) return false;
    if (inv.status === 'Cancelled' || inv.status === 'Returned') return false;
    const d = extractMoneyFlowDateOnly(inv.createdAt);
    return (!params.fromDate || d >= params.fromDate) && (!params.toDate || d <= params.toDate);
  });

  const osup_det: Gstr3bTaxBreakup = { txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
  let osupNilVal = 0;

  for (const inv of confirmedInvoices) {
    const custGstin = (inv.customer?.gstin || '').trim().toUpperCase();
    const partyPos = resolvePartyPos(
      custGstin,
      inv.placeOfSupply ?? inv.customer?.placeOfSupply,
      supplierPos,
    );
    const lines = extractNormalizedLinesForInvoice(inv, productMap, supplierPos, partyPos);

    for (const l of lines) {
      if (l.rt === 0) {
        osupNilVal = round2(osupNilVal + l.txval);
      } else {
        osup_det.txval = round2(osup_det.txval + l.txval);
        osup_det.iamt = round2(osup_det.iamt + l.iamt);
        osup_det.camt = round2(osup_det.camt + l.camt);
        osup_det.samt = round2(osup_det.samt + l.samt);
      }
    }
  }

  // Strict businessId & date range filter on Eligible ITC from Confirmed Purchase Bills
  const confirmedPurchases = params.purchaseBills.filter((pb) => {
    if (pb.businessId !== params.businessId) return false;
    if (pb.status !== 'Confirmed') return false;
    const d = extractMoneyFlowDateOnly(pb.billDate);
    return (!params.fromDate || d >= params.fromDate) && (!params.toDate || d <= params.toDate);
  });

  let itcIamt = 0;
  let itcCamt = 0;
  let itcSamt = 0;

  for (const pb of confirmedPurchases) {
    const vendorPos = resolvePartyPos(pb.vendorGstin, undefined, supplierPos);
    const rawGst =
      pb.gstTotal > 0
        ? pb.gstTotal
        : pb.lines.reduce((s, l) => s + (l.gstAmount || 0), 0);
    if (rawGst <= 0) continue;

    const split = splitLineTaxByPos(rawGst, supplierPos, vendorPos);
    itcIamt = round2(itcIamt + split.iamt);
    itcCamt = round2(itcCamt + split.camt);
    itcSamt = round2(itcSamt + split.samt);
  }

  const outwardTotal = round2(osup_det.iamt + osup_det.camt + osup_det.samt);
  const itcTotal = round2(itcIamt + itcCamt + itcSamt);

  const netIamt = Math.max(0, round2(osup_det.iamt - itcIamt));
  const netCamt = Math.max(0, round2(osup_det.camt - itcCamt));
  const netSamt = Math.max(0, round2(osup_det.samt - itcSamt));
  const netTotal = round2(netIamt + netCamt + netSamt);

  const excIamt = Math.max(0, round2(itcIamt - osup_det.iamt));
  const excCamt = Math.max(0, round2(itcCamt - osup_det.camt));
  const excSamt = Math.max(0, round2(itcSamt - osup_det.samt));
  const excTotal = round2(excIamt + excCamt + excSamt);

  const payload: Gstr3bJsonPayload = {
    schemaVersion: GSTR3B_SCHEMA_VERSION,
    gstin: supplierGstin,
    ret_period: retPeriod,
    version: GSTR3B_SCHEMA_VERSION,
    businessId: params.businessId,
    businessName: params.businessName,
    sup_details: {
      osup_det,
      osup_zero: { txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 },
      osup_nil_exmp: { txval: osupNilVal },
      isup_rev: { txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 },
      osup_nongst: { txval: 0 },
    },
    itc_elg: {
      itc_avl: [
        {
          ty: 'OTH',
          iamt: itcIamt,
          camt: itcCamt,
          samt: itcSamt,
          csamt: 0,
        },
      ],
      itc_net: {
        iamt: itcIamt,
        camt: itcCamt,
        samt: itcSamt,
        csamt: 0,
      },
    },
    tax_pmt: {
      outwardTax: {
        iamt: osup_det.iamt,
        camt: osup_det.camt,
        samt: osup_det.samt,
        csamt: 0,
        total: outwardTotal,
      },
      itcAvailable: {
        iamt: itcIamt,
        camt: itcCamt,
        samt: itcSamt,
        csamt: 0,
        total: itcTotal,
      },
      netPayable: {
        iamt: netIamt,
        camt: netCamt,
        samt: netSamt,
        csamt: 0,
        total: netTotal,
      },
      excessItcCredit: {
        iamt: excIamt,
        camt: excCamt,
        samt: excSamt,
        csamt: 0,
        total: excTotal,
      },
    },
  };

  return {
    payload,
    summary: {
      confirmedInvoiceCount: confirmedInvoices.length,
      confirmedPurchaseCount: confirmedPurchases.length,
      outwardTaxableValue: osup_det.txval,
      outwardNilExemptValue: osupNilVal,
      outwardTaxTotal: outwardTotal,
      itcTotal,
      netTaxPayableTotal: netTotal,
      excessCreditTotal: excTotal,
    },
  };
}

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsvLine(cols: (string | number)[]): string {
  return cols.map(escapeCsvCell).join(',');
}

/**
 * Generates a standalone Excel/CSV export strictly for GSTR-1 (never includes GSTR-3B).
 */
export function generateGstr1Csv(report: Gstr1ReportResult): string {
  const p = report.payload;
  const lines: string[] = [
    toCsvLine(['GSTR-1 Return Export', p.businessName, p.businessId, 'GSTIN', p.gstin || 'UNREGISTERED', 'FP', p.fp]),
    '',
    toCsvLine(['SECTION', 'TYPE/CTIN', 'INV/HSN', 'DATE/UQC', 'POS', 'QTY', 'RATE %', 'TAXABLE VALUE', 'IGST', 'CGST', 'SGST', 'TOTAL VALUE']),
  ];

  for (const grp of p.b2b) {
    for (const inv of grp.inv) {
      for (const itm of inv.itms) {
        lines.push(
          toCsvLine([
            'B2B',
            grp.ctin,
            inv.inum,
            inv.idt,
            inv.pos,
            '',
            itm.itm_det.rt,
            itm.itm_det.txval,
            itm.itm_det.iamt,
            itm.itm_det.camt,
            itm.itm_det.samt,
            inv.val,
          ]),
        );
      }
    }
  }

  for (const grp of p.b2cl) {
    for (const inv of grp.inv) {
      for (const itm of inv.itms) {
        lines.push(
          toCsvLine([
            'B2CL',
            'INTER',
            inv.inum,
            inv.idt,
            grp.pos,
            '',
            itm.itm_det.rt,
            itm.itm_det.txval,
            itm.itm_det.iamt,
            itm.itm_det.camt,
            itm.itm_det.samt,
            inv.val,
          ]),
        );
      }
    }
  }

  for (const row of p.b2cs) {
    lines.push(
      toCsvLine([
        'B2CS',
        row.sply_ty,
        'OE',
        '',
        row.pos,
        '',
        row.rt,
        row.txval,
        row.iamt,
        row.camt,
        row.samt,
        round2(row.txval + row.iamt + row.camt + row.samt),
      ]),
    );
  }

  for (const grp of p.cdnr) {
    for (const nt of grp.nt) {
      for (const itm of nt.itms) {
        lines.push(
          toCsvLine([
            'CDNR',
            `${grp.ctin} (${nt.ntty})`,
            nt.nt_num,
            nt.nt_dt,
            nt.pos,
            '',
            itm.itm_det.rt,
            itm.itm_det.txval,
            itm.itm_det.iamt,
            itm.itm_det.camt,
            itm.itm_det.samt,
            nt.val,
          ]),
        );
      }
    }
  }

  for (const nt of p.cdnur) {
    for (const itm of nt.itms) {
      lines.push(
        toCsvLine([
          'CDNUR',
          `${nt.typ} (${nt.ntty})`,
          nt.nt_num,
          nt.nt_dt,
          nt.pos,
          '',
          itm.itm_det.rt,
          itm.itm_det.txval,
          itm.itm_det.iamt,
          itm.itm_det.camt,
          itm.itm_det.samt,
          nt.val,
        ]),
      );
    }
  }

  for (const row of p.nil.inv) {
    lines.push(
      toCsvLine([
        'NIL_EXEMPT',
        row.sply_ty,
        '',
        '',
        '',
        '',
        0,
        row.nil_amt,
        0,
        0,
        0,
        row.nil_amt,
      ]),
    );
  }

  for (const h of p.hsn.hsn_b2b) {
    lines.push(
      toCsvLine([
        'HSN_B2B',
        h.desc,
        h.hsn_sc,
        h.uqc,
        '',
        h.qty,
        h.rt,
        h.txval,
        h.iamt,
        h.camt,
        h.samt,
        round2(h.txval + h.iamt + h.camt + h.samt),
      ]),
    );
  }

  for (const h of p.hsn.hsn_b2c) {
    lines.push(
      toCsvLine([
        'HSN_B2C',
        h.desc,
        h.hsn_sc,
        h.uqc,
        '',
        h.qty,
        h.rt,
        h.txval,
        h.iamt,
        h.camt,
        h.samt,
        round2(h.txval + h.iamt + h.camt + h.samt),
      ]),
    );
  }

  for (const docDet of p.doc_issue.doc_det) {
    for (const d of docDet.docs) {
      lines.push(
        toCsvLine([
          'DOC_ISSUE',
          'Invoices for outward supply',
          `${d.from} to ${d.to}`,
          `Total: ${d.totnum}`,
          `Cancelled: ${d.cancel}`,
          d.net_issue,
          '',
          '',
          '',
          '',
          '',
          '',
        ]),
      );
    }
  }

  return lines.join('\r\n');
}

/**
 * Generates a standalone Excel/CSV export strictly for GSTR-3B (never includes GSTR-1).
 */
export function generateGstr3bCsv(report: Gstr3bReportResult): string {
  const p = report.payload;
  const lines: string[] = [
    toCsvLine(['GSTR-3B Summary Export', p.businessName, p.businessId, 'GSTIN', p.gstin || 'UNREGISTERED', 'Period', p.ret_period]),
    '',
    toCsvLine(['TABLE', 'DESCRIPTION', 'TAXABLE VALUE', 'IGST', 'CGST', 'SGST', 'CESS', 'TOTAL TAX']),
    toCsvLine([
      '3.1(a)',
      'Outward taxable supplies (other than zero rated, nil rated, exempted)',
      p.sup_details.osup_det.txval,
      p.sup_details.osup_det.iamt,
      p.sup_details.osup_det.camt,
      p.sup_details.osup_det.samt,
      p.sup_details.osup_det.csamt,
      p.tax_pmt.outwardTax.total,
    ]),
    toCsvLine([
      '3.1(c)',
      'Other outward supplies (Nil rated, exempted)',
      p.sup_details.osup_nil_exmp.txval,
      0,
      0,
      0,
      0,
      0,
    ]),
    toCsvLine([
      '4(A)(5)',
      'All other Eligible ITC (from Confirmed Purchases)',
      '',
      p.itc_elg.itc_net.iamt,
      p.itc_elg.itc_net.camt,
      p.itc_elg.itc_net.samt,
      p.itc_elg.itc_net.csamt,
      p.tax_pmt.itcAvailable.total,
    ]),
    toCsvLine([
      '6.1',
      'Net Tax Payable (Outward Tax minus Eligible ITC)',
      '',
      p.tax_pmt.netPayable.iamt,
      p.tax_pmt.netPayable.camt,
      p.tax_pmt.netPayable.samt,
      p.tax_pmt.netPayable.csamt,
      p.tax_pmt.netPayable.total,
    ]),
    toCsvLine([
      '6.1(Credit)',
      'Excess ITC Credit Carried Forward',
      '',
      p.tax_pmt.excessItcCredit.iamt,
      p.tax_pmt.excessItcCredit.camt,
      p.tax_pmt.excessItcCredit.samt,
      p.tax_pmt.excessItcCredit.csamt,
      p.tax_pmt.excessItcCredit.total,
    ]),
  ];

  return lines.join('\r\n');
}
