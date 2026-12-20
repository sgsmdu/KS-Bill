import { BusinessInvoiceConfig, TallyLedgerMapping } from '../types/adminSettings';
import { CompletedBill } from '../types/billing';
import { CustomerRecord, VendorRecord } from '../types/directory';
import { ManagedProduct, PurchaseBill } from '../types/inventory';
import { createDefaultTallyLedgerMapping } from './adminSettings';
import { calculateLineMetrics, round2 } from './billing';
import {
  extractStateCodeFromPos,
  normalizeGstUqc,
  requireSupplierStateCode,
} from './gstReturns';
import { extractMoneyFlowDateOnly } from './moneyFlowLogic';

export interface TallyExportInput {
  businessId: string;
  businessName: string;
  gstType: 'with_gst' | 'without_gst';
  config?: BusinessInvoiceConfig;
  gstinOverride?: string;
  ledgerMapping?: Partial<TallyLedgerMapping>;
  items: ManagedProduct[];
  customers: CustomerRecord[];
  vendors: VendorRecord[];
  invoices: CompletedBill[];
  purchaseBills: PurchaseBill[];
  fromDate: string;
  toDate: string;
  /** Default false: excludes Cancelled/Returned bills so reissued numbers never duplicate in Tally */
  includeCancelledAsTallyCancelled?: boolean;
}

export interface TallyExportSummary {
  businessId: string;
  businessName: string;
  gstType: 'with_gst' | 'without_gst';
  fromDate: string;
  toDate: string;
  partyLedgerCount: number;
  stockItemCount: number;
  taxLedgerCount: number;
  salesVoucherCount: number;
  purchaseVoucherCount: number;
  cancelledExcludedCount: number;
  cancelledMarkedCount: number;
  totalSalesAmount: number;
  totalPurchaseAmount: number;
}

export interface TallyXmlBuildResult {
  xml: string;
  summary: TallyExportSummary;
}

export function escapeTallyXml(value: string | number | undefined | null): string {
  const cleaned = String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toTallyDate(isoDate: string): string {
  return isoDate.replace(/-/g, '').slice(0, 8);
}

export function resolveTallyLedgerMapping(
  config?: BusinessInvoiceConfig,
  override?: Partial<TallyLedgerMapping>,
): TallyLedgerMapping {
  const defaults = createDefaultTallyLedgerMapping();
  const base = config?.tallyLedgerMapping ?? {};
  const merged = { ...defaults, ...base, ...override };
  return {
    sales: merged.sales.trim() || defaults.sales,
    purchase: merged.purchase.trim() || defaults.purchase,
    cgst: merged.cgst.trim() || defaults.cgst,
    sgst: merged.sgst.trim() || defaults.sgst,
    igst: merged.igst.trim() || defaults.igst,
    roundOff: merged.roundOff.trim() || defaults.roundOff,
    discount: merged.discount.trim() || defaults.discount,
    cash: merged.cash.trim() || defaults.cash,
    bank: merged.bank.trim() || defaults.bank,
  };
}

function isValidGstin(gstin: string | undefined): boolean {
  const c = (gstin || '').trim().toUpperCase();
  return c.length === 15 && /^\d{2}[A-Z0-9]{13}$/.test(c);
}

function resolvePartyStateCode(
  gstin: string | undefined,
  placeOfSupply: string | undefined,
  supplierPos: string,
): string {
  const c = (gstin || '').trim().toUpperCase();
  if (/^\d{2}[A-Z0-9]{13}$/.test(c)) return c.slice(0, 2);
  const explicit = extractStateCodeFromPos(placeOfSupply);
  return explicit || supplierPos;
}

function getSupplierGstin(input: TallyExportInput): string {
  if (input.gstType === 'without_gst') return '';
  return (
    input.gstinOverride ??
    input.config?.templates?.a4?.gstin ??
    input.config?.templates?.thermal80?.gstin ??
    ''
  )
    .trim()
    .toUpperCase();
}

function ledgerBlock(params: {
  name: string;
  parent: string;
  gstin?: string;
  phone?: string;
  gstApplicable?: boolean;
  taxType?: 'GST';
  dutyHead?: 'Central Tax' | 'State Tax' | 'Integrated Tax';
}): string {
  const nameEsc = escapeTallyXml(params.name);
  const parentEsc = escapeTallyXml(params.parent);
  const lines = [
    `      <LEDGER NAME="${nameEsc}" ACTION="Create">`,
    `        <NAME>${nameEsc}</NAME>`,
    `        <PARENT>${parentEsc}</PARENT>`,
  ];
  if (params.taxType && params.dutyHead) {
    lines.push(`        <TAXTYPE>${params.taxType}</TAXTYPE>`);
    lines.push(`        <GSTDUTYHEAD>${params.dutyHead}</GSTDUTYHEAD>`);
  }
  if (params.gstApplicable !== undefined) {
    lines.push(
      `        <GSTAPPLICABLE>${params.gstApplicable ? '&#4; Applicable' : '&#4; Not Applicable'}</GSTAPPLICABLE>`,
    );
  }
  if (params.gstin && isValidGstin(params.gstin)) {
    lines.push(`        <PARTYGSTIN>${escapeTallyXml(params.gstin.toUpperCase())}</PARTYGSTIN>`);
    lines.push(`        <GSTREGISTRATIONTYPE>Regular</GSTREGISTRATIONTYPE>`);
  } else if (params.parent === 'Sundry Debtors' || params.parent === 'Sundry Creditors') {
    lines.push(`        <GSTREGISTRATIONTYPE>Unregistered/Consumer</GSTREGISTRATIONTYPE>`);
  }
  if (params.phone) {
    lines.push(`        <LEDGERPHONE>${escapeTallyXml(params.phone)}</LEDGERPHONE>`);
  }
  lines.push(`      </LEDGER>`);
  return lines.join('\n');
}

export function buildTallyPrimeXml(input: TallyExportInput): TallyXmlBuildResult {
  const bizId = input.businessId;
  const companyName = input.businessName.trim() || bizId;
  const isWithGst = input.gstType === 'with_gst';
  const supplierGstin = getSupplierGstin(input);
  const supplierPos = isWithGst ? requireSupplierStateCode(supplierGstin) : '';
  const mapping = resolveTallyLedgerMapping(input.config, input.ledgerMapping);

  // Strict per-business scoping
  const scopedItems = input.items.filter((i) => !i.businessId || i.businessId === bizId);
  const itemMap = new Map(scopedItems.map((i) => [i.id, i]));
  const scopedCustomers = input.customers.filter((c) => !c.businessId || c.businessId === bizId);
  const scopedVendors = input.vendors.filter((v) => !v.businessId || v.businessId === bizId);

  const inRangeInvoices = input.invoices.filter((inv) => {
    if (inv.businessId !== bizId) return false;
    const d = extractMoneyFlowDateOnly(inv.createdAt);
    return (!input.fromDate || d >= input.fromDate) && (!input.toDate || d <= input.toDate);
  });

  const inRangePurchases = input.purchaseBills.filter((pb) => {
    if (pb.businessId !== bizId) return false;
    if (pb.status !== 'Confirmed') return false;
    const d = extractMoneyFlowDateOnly(pb.billDate);
    return (!input.fromDate || d >= input.fromDate) && (!input.toDate || d <= input.toDate);
  });

  const activeInvoices = inRangeInvoices.filter(
    (inv) => inv.status !== 'Cancelled' && inv.status !== 'Returned',
  );
  const cancelledInvoices = inRangeInvoices.filter((inv) => inv.status === 'Cancelled');

  // Collect all unique Stock Items, Units, and Party Ledgers referenced in masters/vouchers
  const unitSet = new Set<string>();
  const stockMasterMap = new Map<
    string,
    { name: string; uqc: string; hsn: string; rate: number }
  >();
  for (const item of scopedItems) {
    const uqc = normalizeGstUqc(item.unit);
    unitSet.add(uqc);
    stockMasterMap.set(item.name, {
      name: item.name,
      uqc,
      hsn: (item.hsnCode || '').trim(),
      rate: isWithGst ? item.taxRate || 0 : 0,
    });
  }

  const partyLedgerMap = new Map<
    string,
    { name: string; parent: 'Sundry Debtors' | 'Sundry Creditors'; gstin?: string; phone?: string }
  >();
  for (const c of scopedCustomers) {
    if (c.name.trim()) {
      partyLedgerMap.set(`D:${c.name.trim()}`, {
        name: c.name.trim(),
        parent: 'Sundry Debtors',
        gstin: isWithGst ? c.gstin : undefined,
        phone: c.phone,
      });
    }
  }
  for (const v of scopedVendors) {
    if (v.name.trim()) {
      partyLedgerMap.set(`C:${v.name.trim()}`, {
        name: v.name.trim(),
        parent: 'Sundry Creditors',
        gstin: isWithGst ? v.gstin : undefined,
        phone: v.phone,
      });
    }
  }

  let hasCgstSgst = false;
  let hasIgst = false;
  let hasRoundOff = false;

  const salesVoucherXmlBlocks: string[] = [];
  let totalSalesAmount = 0;

  for (const inv of activeInvoices) {
    const invDate = toTallyDate(extractMoneyFlowDateOnly(inv.createdAt));
    const custName = (inv.customer?.name || 'Cash Bill').trim();
    const custGstin = isWithGst ? (inv.customer?.gstin || '').trim().toUpperCase() : '';
    const isCashWalkIn =
      custName.toLowerCase() === 'cash bill' && inv.paymentMethod !== 'Credit';
    const partyLedgerName = isCashWalkIn
      ? inv.paymentMethod === 'Cash'
        ? mapping.cash
        : mapping.bank
      : custName;

    if (!isCashWalkIn && !partyLedgerMap.has(`D:${partyLedgerName}`)) {
      partyLedgerMap.set(`D:${partyLedgerName}`, {
        name: partyLedgerName,
        parent: 'Sundry Debtors',
        gstin: custGstin || undefined,
        phone: inv.customer?.phone,
      });
    }

    const partyPos = isWithGst
      ? resolvePartyStateCode(
          custGstin,
          inv.placeOfSupply ?? inv.customer?.placeOfSupply,
          supplierPos,
        )
      : '';
    const isInterState =
      isWithGst && Boolean(partyPos && supplierPos && partyPos !== supplierPos);

    // Normalize lines using bill discount proportion matching calculateBillSummary
    const rawLineMetrics = inv.items.map((line) => ({
      line,
      metrics: calculateLineMetrics(line, isWithGst && inv.taxEnabled),
    }));
    const preDiscTaxable = rawLineMetrics.reduce((s, r) => s + r.metrics.taxableAmount, 0);
    const billDiscAmt = inv.summary?.billDiscountAmount ?? 0;
    const factor =
      billDiscAmt > 0 && preDiscTaxable > 0
        ? Math.max(0, 1 - billDiscAmt / preDiscTaxable)
        : 1;

    const invEntriesXml: string[] = [];
    let voucherTaxable = 0;
    let voucherTax = 0;

    for (const { line, metrics } of rawLineMetrics) {
      const cat = itemMap.get(line.productId);
      const stockName = (cat?.name || line.name || 'Item').trim();
      const uqc = normalizeGstUqc(line.unit);
      unitSet.add(uqc);
      if (!stockMasterMap.has(stockName)) {
        stockMasterMap.set(stockName, {
          name: stockName,
          uqc,
          hsn: (cat?.hsnCode || '').trim(),
          rate: isWithGst && inv.taxEnabled ? line.taxRate : 0,
        });
      }

      const lineTaxable = round2(metrics.taxableAmount * factor);
      const lineRate = isWithGst && inv.taxEnabled ? Math.max(0, line.taxRate || 0) : 0;
      const lineTax = lineRate > 0 ? round2(lineTaxable * (lineRate / 100)) : 0;
      voucherTaxable = round2(voucherTaxable + lineTaxable);
      voucherTax = round2(voucherTax + lineTax);

      const unitPriceEffective =
        line.qty > 0 ? round2(lineTaxable / line.qty) : line.rate;
      const qtyStr = `${line.qty} ${escapeTallyXml(uqc)}`;

      invEntriesXml.push(
        [
          `          <ALLINVENTORYENTRIES.LIST>`,
          `            <STOCKITEMNAME>${escapeTallyXml(stockName)}</STOCKITEMNAME>`,
          `            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>`,
          `            <RATE>${unitPriceEffective.toFixed(2)}/${escapeTallyXml(uqc)}</RATE>`,
          `            <AMOUNT>${lineTaxable.toFixed(2)}</AMOUNT>`,
          `            <ACTUALQTY>${qtyStr}</ACTUALQTY>`,
          `            <BILLEDQTY>${qtyStr}</BILLEDQTY>`,
          `          </ALLINVENTORYENTRIES.LIST>`,
        ].join('\n'),
      );
    }

    const igstAmt = isInterState ? voucherTax : 0;
    const cgstAmt = isInterState ? 0 : round2(voucherTax / 2);
    const sgstAmt = isInterState ? 0 : round2(voucherTax - cgstAmt);
    if (igstAmt > 0) hasIgst = true;
    if (cgstAmt > 0 || sgstAmt > 0) hasCgstSgst = true;

    const grandTotal = round2(inv.summary?.grandTotal ?? voucherTaxable + voucherTax);
    const exactCreditTotal = round2(voucherTaxable + igstAmt + cgstAmt + sgstAmt);
    const roundOffAmt = round2(grandTotal - exactCreditTotal);
    if (Math.abs(roundOffAmt) > 0) hasRoundOff = true;
    const discountLedgerAmt = round2(inv.summary?.billDiscountAmount ?? 0);

    totalSalesAmount = round2(totalSalesAmount + grandTotal);

    const ledgerEntries: string[] = [
      // Party Debit (negative amount = Debit in Tally XML)
      [
        `          <LEDGERENTRIES.LIST>`,
        `            <LEDGERNAME>${escapeTallyXml(partyLedgerName)}</LEDGERNAME>`,
        `            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>`,
        `            <ISPARTYLEDGER>Yes</ISPARTYLEDGER>`,
        `            <AMOUNT>-${grandTotal.toFixed(2)}</AMOUNT>`,
        `          </LEDGERENTRIES.LIST>`,
      ].join('\n'),
      // Sales Account Credit (positive amount = Credit in Tally XML)
      [
        `          <LEDGERENTRIES.LIST>`,
        `            <LEDGERNAME>${escapeTallyXml(mapping.sales)}</LEDGERNAME>`,
        `            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>`,
        `            <AMOUNT>${round2(voucherTaxable + discountLedgerAmt).toFixed(2)}</AMOUNT>`,
        `          </LEDGERENTRIES.LIST>`,
      ].join('\n'),
    ];

    if (discountLedgerAmt > 0) {
      ledgerEntries.push(
        [
          `          <LEDGERENTRIES.LIST>`,
          `            <LEDGERNAME>${escapeTallyXml(mapping.discount)}</LEDGERNAME>`,
          `            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>`,
          `            <AMOUNT>-${discountLedgerAmt.toFixed(2)}</AMOUNT>`,
          `          </LEDGERENTRIES.LIST>`,
        ].join('\n'),
      );
    }

    if (igstAmt > 0) {
      ledgerEntries.push(
        [
          `          <LEDGERENTRIES.LIST>`,
          `            <LEDGERNAME>${escapeTallyXml(mapping.igst)}</LEDGERNAME>`,
          `            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>`,
          `            <AMOUNT>${igstAmt.toFixed(2)}</AMOUNT>`,
          `          </LEDGERENTRIES.LIST>`,
        ].join('\n'),
      );
    }
    if (cgstAmt > 0) {
      ledgerEntries.push(
        [
          `          <LEDGERENTRIES.LIST>`,
          `            <LEDGERNAME>${escapeTallyXml(mapping.cgst)}</LEDGERNAME>`,
          `            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>`,
          `            <AMOUNT>${cgstAmt.toFixed(2)}</AMOUNT>`,
          `          </LEDGERENTRIES.LIST>`,
        ].join('\n'),
      );
    }
    if (sgstAmt > 0) {
      ledgerEntries.push(
        [
          `          <LEDGERENTRIES.LIST>`,
          `            <LEDGERNAME>${escapeTallyXml(mapping.sgst)}</LEDGERNAME>`,
          `            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>`,
          `            <AMOUNT>${sgstAmt.toFixed(2)}</AMOUNT>`,
          `          </LEDGERENTRIES.LIST>`,
        ].join('\n'),
      );
    }
    if (Math.abs(roundOffAmt) > 0) {
      const isCredit = roundOffAmt > 0;
      ledgerEntries.push(
        [
          `          <LEDGERENTRIES.LIST>`,
          `            <LEDGERNAME>${escapeTallyXml(mapping.roundOff)}</LEDGERNAME>`,
          `            <ISDEEMEDPOSITIVE>${isCredit ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>`,
          `            <AMOUNT>${isCredit ? roundOffAmt.toFixed(2) : `-${Math.abs(roundOffAmt).toFixed(2)}`}</AMOUNT>`,
          `          </LEDGERENTRIES.LIST>`,
        ].join('\n'),
      );
    }

    const narrationParts = [
      inv.reissuedFromInvoiceNumber
        ? `Reissued from ${inv.reissuedFromInvoiceNumber}`
        : '',
      inv.note || '',
    ].filter(Boolean);

    salesVoucherXmlBlocks.push(
      [
        `      <VOUCHER REMOTEID="${escapeTallyXml(`${bizId}-SALES-${inv.invoiceNumber}`)}" VCHTYPE="Sales" ACTION="Create">`,
        `        <DATE>${invDate}</DATE>`,
        `        <GUID>${escapeTallyXml(`${bizId}-SALES-${inv.id || inv.invoiceNumber}`)}</GUID>`,
        `        <NARRATION>${escapeTallyXml(narrationParts.join(' | ') || `Sales ${inv.paymentMethod}`)}</NARRATION>`,
        `        <PARTYLEDGERNAME>${escapeTallyXml(partyLedgerName)}</PARTYLEDGERNAME>`,
        custGstin ? `        <PARTYGSTIN>${escapeTallyXml(custGstin)}</PARTYGSTIN>` : '',
        `        <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>`,
        `        <VOUCHERNUMBER>${escapeTallyXml(inv.invoiceNumber)}</VOUCHERNUMBER>`,
        `        <PERSISTEDVIEW>Invoice Voucher View</PERSISTEDVIEW>`,
        ...ledgerEntries,
        ...invEntriesXml,
        `      </VOUCHER>`,
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }

  // Optional Tally-native Cancelled vouchers (marked ISCANCELLED=Yes, distinct suffix so reissued numbers never collide)
  let cancelledMarkedCount = 0;
  const cancelledExcludedCount = input.includeCancelledAsTallyCancelled
    ? 0
    : cancelledInvoices.length;

  if (input.includeCancelledAsTallyCancelled) {
    for (const cInv of cancelledInvoices) {
      cancelledMarkedCount += 1;
      const cDate = toTallyDate(extractMoneyFlowDateOnly(cInv.createdAt));
      const cancelNote = [
        '[CANCELLED]',
        cInv.cancellationReason || 'Cancelled invoice',
        cInv.reissuedToInvoiceNumber
          ? `(Reissued as ${cInv.reissuedToInvoiceNumber})`
          : '',
      ]
        .filter(Boolean)
        .join(' ');

      salesVoucherXmlBlocks.push(
        [
          `      <VOUCHER REMOTEID="${escapeTallyXml(`${bizId}-CANCELLED-${cInv.invoiceNumber}`)}" VCHTYPE="Sales" ACTION="Create">`,
          `        <DATE>${cDate}</DATE>`,
          `        <GUID>${escapeTallyXml(`${bizId}-CANCELLED-${cInv.id || cInv.invoiceNumber}`)}</GUID>`,
          `        <ISCANCELLED>Yes</ISCANCELLED>`,
          `        <NARRATION>${escapeTallyXml(cancelNote)}</NARRATION>`,
          `        <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>`,
          `        <VOUCHERNUMBER>${escapeTallyXml(`${cInv.invoiceNumber}-CANCELLED`)}</VOUCHERNUMBER>`,
          `      </VOUCHER>`,
        ].join('\n'),
      );
    }
  }

  // Purchase Vouchers (Confirmed purchase bills)
  const purchaseVoucherXmlBlocks: string[] = [];
  let totalPurchaseAmount = 0;

  for (const pb of inRangePurchases) {
    const pbDate = toTallyDate(extractMoneyFlowDateOnly(pb.billDate));
    const vendorName = pb.vendorName.trim() || 'Sundry Creditor';
    const vendorGstin = isWithGst ? (pb.vendorGstin || '').trim().toUpperCase() : '';

    if (!partyLedgerMap.has(`C:${vendorName}`)) {
      partyLedgerMap.set(`C:${vendorName}`, {
        name: vendorName,
        parent: 'Sundry Creditors',
        gstin: vendorGstin || undefined,
        phone: pb.vendorPhone,
      });
    }

    const vendorPos = isWithGst
      ? resolvePartyStateCode(vendorGstin, undefined, supplierPos)
      : '';
    const isInterState =
      isWithGst && Boolean(vendorPos && supplierPos && vendorPos !== supplierPos);

    const pbTaxable = round2(
      Math.max(0, pb.subtotal - pb.discountTotal + pb.otherCharges),
    );
    const pbGst = isWithGst ? round2(Math.max(0, pb.gstTotal)) : 0;
    const pbGrandTotal = round2(pb.grandTotal > 0 ? pb.grandTotal : pbTaxable + pbGst);

    const igstAmt = isInterState ? pbGst : 0;
    const cgstAmt = isInterState ? 0 : round2(pbGst / 2);
    const sgstAmt = isInterState ? 0 : round2(pbGst - cgstAmt);
    if (igstAmt > 0) hasIgst = true;
    if (cgstAmt > 0 || sgstAmt > 0) hasCgstSgst = true;

    const exactDebitSum = round2(pbTaxable + igstAmt + cgstAmt + sgstAmt);
    const roundOffAmt = round2(pbGrandTotal - exactDebitSum);
    if (Math.abs(roundOffAmt) > 0) hasRoundOff = true;

    totalPurchaseAmount = round2(totalPurchaseAmount + pbGrandTotal);

    const invEntriesXml: string[] = [];
    for (const line of pb.lines) {
      const cat = line.productId ? itemMap.get(line.productId) : undefined;
      const stockName = (cat?.name || line.itemName || 'Purchase Item').trim();
      const uqc = normalizeGstUqc(line.unit);
      unitSet.add(uqc);
      if (!stockMasterMap.has(stockName)) {
        stockMasterMap.set(stockName, {
          name: stockName,
          uqc,
          hsn: (line.hsnCode || cat?.hsnCode || '').trim(),
          rate: isWithGst ? line.gstRate || 0 : 0,
        });
      }

      const lineAmt = round2(line.taxableAmount);
      const qtyStr = `${line.qty} ${escapeTallyXml(uqc)}`;
      invEntriesXml.push(
        [
          `          <ALLINVENTORYENTRIES.LIST>`,
          `            <STOCKITEMNAME>${escapeTallyXml(stockName)}</STOCKITEMNAME>`,
          `            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>`,
          `            <RATE>${line.purchaseRate.toFixed(2)}/${escapeTallyXml(uqc)}</RATE>`,
          `            <AMOUNT>-${lineAmt.toFixed(2)}</AMOUNT>`,
          `            <ACTUALQTY>${qtyStr}</ACTUALQTY>`,
          `            <BILLEDQTY>${qtyStr}</BILLEDQTY>`,
          `          </ALLINVENTORYENTRIES.LIST>`,
        ].join('\n'),
      );
    }

    const ledgerEntries: string[] = [
      // Supplier Credit (positive amount = Credit in Tally XML)
      [
        `          <LEDGERENTRIES.LIST>`,
        `            <LEDGERNAME>${escapeTallyXml(vendorName)}</LEDGERNAME>`,
        `            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>`,
        `            <ISPARTYLEDGER>Yes</ISPARTYLEDGER>`,
        `            <AMOUNT>${pbGrandTotal.toFixed(2)}</AMOUNT>`,
        `          </LEDGERENTRIES.LIST>`,
      ].join('\n'),
      // Purchase Account Debit (negative amount = Debit in Tally XML)
      [
        `          <LEDGERENTRIES.LIST>`,
        `            <LEDGERNAME>${escapeTallyXml(mapping.purchase)}</LEDGERNAME>`,
        `            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>`,
        `            <AMOUNT>-${pbTaxable.toFixed(2)}</AMOUNT>`,
        `          </LEDGERENTRIES.LIST>`,
      ].join('\n'),
    ];

    if (igstAmt > 0) {
      ledgerEntries.push(
        [
          `          <LEDGERENTRIES.LIST>`,
          `            <LEDGERNAME>${escapeTallyXml(mapping.igst)}</LEDGERNAME>`,
          `            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>`,
          `            <AMOUNT>-${igstAmt.toFixed(2)}</AMOUNT>`,
          `          </LEDGERENTRIES.LIST>`,
        ].join('\n'),
      );
    }
    if (cgstAmt > 0) {
      ledgerEntries.push(
        [
          `          <LEDGERENTRIES.LIST>`,
          `            <LEDGERNAME>${escapeTallyXml(mapping.cgst)}</LEDGERNAME>`,
          `            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>`,
          `            <AMOUNT>-${cgstAmt.toFixed(2)}</AMOUNT>`,
          `          </LEDGERENTRIES.LIST>`,
        ].join('\n'),
      );
    }
    if (sgstAmt > 0) {
      ledgerEntries.push(
        [
          `          <LEDGERENTRIES.LIST>`,
          `            <LEDGERNAME>${escapeTallyXml(mapping.sgst)}</LEDGERNAME>`,
          `            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>`,
          `            <AMOUNT>-${sgstAmt.toFixed(2)}</AMOUNT>`,
          `          </LEDGERENTRIES.LIST>`,
        ].join('\n'),
      );
    }
    if (Math.abs(roundOffAmt) > 0) {
      const isDebit = roundOffAmt > 0;
      ledgerEntries.push(
        [
          `          <LEDGERENTRIES.LIST>`,
          `            <LEDGERNAME>${escapeTallyXml(mapping.roundOff)}</LEDGERNAME>`,
          `            <ISDEEMEDPOSITIVE>${isDebit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>`,
          `            <AMOUNT>${isDebit ? `-${roundOffAmt.toFixed(2)}` : Math.abs(roundOffAmt).toFixed(2)}</AMOUNT>`,
          `          </LEDGERENTRIES.LIST>`,
        ].join('\n'),
      );
    }

    purchaseVoucherXmlBlocks.push(
      [
        `      <VOUCHER REMOTEID="${escapeTallyXml(`${bizId}-PURCHASE-${pb.billNumber}`)}" VCHTYPE="Purchase" ACTION="Create">`,
        `        <DATE>${pbDate}</DATE>`,
        `        <GUID>${escapeTallyXml(`${bizId}-PURCHASE-${pb.id}`)}</GUID>`,
        `        <NARRATION>${escapeTallyXml(pb.notes || `Purchase Bill ${pb.billNumber}`)}</NARRATION>`,
        `        <PARTYLEDGERNAME>${escapeTallyXml(vendorName)}</PARTYLEDGERNAME>`,
        vendorGstin ? `        <PARTYGSTIN>${escapeTallyXml(vendorGstin)}</PARTYGSTIN>` : '',
        `        <REFERENCE>${escapeTallyXml(pb.billNumber)}</REFERENCE>`,
        `        <VOUCHERTYPENAME>Purchase</VOUCHERTYPENAME>`,
        `        <VOUCHERNUMBER>${escapeTallyXml(pb.billNumber)}</VOUCHERNUMBER>`,
        `        <PERSISTEDVIEW>Invoice Voucher View</PERSISTEDVIEW>`,
        ...ledgerEntries,
        ...invEntriesXml,
        `      </VOUCHER>`,
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }

  // Assemble Masters XML using custom or default per-business ledger mapping
  const coreLedgersXml: string[] = [
    ledgerBlock({ name: mapping.cash, parent: 'Cash-in-Hand' }),
    ledgerBlock({ name: mapping.bank, parent: 'Bank Accounts' }),
    ledgerBlock({
      name: mapping.sales,
      parent: 'Sales Accounts',
      gstApplicable: isWithGst,
    }),
    ledgerBlock({
      name: mapping.purchase,
      parent: 'Purchase Accounts',
      gstApplicable: isWithGst,
    }),
    ledgerBlock({
      name: mapping.discount,
      parent: 'Indirect Expenses',
      gstApplicable: false,
    }),
  ];

  let taxLedgerCount = 0;
  if (isWithGst || hasCgstSgst) {
    coreLedgersXml.push(
      ledgerBlock({
        name: mapping.cgst,
        parent: 'Duties & Taxes',
        taxType: 'GST',
        dutyHead: 'Central Tax',
      }),
    );
    coreLedgersXml.push(
      ledgerBlock({
        name: mapping.sgst,
        parent: 'Duties & Taxes',
        taxType: 'GST',
        dutyHead: 'State Tax',
      }),
    );
    taxLedgerCount += 2;
  }
  if (isWithGst || hasIgst) {
    coreLedgersXml.push(
      ledgerBlock({
        name: mapping.igst,
        parent: 'Duties & Taxes',
        taxType: 'GST',
        dutyHead: 'Integrated Tax',
      }),
    );
    taxLedgerCount += 1;
  }
  if (hasRoundOff || mapping.roundOff !== 'Round Off') {
    coreLedgersXml.push(ledgerBlock({ name: mapping.roundOff, parent: 'Indirect Expenses' }));
  }

  const partyLedgersXml = Array.from(partyLedgerMap.values()).map((p) => ledgerBlock(p));

  const unitMastersXml = Array.from(unitSet.values()).map((u) => {
    const escaped = escapeTallyXml(u);
    return [
      `      <UNIT NAME="${escaped}" ACTION="Create">`,
      `        <NAME>${escaped}</NAME>`,
      `        <GSTREPUOM>${escaped}</GSTREPUOM>`,
      `        <ISSIMPLEUNIT>Yes</ISSIMPLEUNIT>`,
      `      </UNIT>`,
    ].join('\n');
  });

  const stockItemsXml = Array.from(stockMasterMap.values()).map((s) => {
    const nameEsc = escapeTallyXml(s.name);
    const uqcEsc = escapeTallyXml(s.uqc);
    const lines = [
      `      <STOCKITEM NAME="${nameEsc}" ACTION="Create">`,
      `        <NAME>${nameEsc}</NAME>`,
      `        <BASEUNITS>${uqcEsc}</BASEUNITS>`,
      `        <GSTAPPLICABLE>${isWithGst && s.rate > 0 ? '&#4; Applicable' : '&#4; Not Applicable'}</GSTAPPLICABLE>`,
    ];
    if (s.hsn) {
      lines.push(`        <HSNCODE>${escapeTallyXml(s.hsn)}</HSNCODE>`);
      lines.push(`        <HSNDETAILS.LIST>`);
      lines.push(`          <HSNCODE>${escapeTallyXml(s.hsn)}</HSNCODE>`);
      lines.push(`        </HSNDETAILS.LIST>`);
    }
    if (isWithGst && s.rate > 0) {
      const half = round2(s.rate / 2);
      lines.push(`        <GSTDETAILS.LIST>`);
      lines.push(`          <TAXABILITY>Taxable</TAXABILITY>`);
      lines.push(`          <STATEWISEDETAILS.LIST>`);
      lines.push(`            <RATEDETAILS.LIST>`);
      lines.push(`              <GSTRATEDUTYHEAD>Central Tax</GSTRATEDUTYHEAD>`);
      lines.push(`              <GSTRATE>${half}</GSTRATE>`);
      lines.push(`            </RATEDETAILS.LIST>`);
      lines.push(`            <RATEDETAILS.LIST>`);
      lines.push(`              <GSTRATEDUTYHEAD>State Tax</GSTRATEDUTYHEAD>`);
      lines.push(`              <GSTRATE>${half}</GSTRATE>`);
      lines.push(`            </RATEDETAILS.LIST>`);
      lines.push(`            <RATEDETAILS.LIST>`);
      lines.push(`              <GSTRATEDUTYHEAD>Integrated Tax</GSTRATEDUTYHEAD>`);
      lines.push(`              <GSTRATE>${s.rate}</GSTRATE>`);
      lines.push(`            </RATEDETAILS.LIST>`);
      lines.push(`          </STATEWISEDETAILS.LIST>`);
      lines.push(`        </GSTDETAILS.LIST>`);
    }
    lines.push(`      </STOCKITEM>`);
    return lines.join('\n');
  });

  const allTallyMessages: string[] = [
    ...coreLedgersXml,
    ...partyLedgersXml,
    ...unitMastersXml,
    ...stockItemsXml,
    ...salesVoucherXmlBlocks,
    ...purchaseVoucherXmlBlocks,
  ].map(
    (inner) =>
      `    <TALLYMESSAGE xmlns:UDF="TallyUDF">\n${inner}\n    </TALLYMESSAGE>`,
  );

  const xml = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<ENVELOPE>`,
    `  <HEADER>`,
    `    <TALLYREQUEST>Import Data</TALLYREQUEST>`,
    `  </HEADER>`,
    `  <BODY>`,
    `    <IMPORTDATA>`,
    `      <REQUESTDESC>`,
    `        <REPORTNAME>Vouchers</REPORTNAME>`,
    `        <STATICVARIABLES>`,
    `          <SVCURRENTCOMPANY>${escapeTallyXml(companyName)}</SVCURRENTCOMPANY>`,
    `          <SVFROMDATE>${toTallyDate(input.fromDate)}</SVFROMDATE>`,
    `          <SVTODATE>${toTallyDate(input.toDate)}</SVTODATE>`,
    `        </STATICVARIABLES>`,
    `      </REQUESTDESC>`,
    `      <REQUESTDATA>`,
    ...allTallyMessages,
    `      </REQUESTDATA>`,
    `    </IMPORTDATA>`,
    `  </BODY>`,
    `</ENVELOPE>`,
  ].join('\n');

  return {
    xml,
    summary: {
      businessId: bizId,
      businessName: companyName,
      gstType: input.gstType,
      fromDate: input.fromDate,
      toDate: input.toDate,
      partyLedgerCount: partyLedgerMap.size,
      stockItemCount: stockMasterMap.size,
      taxLedgerCount,
      salesVoucherCount: activeInvoices.length,
      purchaseVoucherCount: inRangePurchases.length,
      cancelledExcludedCount,
      cancelledMarkedCount,
      totalSalesAmount,
      totalPurchaseAmount,
    },
  };
}
