import { BusinessInvoiceConfig } from '../types/adminSettings';
import { CompletedBill } from '../types/billing';
import { ManagedProduct, PurchaseBill } from '../types/inventory';
import { calculateLineMetrics, round2 } from './billing';
import { extractMoneyFlowDateOnly } from './moneyFlowLogic';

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

export interface Gstr1JsonPayload {
  gstin: string;
  fp: string; // MMYYYY e.g. "112026"
  version: string;
  businessId: string;
  businessName: string;
  b2b: Gstr1B2bPartyGroup[];
  b2cs: Gstr1B2csRow[];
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
    b2csTaxableTotal: number;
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

function resolveStateCode(gstin: string | undefined, fallback = '33'): string {
  const cleaned = (gstin || '').trim().toUpperCase();
  if (/^\d{2}[A-Z0-9]{13}$/.test(cleaned)) {
    return cleaned.slice(0, 2);
  }
  return fallback;
}

function isRegisteredGstin(gstin: string | undefined): boolean {
  const cleaned = (gstin || '').trim().toUpperCase();
  return cleaned.length === 15 && /^\d{2}[A-Z0-9]{13}$/.test(cleaned);
}

function getSupplierGstinForConfig(config?: BusinessInvoiceConfig): string {
  return (config?.templates?.a4?.gstin || config?.templates?.thermal80?.gstin || '')
    .trim()
    .toUpperCase();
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
}): Gstr1ReportResult {
  const supplierGstin = (
    params.gstinOverride ?? getSupplierGstinForConfig(params.config)
  )
    .trim()
    .toUpperCase();
  const supplierPos = resolveStateCode(supplierGstin, '33');
  const fp =
    params.filingPeriod ||
    formatFilingPeriodMmYyyy(params.fromDate);

  const productMap = new Map(
    params.items
      .filter((i) => !i.businessId || i.businessId === params.businessId)
      .map((i) => [i.id, i]),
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
  const cancelledInvoices = inRangeInvoices.filter((inv) => inv.status === 'Cancelled');

  const b2bByCtin = new Map<string, Gstr1B2bInvoice[]>();
  const b2csMap = new Map<string, Gstr1B2csRow>();
  const nilMap = new Map<
    'INTRB2B' | 'INTRAB2B' | 'INTRB2C' | 'INTRAB2C',
    { sply_ty: 'INTRB2B' | 'INTRAB2B' | 'INTRB2C' | 'INTRAB2C'; nil_amt: number; expt_amt: number; ngsup_amt: number }
  >();
  const hsnB2bMap = new Map<string, Gstr1HsnRow>();
  const hsnB2cMap = new Map<string, Gstr1HsnRow>();

  let b2bTaxableTotal = 0;
  let b2csTaxableTotal = 0;
  let nilExemptTotal = 0;
  let totalOutputTax = 0;

  for (const inv of activeInvoices) {
    const invDate = extractMoneyFlowDateOnly(inv.createdAt);
    const custGstin = (inv.customer?.gstin || '').trim().toUpperCase();
    const isB2B = isRegisteredGstin(custGstin);
    const partyPos = isB2B ? resolveStateCode(custGstin, supplierPos) : supplierPos;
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
      // Unregistered B2C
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

  const b2b: Gstr1B2bPartyGroup[] = Array.from(b2bByCtin.entries()).map(([ctin, invList]) => ({
    ctin,
    inv: invList.sort((a, b) => a.inum.localeCompare(b.inum)),
  }));
  const b2cs = Array.from(b2csMap.values()).sort((a, b) => a.rt - b.rt);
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
    gstin: supplierGstin,
    fp,
    version: 'GST3.1.6',
    businessId: params.businessId,
    businessName: params.businessName,
    b2b,
    b2cs,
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
      b2csTaxableTotal,
      nilExemptTotal,
      totalTaxableOutward: round2(b2bTaxableTotal + b2csTaxableTotal),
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
  const supplierPos = resolveStateCode(supplierGstin, '33');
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
    const partyPos = isRegisteredGstin(custGstin)
      ? resolveStateCode(custGstin, supplierPos)
      : supplierPos;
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
    const vendorPos = isRegisteredGstin(pb.vendorGstin)
      ? resolveStateCode(pb.vendorGstin, supplierPos)
      : supplierPos;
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
    gstin: supplierGstin,
    ret_period: retPeriod,
    version: 'GSTR3B-v1.0',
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
