export type EwayTransportMode = 'Road' | 'Rail' | 'Air' | 'Ship';
export type EwayDocType = 'INV' | 'CRN' | 'DBN' | 'CHL';

export interface InvoiceComplianceMeta {
  businessId: string;
  invoiceNumber: string;
  docType: EwayDocType;
  transportMode: EwayTransportMode;
  vehicleNo: string;
  transporterId: string;
  transporterName: string;
  distanceKm: number;
  // Optional/editable externally generated E-Invoice metadata (never alters core totals)
  irn: string;
  ackNo: string;
  ackDate: string;
  qrPayload: string;
  updatedAt: string;
}

export interface EwayEinvoiceBusinessBucket {
  businessId: string;
  metaByInvoiceNumber: Record<string, InvoiceComplianceMeta>;
}

export type EwayValidationWarningCode =
  | 'MISSING_SUPPLIER_GSTIN'
  | 'MISSING_HSN_UQC'
  | 'INVALID_POS_OR_GSTIN'
  | 'TAX_SPLIT_MISMATCH'
  | 'ZERO_TAX_RATE'
  | 'INCOMPLETE_TRANSPORT'
  | 'NO_INVOICES';

export interface EwayValidationWarning {
  id: string;
  invoiceNumber?: string;
  code: EwayValidationWarningCode;
  message: string;
}

export interface EwayBillJsonItem {
  itemNo: number;
  productName: string;
  hsnCode: number | string;
  quantity: number;
  qtyUnit: string;
  taxableAmount: number;
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
}

export interface EwayBillJsonEntry {
  supplyType: 'O';
  subSupplyType: '1';
  docType: EwayDocType;
  docNo: string;
  docDate: string; // DD/MM/YYYY
  fromGstin: string;
  fromTrdName: string;
  fromStateCode: number;
  actFromStateCode: number;
  toGstin: string;
  toTrdName: string;
  toStateCode: number;
  actToStateCode: number;
  transMode: '1' | '2' | '3' | '4';
  transDistance: number;
  transporterId: string;
  transporterName: string;
  vehicleNo: string;
  totalValue: number;
  cgstValue: number;
  sgstValue: number;
  igstValue: number;
  cessValue: number;
  totInvValue: number;
  itemList: EwayBillJsonItem[];
  irnRef?: string;
  ackNoRef?: string;
  qrPayloadRef?: string;
}

export interface EwayBillJsonPayload {
  version: string;
  businessId: string;
  businessName: string;
  gstType: 'with_gst' | 'without_gst';
  exportedAt: string;
  fromDate: string;
  toDate: string;
  cancelledExcludedCount: number;
  billLists: EwayBillJsonEntry[];
}

export interface EInvoiceDocumentDraft {
  Version: '1.1';
  TranDtls: {
    TaxSch: 'GST';
    SupTyp: 'B2B' | 'B2C';
  };
  DocDtls: {
    Typ: EwayDocType;
    No: string;
    Dt: string; // DD/MM/YYYY
  };
  SellerDtls: {
    Gstin: string;
    LglNm: string;
    Pos: string;
  };
  BuyerDtls: {
    Gstin: string;
    LglNm: string;
    Pos: string;
  };
  ItemList: {
    SlNo: string;
    PrdDesc: string;
    HsnCd: string;
    Qty: number;
    Unit: string;
    UnitPrice: number;
    AssAmt: number;
    GstRt: number;
    IgstAmt: number;
    CgstAmt: number;
    SgstAmt: number;
    TotItemVal: number;
  }[];
  ValDtls: {
    AssVal: number;
    CgstVal: number;
    SgstVal: number;
    IgstVal: number;
    RndOffAmt: number;
    TotInvVal: number;
  };
  EwbDtls: {
    TransId: string;
    TransName: string;
    TransMode: '1' | '2' | '3' | '4';
    Distance: number;
    VehNo: string;
  };
  RefIrnDtls: {
    Irn: string;
    AckNo: string;
    AckDt: string;
    SignedQRCode: string;
  };
}

export interface EInvoiceJsonPayload {
  Version: '1.1';
  businessId: string;
  businessName: string;
  gstType: 'with_gst' | 'without_gst';
  exportedAt: string;
  fromDate: string;
  toDate: string;
  cancelledExcludedCount: number;
  documents: EInvoiceDocumentDraft[];
}
