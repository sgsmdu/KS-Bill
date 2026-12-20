import {
  AdminSettingsStore,
  BusinessFeatureFlags,
  BusinessInvoiceConfig,
  BusinessPresetType,
  DetectedDeviceCapabilities,
  InvoiceFormat,
  PreviewInvoiceData,
  PreviewInvoiceItem,
} from '../types/adminSettings';
import { CompletedBill } from '../types/billing';
import { calculateBillSummary, formatCurrency } from './billing';

export const ADMIN_SETTINGS_STORAGE_KEY = 'ks_billing_admin_settings_v1';

export function createDefaultTallyLedgerMapping() {
  return {
    sales: 'Sales Account',
    purchase: 'Purchase Account',
    cgst: 'CGST',
    sgst: 'SGST',
    igst: 'IGST',
    roundOff: 'Round Off',
    discount: 'Discount',
    cash: 'Cash',
    bank: 'Bank Account',
  };
}

export function createFeatureFlagsForPreset(presetType: BusinessPresetType): BusinessFeatureFlags {
  if (presetType === 'restaurant') {
    return {
      presetType: 'restaurant',
      enableRawMaterials: true,
      enableRecipes: true,
      enablePortionVariants: true,
      enableServices: true,
      allowNegativeStock: true,
      outOfStockBehavior: 'warn',
      normalBillingInstantExactAdd: false,
      webSpeechMicEnabled: false,
      stockDeductionTrigger: 'bill_save',
      defaultRecipeMarginType: 'percent',
      defaultRecipeMarginValue: 65,
      ocrProvider: 'gemini',
      purchasePricingMode: 'margin',
      voiceGeminiFallbackEnabled: false,
      einvoiceApplicable: false,
    };
  }
  if (presetType === 'retail') {
    return {
      presetType: 'retail',
      enableRawMaterials: false,
      enableRecipes: false,
      enablePortionVariants: false,
      enableServices: true,
      allowNegativeStock: false,
      outOfStockBehavior: 'block',
      normalBillingInstantExactAdd: false,
      webSpeechMicEnabled: false,
      stockDeductionTrigger: 'bill_save',
      defaultRecipeMarginType: 'percent',
      defaultRecipeMarginValue: 25,
      ocrProvider: 'gemini',
      purchasePricingMode: 'margin',
      voiceGeminiFallbackEnabled: false,
      einvoiceApplicable: false,
    };
  }
  return {
    presetType: 'computer_shop',
    enableRawMaterials: false,
    enableRecipes: false,
    enablePortionVariants: false,
    enableServices: true,
    allowNegativeStock: false,
    outOfStockBehavior: 'block',
    normalBillingInstantExactAdd: false,
    webSpeechMicEnabled: false,
    stockDeductionTrigger: 'bill_save',
    defaultRecipeMarginType: 'percent',
    defaultRecipeMarginValue: 28,
    ocrProvider: 'gemini',
    purchasePricingMode: 'margin',
    voiceGeminiFallbackEnabled: false,
    einvoiceApplicable: false,
  };
}

export const PRINTER_OPTIONS = {
  a4: [
    'System Print Dialog / Save as PDF',
    'HP LaserJet Pro M404dn (OS Queue)',
    'Canon PIXMA G3000 (OS Queue)',
    'Epson EcoTank L3250 (OS Queue)',
  ],
  thermal80: [
    'System Print Dialog (80mm Roll)',
    'Epson TM-T82III 80mm (OS Queue)',
    'TVS RP-3230 80mm Thermal (OS Queue)',
    'Star TSP143III 80mm (OS Queue)',
  ],
  thermal58: [
    'System Print Dialog (58mm Roll)',
    'Rugtek RP58 58mm Thermal (OS Queue)',
    'TVS RP-3150 58mm Mini (OS Queue)',
    'Xprinter XP-58IIH (OS Queue)',
  ],
} as const;

export const DEFAULT_WHATSAPP_TEMPLATE_EN =
  'Hello {{customerName}}, thank you for shopping at {{businessName}}!\nInvoice: {{invoiceNumber}}\nTotal: {{total}}\nPaid: {{paidAmount}}\nBalance: {{balance}}\nPlease find your invoice details attached or saved.';

export const DEFAULT_WHATSAPP_TEMPLATE_TA =
  'வணக்கம் {{customerName}}, {{businessName}}-இல் வாங்கியமைக்கு நன்றி!\nரசீது எண்: {{invoiceNumber}}\nமொத்த தொகை: {{total}}\nசெலுத்தியது: {{paidAmount}}\nபாக்கி: {{balance}}';

export function createBusinessConfig(
  businessId: string,
  overrides: {
    businessName: string;
    businessNameTamil: string;
    businessTagline: string;
    logoText: string;
    fullAddress: string;
    shortAddress: string;
    phone: string;
    whatsappNumber: string;
    gstin: string;
    registrationDetails: string;
    defaultFormat?: InvoiceFormat;
    presetType?: BusinessPresetType;
    isDemoBusiness?: boolean;
  },
): BusinessInvoiceConfig {
  const defaultFormat = overrides.defaultFormat ?? 'thermal80';
  const presetType = overrides.presetType ?? 'computer_shop';
  return {
    businessId,
    businessName: overrides.businessName,
    businessTagline: overrides.businessTagline,
    isDemoBusiness: overrides.isDemoBusiness ?? false,
    featureFlags: createFeatureFlagsForPreset(presetType),
    defaultFormat,
    defaultLanguage: 'en',
    customerShareFormat: 'a4',
    templates: {
      a4: {
        showLogo: true,
        logoText: overrides.logoText,
        shopName: overrides.businessName,
        shopNameTamil: overrides.businessNameTamil,
        fullAddress: overrides.fullAddress,
        phone: overrides.phone,
        whatsappNumber: overrides.whatsappNumber,
        showGstin: true,
        gstin: overrides.gstin,
        showRegistrationDetails: true,
        registrationDetails: overrides.registrationDetails,
        showHsnSac: true,
        showDiscountColumn: true,
        showTaxBreakup: true,
        showPaymentSummary: true,
        thankYouNote: 'Thank you for your business! We look forward to serving you again.',
        thankYouNoteTamil: 'உங்கள் வியாபாரத்திற்கு மிக்க நன்றி! மீண்டும் வருக.',
        termsAndConditions:
          '1. Goods once sold will not be taken back without original invoice.\n2. Subject to local jurisdiction only.',
        returnPolicyNote:
          '7-day exchange on unopened accessories. Manufacturer warranty applies on electronics.',
        showSignature: true,
        signatureLabel: 'Authorized Signatory',
        showQrCode: true,
        qrCodeLabel: 'Scan for UPI / Digital Receipt',
        colorTheme: 'slate',
        headerAlignment: 'left',
      },
      thermal80: {
        showLogo: true,
        receiptTitle: 'TAX INVOICE',
        shopName: overrides.businessName,
        shopNameTamil: overrides.businessNameTamil,
        shortAddress: overrides.shortAddress,
        phone: overrides.phone,
        showGstin: true,
        gstin: overrides.gstin,
        showCustomerInfo: true,
        showDiscountSummary: true,
        showTaxSummary: true,
        showPaymentDetails: true,
        thankYouNote: 'Thank you for shopping with us! Visit again.',
        thankYouNoteTamil: 'வாங்கியமைக்கு நன்றி! மீண்டும் வருக.',
        showReturnNote: true,
        returnNote: 'Exchange within 7 days with original bill.',
        showQrCode: true,
        qrCodeLabel: 'Scan to Pay / Verify',
      },
      thermal58: {
        showLogo: false,
        receiptTitle: 'CASH RECEIPT',
        shopName: overrides.businessName,
        shopNameTamil: overrides.businessNameTamil,
        shortAddress: overrides.shortAddress,
        phone: overrides.phone,
        showGstin: true,
        gstin: overrides.gstin,
        showCustomerInfo: true,
        showDiscountSummary: true,
        showTaxSummary: true,
        showPaymentDetails: true,
        thankYouNote: 'Thank you! Visit again.',
        thankYouNoteTamil: 'நன்றி! மீண்டும் வருக.',
        showReturnNote: true,
        returnNote: '7-day bill exchange.',
        showQrCode: false,
        qrCodeLabel: 'Scan UPI',
      },
    },
    printer: {
      a4Printer: PRINTER_OPTIONS.a4[0],
      thermal80Printer: PRINTER_OPTIONS.thermal80[0],
      thermal58Printer: PRINTER_OPTIONS.thermal58[0],
      defaultDevicePrinter: PRINTER_OPTIONS.thermal80[0],
      paperSize: defaultFormat,
      orientation: 'portrait',
      margins: 'standard',
      fontSize: 'medium',
      showLogo: true,
      showHeader: true,
      showFooter: true,
      billingDocMeta: {
        headerTitle: 'TAX INVOICE',
        headerSubtext: overrides.businessTagline,
        footerText: 'Thank you for shopping with us!',
        showQrCode: true,
        qrCodeLabel: 'Scan for UPI / Digital Receipt',
      },
      quotationDocMeta: {
        headerTitle: 'QUOTATION / ESTIMATE',
        headerSubtext: 'Valid for 15 days · Prices subject to confirmation',
        footerText: 'This is a quotation and not a tax invoice.',
        showQrCode: false,
        qrCodeLabel: 'Scan to View Quote',
      },
    },
    whatsapp: {
      enabled: true,
      defaultFormat: 'a4',
      pdfStyle: 'a4',
      language: 'en',
      messageTemplate: DEFAULT_WHATSAPP_TEMPLATE_EN,
    },
    pdf: {
      customerPdfStyle: 'a4',
      fileNamePrefix: 'KS-Invoice',
      includeLogo: true,
      enableTamilFont: true,
      showTaxBreakup: true,
      autoPreviewBeforeShare: true,
    },
    device: {
      deviceId: 'POS-TERM-01',
      deviceName: 'Counter 01 — Primary Billing',
      defaultPrinterId: PRINTER_OPTIONS.thermal80[0],
      preferredBillingMode: 'touch',
      autoOpenPrintPreview: false,
      soundFeedback: true,
    },
    tallyLedgerMapping: createDefaultTallyLedgerMapping(),
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultAdminSettings(): AdminSettingsStore {
  const electronics = createBusinessConfig('biz-ks-electronics', {
    businessName: 'KS Electronics & Systems',
    businessNameTamil: 'கே.எஸ் எலக்ட்ரானிக்ஸ் & சிஸ்டம்ஸ்',
    businessTagline: 'Laptops · CCTV · POS Hardware · IT Services',
    logoText: 'KS',
    fullAddress: 'No. 42, Anna Salai, Teynampet, Chennai, Tamil Nadu - 600018',
    shortAddress: '42 Anna Salai, Teynampet, Chennai',
    phone: '+91 98401 22450',
    whatsappNumber: '+91 98401 22450',
    gstin: '33AABCK7740M1Z4',
    registrationDetails: 'UDYAM-TN-02-0048219 · ISO 9001:2015',
    defaultFormat: 'thermal80',
    presetType: 'computer_shop',
    isDemoBusiness: true,
  });

  const supermart = createBusinessConfig('biz-ks-supermart', {
    businessName: 'KS Retail & Supermart',
    businessNameTamil: 'கே.எஸ் ரீடெயில் & சூப்பர்மார்ட்',
    businessTagline: 'Daily Essentials · Wholesale & Retail Counter',
    logoText: 'KR',
    fullAddress: '118 Cross Cut Road, Gandhipuram, Coimbatore, Tamil Nadu - 641012',
    shortAddress: '118 Cross Cut Rd, Gandhipuram, CBE',
    phone: '+91 94432 88109',
    whatsappNumber: '+91 94432 88109',
    gstin: '33AACCK4192R1Z8',
    registrationDetails: 'FSSAI: 12423008001924 · TN Shop Reg: CBE/2026/412',
    defaultFormat: 'thermal58',
    presetType: 'retail',
    isDemoBusiness: true,
  });

  const restaurant = createBusinessConfig('biz-ks-restaurant', {
    businessName: 'KS Spice Kitchen & Hotel (Demo)',
    businessNameTamil: 'கே.எஸ் ஸ்பைஸ் கிச்சன் & ஹோட்டல் (டெமோ)',
    businessTagline: 'Biryani · South Indian Kitchen · Raw Materials & Recipes',
    logoText: 'SK',
    fullAddress: '28 Cathedral Road, Gopalapuram, Chennai, Tamil Nadu - 600086',
    shortAddress: '28 Cathedral Rd, Gopalapuram, Chennai',
    phone: '+91 98409 77512',
    whatsappNumber: '+91 98409 77512',
    gstin: '33AADCK9921H1Z2',
    registrationDetails: 'FSSAI: 12426002004811 · Hospitality POS',
    defaultFormat: 'thermal80',
    presetType: 'restaurant',
    isDemoBusiness: true,
  });

  return {
    activeBusinessId: electronics.businessId,
    businesses: {
      [electronics.businessId]: electronics,
      [supermart.businessId]: supermart,
      [restaurant.businessId]: restaurant,
    },
  };
}

export function loadAdminSettings(storage?: Pick<Storage, 'getItem'>): AdminSettingsStore {
  const defaults = createDefaultAdminSettings();
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const raw = store?.getItem(ADMIN_SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AdminSettingsStore>;
    if (!parsed || typeof parsed !== 'object' || !parsed.businesses) {
      return defaults;
    }
    const mergedBusinesses: Record<string, BusinessInvoiceConfig> = { ...defaults.businesses };
    for (const [id, biz] of Object.entries(parsed.businesses)) {
      if (biz && typeof biz === 'object' && biz.templates) {
        const base = defaults.businesses[id] ?? Object.values(defaults.businesses)[0];
        mergedBusinesses[id] = {
          ...base,
          ...biz,
          featureFlags: {
            ...base.featureFlags,
            ...(biz.featureFlags ?? {}),
          },
          templates: {
            a4: { ...base.templates.a4, ...biz.templates.a4 },
            thermal80: { ...base.templates.thermal80, ...biz.templates.thermal80 },
            thermal58: { ...base.templates.thermal58, ...biz.templates.thermal58 },
          },
          printer: {
            ...base.printer,
            ...(biz.printer ?? {}),
            billingDocMeta: {
              ...base.printer.billingDocMeta!,
              ...(biz.printer?.billingDocMeta ?? {}),
            },
            quotationDocMeta: {
              ...base.printer.quotationDocMeta!,
              ...(biz.printer?.quotationDocMeta ?? {}),
            },
          },
          whatsapp: { ...base.whatsapp, ...(biz.whatsapp ?? {}) },
          pdf: { ...base.pdf, ...(biz.pdf ?? {}) },
          device: { ...base.device, ...(biz.device ?? {}) },
          tallyLedgerMapping: {
            ...createDefaultTallyLedgerMapping(),
            ...(biz.tallyLedgerMapping ?? {}),
          },
        };
      }
    }
    const activeId =
      parsed.activeBusinessId && mergedBusinesses[parsed.activeBusinessId]
        ? parsed.activeBusinessId
        : defaults.activeBusinessId;
    return {
      activeBusinessId: activeId,
      businesses: mergedBusinesses,
    };
  } catch {
    return defaults;
  }
}

export function saveAdminSettings(
  settings: AdminSettingsStore,
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    store?.setItem(ADMIN_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota/storage errors in restricted browser modes
  }
}

/**
 * Resets either a single template format or all templates for the specified business
 * back to clean factory defaults without affecting other businesses.
 */
export function resetBusinessTemplates(
  current: BusinessInvoiceConfig,
  scope: InvoiceFormat | 'all',
): BusinessInvoiceConfig {
  const defaults = createDefaultAdminSettings();
  const base =
    defaults.businesses[current.businessId] ?? Object.values(defaults.businesses)[0];

  if (scope === 'all') {
    return {
      ...base,
      businessId: current.businessId,
      updatedAt: new Date().toISOString(),
    };
  }

  return {
    ...current,
    templates: {
      ...current.templates,
      [scope]: { ...base.templates[scope] },
    },
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Realistic SAMPLE preview invoice — strictly isolated from real billing transactions.
 * Uses the exact same calculateBillSummary engine so tax & totals stay 100% accurate.
 */
export function createSamplePreviewInvoice(): PreviewInvoiceData {
  const items: PreviewInvoiceItem[] = [
    {
      productId: 'sample-1',
      plu: '101',
      shortcutCode: 'DL',
      sku: 'LAP-DL14',
      barcode: '8901001',
      name: 'Dell Laptop 14" Business Pro',
      shortName: 'Dell Laptop 14"',
      tamilName: 'டெல் லேப்டாப் 14"',
      hsnSac: '8471',
      unit: 'Nos',
      rate: 45000,
      qty: 1,
      discountPercent: 5,
      taxRate: 18,
      categoryId: 'laptop',
    },
    {
      productId: 'sample-2',
      plu: '102',
      shortcutCode: 'CD',
      sku: 'CCT-4KDM',
      barcode: '8901002',
      name: '4K Dome CCTV Camera',
      shortName: '4K Dome CCTV',
      tamilName: '4K சிசிடிவி கேமரா',
      hsnSac: '8525',
      unit: 'Nos',
      rate: 3850,
      qty: 2,
      discountPercent: 0,
      taxRate: 18,
      categoryId: 'cctv',
    },
    {
      productId: 'sample-3',
      plu: '119',
      shortcutCode: 'CI',
      sku: 'SRV-INST',
      barcode: '8901019',
      name: 'CCTV Installation Service',
      shortName: 'Installation Service',
      tamilName: 'பொருத்துதல் சேவை',
      hsnSac: '9987',
      unit: 'Job',
      rate: 1200,
      qty: 1,
      discountPercent: 0,
      taxRate: 18,
      categoryId: 'service',
    },
  ];

  const summary = calculateBillSummary(items, { type: 'percent', value: 0 }, true, true);
  const amountReceived = 55000;
  const balanceDue = Math.max(0, summary.grandTotal - amountReceived);

  return {
    isSamplePreview: true,
    invoiceNumber: 'SAMPLE-2026-0108',
    dateTime: '10 Dec 2026, 11:25 AM',
    customerName: 'Aravind Traders',
    customerPhone: '+91 98407 61230',
    customerAddress: '18 Mount Road, Guindy, Chennai - 600032',
    customerGstin: '33AAECA9041K1Z2',
    items,
    taxEnabled: true,
    summary,
    paymentMode: 'UPI / GPay',
    paymentStatus: balanceDue > 0 ? 'Partial' : 'Paid',
    amountReceived,
    balanceDue,
  };
}

/**
 * Converts a real CompletedBill into the unified PreviewInvoiceData structure
 * without mutating billing totals, numbering, or stock records.
 */
export function mapCompletedBillToPreviewData(bill: CompletedBill): PreviewInvoiceData {
  const balanceDue = Math.max(0, bill.summary.grandTotal - bill.amountTendered);
  return {
    isSamplePreview: false,
    invoiceNumber: bill.invoiceNumber,
    dateTime: bill.createdAt,
    customerName: bill.customer.name,
    customerPhone: bill.customer.phone || '',
    customerAddress: '',
    customerGstin: bill.customer.gstin || '',
    items: bill.items.map((item) => ({
      ...item,
      hsnSac: item.categoryId === 'service' ? '9987' : '8471',
      tamilName: item.shortName,
    })),
    taxEnabled: bill.taxEnabled,
    summary: bill.summary,
    paymentMode: bill.paymentMethod,
    paymentStatus: balanceDue > 0 ? 'Partial' : 'Paid',
    amountReceived: bill.amountTendered,
    balanceDue,
  };
}

export function renderWhatsAppMessage(
  template: string,
  invoice: PreviewInvoiceData,
  businessName: string,
): string {
  const replacements: Record<string, string> = {
    '{{customerName}}': invoice.customerName || 'Customer',
    '{{invoiceNumber}}': invoice.invoiceNumber,
    '{{total}}': formatCurrency(invoice.summary.grandTotal),
    '{{paidAmount}}': formatCurrency(invoice.amountReceived),
    '{{balance}}': formatCurrency(invoice.balanceDue),
    '{{businessName}}': businessName,
  };

  let output = template;
  for (const [token, value] of Object.entries(replacements)) {
    output = output.split(token).join(value);
  }
  return output;
}

export function buildWhatsAppShareUrl(phone: string, message: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  const encoded = encodeURIComponent(message);
  if (digits.length >= 10) {
    return `https://wa.me/${digits}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function detectDeviceCapabilities(): DetectedDeviceCapabilities {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      browserPrintSupported: false,
      webShareSupported: false,
      webShareFilesSupported: false,
      webUsbApiAvailable: false,
      webBluetoothApiAvailable: false,
      webSerialApiAvailable: false,
      isStandalonePwa: false,
      deviceCategory: 'Desktop',
    };
  }

  const nav = navigator as Navigator & {
    usb?: unknown;
    bluetooth?: unknown;
    serial?: unknown;
    standalone?: boolean;
  };

  let webShareFilesSupported = false;
  if (typeof nav.share === 'function' && typeof nav.canShare === 'function') {
    try {
      const dummy = new File([''], 'test.pdf', { type: 'application/pdf' });
      webShareFilesSupported = nav.canShare({ files: [dummy] });
    } catch {
      webShareFilesSupported = false;
    }
  }

  const width = window.innerWidth;
  const deviceCategory = width < 640 ? 'Mobile' : width < 1024 ? 'Tablet' : 'Desktop';

  return {
    browserPrintSupported: typeof window.print === 'function',
    webShareSupported: typeof nav.share === 'function',
    webShareFilesSupported,
    webUsbApiAvailable: Boolean(nav.usb),
    webBluetoothApiAvailable: Boolean(nav.bluetooth),
    webSerialApiAvailable: Boolean(nav.serial),
    isStandalonePwa:
      window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true,
    deviceCategory,
  };
}

export function getFormatLabel(format: InvoiceFormat): string {
  if (format === 'a4') return 'A4 Invoice';
  if (format === 'thermal80') return 'Thermal 80mm';
  return 'Thermal 58mm';
}
