import { BillingMode, BillSummary, CartItem } from './billing';

export type InvoiceFormat = 'a4' | 'thermal80' | 'thermal58';
export type InvoiceLanguage = 'en' | 'ta';
export type SharePdfStyle = 'a4' | 'thermal';
export type PrintOrientation = 'portrait' | 'landscape';
export type PrintMarginPreset = 'compact' | 'standard' | 'wide';
export type PrintFontSize = 'small' | 'medium' | 'large';
export type A4ColorTheme = 'slate' | 'blue' | 'emerald';
export type A4HeaderAlignment = 'left' | 'center' | 'right';

export interface TallyLedgerMapping {
  sales: string;
  purchase: string;
  cgst: string;
  sgst: string;
  igst: string;
  roundOff: string;
  discount: string;
  cash: string;
  bank: string;
}

export interface DocumentPrintMeta {
  headerTitle: string;
  headerSubtext: string;
  footerText: string;
  showQrCode: boolean;
  qrCodeLabel: string;
}

export type AdminSettingsTab =
  | 'presets'
  | 'templates'
  | 'printer'
  | 'whatsapp'
  | 'pdf'
  | 'device'
  | 'shortcuts';

export type BusinessPresetType = 'computer_shop' | 'retail' | 'restaurant';

export type StockDeductionTrigger = 'bill_save' | 'kot_confirm';

export type OcrProviderType = 'gemini' | 'tesseract';

export type PricingCalcMode = 'margin' | 'markup';

export type OutOfStockBehavior = 'warn' | 'allow' | 'block';

export interface BusinessFeatureFlags {
  presetType: BusinessPresetType;
  enableRawMaterials: boolean;
  enableRecipes: boolean;
  enablePortionVariants: boolean;
  enableServices: boolean;
  allowNegativeStock: boolean;
  outOfStockBehavior?: OutOfStockBehavior;
  normalBillingInstantExactAdd?: boolean;
  webSpeechMicEnabled?: boolean;
  stockDeductionTrigger: StockDeductionTrigger;
  defaultRecipeMarginType: 'percent' | 'flat';
  defaultRecipeMarginValue: number;
  ocrProvider: OcrProviderType;
  purchasePricingMode: PricingCalcMode;
  voiceGeminiFallbackEnabled: boolean;
  einvoiceApplicable?: boolean;
}

export interface A4TemplateConfig {
  showLogo: boolean;
  logoText: string;
  logoDataUrl?: string;
  shopName: string;
  shopNameTamil: string;
  fullAddress: string;
  phone: string;
  whatsappNumber: string;
  showGstin: boolean;
  gstin: string;
  showRegistrationDetails: boolean;
  registrationDetails: string;
  showHsnSac: boolean;
  showDiscountColumn: boolean;
  showTaxBreakup: boolean;
  showPaymentSummary: boolean;
  thankYouNote: string;
  thankYouNoteTamil: string;
  termsAndConditions: string;
  returnPolicyNote: string;
  showSignature: boolean;
  signatureLabel: string;
  showQrCode: boolean;
  qrCodeLabel: string;
  colorTheme?: A4ColorTheme;
  headerAlignment?: A4HeaderAlignment;
}

export interface ThermalTemplateConfig {
  showLogo: boolean;
  receiptTitle?: string;
  shopName: string;
  shopNameTamil: string;
  shortAddress: string;
  phone: string;
  showGstin: boolean;
  gstin: string;
  showCustomerInfo: boolean;
  showDiscountSummary: boolean;
  showTaxSummary: boolean;
  showPaymentDetails: boolean;
  thankYouNote: string;
  thankYouNoteTamil: string;
  showReturnNote: boolean;
  returnNote: string;
  showQrCode: boolean;
  qrCodeLabel: string;
}

export interface PrinterSettingsConfig {
  a4Printer: string;
  thermal80Printer: string;
  thermal58Printer: string;
  defaultDevicePrinter: string;
  counterPrinterName?: string;
  directPrintEnabled?: boolean;
  paperSize: InvoiceFormat;
  orientation: PrintOrientation;
  margins: PrintMarginPreset;
  fontSize: PrintFontSize;
  showLogo: boolean;
  showHeader: boolean;
  showFooter: boolean;
  billingDocMeta?: DocumentPrintMeta;
  quotationDocMeta?: DocumentPrintMeta;
}

export interface WhatsAppSettingsConfig {
  enabled: boolean;
  defaultFormat: InvoiceFormat;
  pdfStyle: SharePdfStyle;
  language: InvoiceLanguage;
  messageTemplate: string;
}

export interface PdfDocumentSettingsConfig {
  customerPdfStyle: SharePdfStyle;
  fileNamePrefix: string;
  includeLogo: boolean;
  enableTamilFont: boolean;
  showTaxBreakup: boolean;
  autoPreviewBeforeShare: boolean;
}

export interface DeviceSettingsConfig {
  deviceId: string;
  deviceName: string;
  defaultPrinterId: string;
  preferredBillingMode: BillingMode;
  autoOpenPrintPreview: boolean;
  soundFeedback: boolean;
}

export interface BusinessInvoiceConfig {
  businessId: string;
  businessName: string;
  businessTagline: string;
  isDemoBusiness?: boolean;
  featureFlags: BusinessFeatureFlags;
  defaultFormat: InvoiceFormat;
  defaultLanguage: InvoiceLanguage;
  customerShareFormat: SharePdfStyle;
  templates: {
    a4: A4TemplateConfig;
    thermal80: ThermalTemplateConfig;
    thermal58: ThermalTemplateConfig;
  };
  printer: PrinterSettingsConfig;
  whatsapp: WhatsAppSettingsConfig;
  pdf: PdfDocumentSettingsConfig;
  device: DeviceSettingsConfig;
  tallyLedgerMapping?: TallyLedgerMapping;
  updatedAt: string;
}

export interface AdminSettingsStore {
  activeBusinessId: string;
  businesses: Record<string, BusinessInvoiceConfig>;
}

export interface PreviewInvoiceItem extends CartItem {
  hsnSac: string;
  tamilName: string;
}

export interface PreviewInvoiceData {
  isSamplePreview: boolean;
  invoiceNumber: string;
  dateTime: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerGstin: string;
  items: PreviewInvoiceItem[];
  taxEnabled: boolean;
  summary: BillSummary;
  paymentMode: string;
  paymentStatus: 'Paid' | 'Partial' | 'Due';
  amountReceived: number;
  balanceDue: number;
}

export interface DetectedDeviceCapabilities {
  browserPrintSupported: boolean;
  webShareSupported: boolean;
  webShareFilesSupported: boolean;
  webUsbApiAvailable: boolean;
  webBluetoothApiAvailable: boolean;
  webSerialApiAvailable: boolean;
  isStandalonePwa: boolean;
  deviceCategory: 'Mobile' | 'Tablet' | 'Desktop';
}
