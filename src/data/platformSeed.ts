import {
  AddonCatalogItem,
  AddonId,
  OwnerGroup,
  PlatformState,
  SaleRecord,
  StoreRecord,
} from '../types/platform';
import { buildDefaultStoreAddOns } from '../utils/addOnLogic';
import {
  addDaysToDateStr,
  addYearsToDateStr,
  buildLicenceAndHistoryEntry,
  recordTrialUsed,
  toIsoDateOnly,
} from '../utils/licenceLogic';

export const ADDONS_CATALOG: AddonCatalogItem[] = [
  {
    id: 'inventory_stock',
    name: 'Products & Stock Management',
    description: 'Item catalog, stock adjustments, low-stock alerts, and physical stock counts.',
    category: 'Core Module',
    status: 'completed',
  },
  {
    id: 'purchase_ocr',
    name: 'Purchase Bills & Invoice OCR',
    description: 'Vendor purchase entry, camera/PDF OCR extraction, and pending item setup.',
    category: 'Core Module',
    status: 'completed',
  },
  {
    id: 'customers_directory',
    name: 'Customer Directory & Ledger',
    description: 'Customer profiles, credit limits, and outstanding payment tracking.',
    category: 'Core Module',
    status: 'completed',
  },
  {
    id: 'vendors_directory',
    name: 'Vendor Directory & Payables',
    description: 'Supplier directory, purchase payables, and vendor bill settlements.',
    category: 'Core Module',
    status: 'completed',
  },
  {
    id: 'voice_billing',
    name: 'Voice Billing (Tamil / EN / Tanglish)',
    description: 'Hands-free multilingual speech cart entry with confirmation chips.',
    category: 'POS & AI',
    status: 'completed',
  },
  {
    id: 'recipes_portions',
    name: 'Raw Materials & Recipe Costing',
    description: 'Kitchen ingredient tracking, wastage %, Half/Full variants, and dish costing.',
    category: 'Core Module',
    status: 'completed',
  },
  {
    id: 'reports_analytics',
    name: 'Inventory & Sales Reports',
    description: 'Stock valuation, ingredient consumption, and profitability breakdowns.',
    category: 'Core Module',
    status: 'completed',
  },
  {
    id: 'extra_users',
    name: 'Extra Staff Seats (Beyond 1 Admin + 1 Cashier)',
    description: 'Paid add-on to add extra managers or counter cashiers up to the store limit.',
    category: 'Team',
    status: 'completed',
  },
  {
    id: 'extra_businesses',
    name: 'Additional Business Names (3rd+)',
    description: 'Paid add-on controlled by Super Admin to add a 3rd or more isolated business names.',
    category: 'Core Module',
    status: 'completed',
  },
  {
    id: 'money_flow',
    name: 'Money Flow',
    description: 'Cash & Bank accounts, derived sales/purchase flows, Day Book, nested expenses & reports.',
    category: 'Core Module',
    status: 'completed',
  },
  {
    id: 'partner_money_flow',
    name: 'Partner + Money Flow',
    description: 'Partner capital, share % ratios, ledger auto-posted to Money Flow & profit sharing.',
    category: 'Core Module',
    status: 'completed',
  },
  {
    id: 'eway_bill',
    name: 'E-Way Bill & GST E-Invoicing (IRN)',
    description: 'Offline NIC E-Way Bill & GST E-Invoice (IRN) JSON, CSV & Excel exports with pre-export validation.',
    category: 'Core Module',
    status: 'completed',
  },
  {
    id: 'gst_filing',
    name: 'GSTR-1 & GSTR-3B Exports',
    description: 'Separate GSTR-1 and GSTR-3B JSON & CSV/Excel exports scoped strictly per business name.',
    category: 'Core Module',
    status: 'completed',
  },
  {
    id: 'database_backup',
    name: 'Database Backup & Export (JSON / Excel)',
    description: 'Full business JSON backup/restore with timestamp safety checks and Excel/CSV exports.',
    category: 'Core Module',
    status: 'completed',
  },
  {
    id: 'quotation',
    name: 'Quotations & Estimates (Convert to Bill)',
    description: 'Create, edit, delete quotations and load an editable bill draft without early stock deduction.',
    category: 'Core Module',
    status: 'completed',
  },
  {
    id: 'loyalty_crm',
    name: 'Customer Loyalty & Reward Points',
    description: 'Automated points wallet, birthday offers, and SMS/WhatsApp campaigns.',
    category: 'Upcoming',
    status: 'build_on_process',
  },
  {
    id: 'ecommerce_sync',
    name: 'Online Storefront & WhatsApp Catalog',
    description: 'Two-way online order sync and live stock publishing.',
    category: 'Upcoming',
    status: 'build_on_process',
  },
  {
    id: 'tally_export',
    name: 'Tally Prime XML Sync',
    description: 'Per-business Tally Prime XML export with masters, sales/purchase vouchers, and GST ledgers.',
    category: 'Core Module',
    status: 'completed',
  },
  {
    id: 'kot_scheduler',
    name: 'Restaurant KOT & Smart Kitchen Scheduler',
    description: 'Multi-display KDS, cooktop batch scheduling, cross-table packing, plate-colour expo check & paper KOT.',
    category: 'POS & AI',
    status: 'completed',
  },
];

export const COMPLETED_ADDON_IDS: AddonId[] = ADDONS_CATALOG.filter(
  (a) => a.status === 'completed',
).map((a) => a.id);

export const DEFAULT_STORE_ADDONS: AddonId[] = [
  'inventory_stock',
  'purchase_ocr',
  'customers_directory',
  'vendors_directory',
  'voice_billing',
  'reports_analytics',
];

export function isAddonCompleted(addonId: AddonId): boolean {
  return ADDONS_CATALOG.some((a) => a.id === addonId && a.status === 'completed');
}

export function createInitialPlatformState(referenceDate: Date = new Date()): PlatformState {
  const today = toIsoDateOnly(referenceDate);
  const daysAgo30 = addDaysToDateStr(today, -30);
  const daysAgo347 = addDaysToDateStr(today, -347);
  const daysAgo370 = addDaysToDateStr(today, -370);
  const daysAgo5 = addDaysToDateStr(today, -5);

  const internalLic = buildLicenceAndHistoryEntry({
    storeId: 'store-ks-internal',
    mode: 'complimentary',
    startDate: daysAgo30,
    noExpiry: true,
    complimentaryReason: 'internal',
    paymentReference: 'INTERNAL-KS',
    changedBy: 'ksbilling.owner@gmail.com',
    note: 'Seeded internal company billing licence (never expires)',
  });

  const internalStore: StoreRecord = {
    id: 'store-ks-internal',
    companyName: 'KS Billing Company',
    ownerGroupId: 'owner-ks-internal',
    ownerName: 'KS Billing Owner',
    ownerEmail: 'ksbilling.owner@gmail.com',
    ownerPhone: '9840000001',
    shopType: 'Company Internal',
    fieldPack: 'Full Suite',
    presetType: 'computer_shop',
    isInternalCompanyStore: true,
    businessUnits: [
      {
        slot: 1,
        businessId: 'biz-ks-company-internal',
        name: 'KS Billing Company',
        gstType: 'with_gst',
        gstin: '33AAACK0001K1Z9',
      },
    ],
    enabledAddons: [...COMPLETED_ADDON_IDS],
    addOns: buildDefaultStoreAddOns(
      COMPLETED_ADDON_IDS,
      daysAgo30,
      addYearsToDateStr(today, 5),
      'ksbilling.owner@gmail.com',
    ),
    allowedBillingModes: ['touch', 'machine', 'normal', 'scan'],
    templateSelection: {
      format: 'a4',
      language: 'en',
      sharePdfStyle: 'a4',
    },
    users: [],
    extraUserLimit: 5,
    licence: {
      ...internalLic.nextFields,
      history: [internalLic.historyEntry],
    },
    createdAt: daysAgo30,
    updatedAt: today,
  };

  const muruganEntLic = buildLicenceAndHistoryEntry({
    storeId: 'store-murugan-ent',
    mode: 'yearly',
    startDate: daysAgo30,
    endDate: addYearsToDateStr(daysAgo30, 1),
    amountInr: 3000,
    paymentReference: 'UPI-MURUGAN-3001',
    changedBy: 'ksbilling.owner@gmail.com',
    note: 'Initial yearly licence',
  });

  const muruganEntStore: StoreRecord = {
    id: 'store-murugan-ent',
    companyName: 'Sri Murugan Enterprises',
    ownerGroupId: 'owner-murugan',
    ownerName: 'Murugan S.',
    ownerEmail: 'murugan.owner@gmail.com',
    ownerPhone: '9840122450',
    shopType: 'Electronics & Retail',
    fieldPack: 'Retail + Electronics',
    presetType: 'computer_shop',
    businessUnits: [
      {
        slot: 1,
        businessId: 'biz-ks-electronics',
        name: 'KS Electronics & Systems',
        gstType: 'with_gst',
        gstin: '33AABCK7740M1Z4',
      },
      {
        slot: 2,
        businessId: 'biz-ks-supermart',
        name: 'KS Retail & Supermart',
        gstType: 'without_gst',
      },
    ],
    enabledAddons: [
      'inventory_stock',
      'purchase_ocr',
      'customers_directory',
      'vendors_directory',
      'voice_billing',
      'reports_analytics',
      'extra_users',
      'money_flow',
      'partner_money_flow',
      'tally_export',
      'eway_bill',
      'gst_filing',
      'database_backup',
      'quotation',
    ],
    addOns: buildDefaultStoreAddOns(
      [
        'inventory_stock',
        'purchase_ocr',
        'customers_directory',
        'vendors_directory',
        'voice_billing',
        'reports_analytics',
        'extra_users',
        'money_flow',
        'partner_money_flow',
        'tally_export',
        'eway_bill',
        'gst_filing',
        'database_backup',
        'quotation',
      ],
      daysAgo30,
      addYearsToDateStr(daysAgo30, 1),
      'ksbilling.owner@gmail.com',
    ),
    allowedBillingModes: ['touch', 'machine', 'normal', 'scan'],
    templateSelection: {
      format: 'thermal80',
      language: 'en',
      sharePdfStyle: 'a4',
    },
    users: [
      {
        id: 'usr-murugan-admin',
        name: 'Anitha R.',
        email: 'anitha.admin@gmail.com',
        role: 'admin',
        businessAccess: 'both',
        isExtraAddon: false,
        active: true,
      },
      {
        id: 'usr-murugan-cashier',
        name: 'Karthik Counter',
        email: 'karthik.cashier@gmail.com',
        role: 'cashier',
        businessAccess: 'business_1',
        isExtraAddon: false,
        active: true,
      },
    ],
    extraUserLimit: 2,
    licence: {
      ...muruganEntLic.nextFields,
      history: [muruganEntLic.historyEntry],
    },
    createdAt: daysAgo30,
    updatedAt: today,
  };

  const muruganKitchenLic = buildLicenceAndHistoryEntry({
    storeId: 'store-murugan-kitchen',
    mode: 'yearly',
    startDate: daysAgo347,
    endDate: addDaysToDateStr(today, 18),
    amountInr: 3000,
    paymentReference: 'UPI-SPICE-8821',
    changedBy: 'ksbilling.owner@gmail.com',
    note: 'Yearly hospitality POS licence',
  });

  const muruganKitchenStore: StoreRecord = {
    id: 'store-murugan-kitchen',
    companyName: 'Murugan Spice Kitchen',
    ownerGroupId: 'owner-murugan',
    ownerName: 'Murugan S.',
    ownerEmail: 'murugan.owner@gmail.com',
    ownerPhone: '9840122450',
    shopType: 'Restaurant / Hotel',
    fieldPack: 'Restaurant Kitchen Pack',
    presetType: 'restaurant',
    businessUnits: [
      {
        slot: 1,
        businessId: 'biz-ks-restaurant',
        name: 'KS Spice Kitchen & Hotel',
        gstType: 'with_gst',
        gstin: '33AADCK9921H1Z2',
      },
    ],
    enabledAddons: [
      'inventory_stock',
      'purchase_ocr',
      'customers_directory',
      'vendors_directory',
      'voice_billing',
      'recipes_portions',
      'reports_analytics',
      'money_flow',
      'kot_scheduler',
    ],
    addOns: buildDefaultStoreAddOns(
      [
        'inventory_stock',
        'purchase_ocr',
        'customers_directory',
        'vendors_directory',
        'voice_billing',
        'recipes_portions',
        'reports_analytics',
        'money_flow',
        'kot_scheduler',
      ],
      daysAgo347,
      addDaysToDateStr(today, 18),
      'ksbilling.owner@gmail.com',
    ),
    allowedBillingModes: ['touch', 'normal'],
    templateSelection: {
      format: 'thermal80',
      language: 'ta',
      sharePdfStyle: 'thermal',
    },
    users: [
      {
        id: 'usr-spice-admin',
        name: 'Senthil Manager',
        email: 'spice.manager@gmail.com',
        role: 'admin',
        businessAccess: 'both',
        isExtraAddon: false,
        active: true,
      },
      {
        id: 'usr-spice-cashier',
        name: 'Bala Counter',
        email: 'spice.counter@gmail.com',
        role: 'cashier',
        businessAccess: 'business_1',
        isExtraAddon: false,
        active: true,
      },
    ],
    extraUserLimit: 0,
    licence: {
      ...muruganKitchenLic.nextFields,
      history: [muruganKitchenLic.historyEntry],
    },
    createdAt: daysAgo347,
    updatedAt: today,
  };

  const kovaiLic = buildLicenceAndHistoryEntry({
    storeId: 'store-kovai-trial',
    mode: 'trial',
    startDate: today,
    paymentReference: 'FREE-TRIAL',
    changedBy: 'ksbilling.owner@gmail.com',
    note: '7-day free trial',
  });

  const kovaiStore: StoreRecord = {
    id: 'store-kovai-trial',
    companyName: 'Kovai Tech Mart',
    ownerGroupId: 'owner-kovai',
    ownerName: 'Prakash K.',
    ownerEmail: 'kovaitech@gmail.com',
    ownerPhone: '9443288109',
    shopType: 'Computer Shop',
    fieldPack: 'Standard POS',
    presetType: 'computer_shop',
    businessUnits: [
      {
        slot: 1,
        businessId: 'biz-kovai-tech',
        name: 'Kovai Tech Mart',
        gstType: 'without_gst',
      },
    ],
    enabledAddons: [...DEFAULT_STORE_ADDONS],
    addOns: buildDefaultStoreAddOns(
      DEFAULT_STORE_ADDONS,
      today,
      addDaysToDateStr(today, 7),
      'ksbilling.owner@gmail.com',
    ),
    allowedBillingModes: ['touch', 'machine', 'normal', 'scan'],
    templateSelection: {
      format: 'thermal58',
      language: 'en',
      sharePdfStyle: 'thermal',
    },
    users: [
      {
        id: 'usr-kovai-admin',
        name: 'Prakash K.',
        email: 'kovaitech@gmail.com',
        role: 'admin',
        businessAccess: 'both',
        isExtraAddon: false,
        active: true,
      },
      {
        id: 'usr-kovai-cashier',
        name: 'Divya Counter',
        email: 'kovai.cashier@gmail.com',
        role: 'cashier',
        businessAccess: 'business_1',
        isExtraAddon: false,
        active: true,
      },
    ],
    extraUserLimit: 0,
    licence: {
      ...kovaiLic.nextFields,
      history: [kovaiLic.historyEntry],
    },
    createdAt: today,
    updatedAt: today,
  };

  const maduraiLic = buildLicenceAndHistoryEntry({
    storeId: 'store-madurai-expired',
    mode: 'yearly',
    startDate: daysAgo370,
    endDate: daysAgo5,
    amountInr: 3000,
    paymentReference: 'NEFT-MDU-1042',
    changedBy: 'ksbilling.owner@gmail.com',
    note: 'Initial yearly plan (expired 5 days ago)',
  });

  const maduraiStore: StoreRecord = {
    id: 'store-madurai-expired',
    companyName: 'Madurai Traders',
    ownerGroupId: 'owner-madurai',
    ownerName: 'Selvam M.',
    ownerEmail: 'maduraitraders@gmail.com',
    ownerPhone: '9842155900',
    shopType: 'Wholesale & Retail',
    fieldPack: 'Retail + GST',
    presetType: 'retail',
    businessUnits: [
      {
        slot: 1,
        businessId: 'biz-madurai-traders',
        name: 'Madurai Traders (GST)',
        gstType: 'with_gst',
        gstin: '33AADCM4402P1Z1',
      },
      {
        slot: 2,
        businessId: 'biz-madurai-retail',
        name: 'Madurai Traders Counter',
        gstType: 'without_gst',
      },
    ],
    enabledAddons: [
      'inventory_stock',
      'purchase_ocr',
      'customers_directory',
      'vendors_directory',
      'reports_analytics',
    ],
    addOns: buildDefaultStoreAddOns(
      [
        'inventory_stock',
        'purchase_ocr',
        'customers_directory',
        'vendors_directory',
        'reports_analytics',
      ],
      daysAgo370,
      daysAgo5,
      'ksbilling.owner@gmail.com',
    ),
    allowedBillingModes: ['normal', 'scan'],
    templateSelection: {
      format: 'a4',
      language: 'en',
      sharePdfStyle: 'a4',
    },
    users: [
      {
        id: 'usr-madurai-admin',
        name: 'Selvam M.',
        email: 'maduraitraders@gmail.com',
        role: 'admin',
        businessAccess: 'both',
        isExtraAddon: false,
        active: true,
      },
    ],
    extraUserLimit: 0,
    licence: {
      ...maduraiLic.nextFields,
      history: [maduraiLic.historyEntry],
    },
    createdAt: daysAgo370,
    updatedAt: daysAgo5,
  };

  const sales: SaleRecord[] = [
    {
      id: 'sale-1',
      storeId: muruganEntStore.id,
      companyName: muruganEntStore.companyName,
      planMode: 'yearly',
      amountInr: 3000,
      status: 'Paid',
      paymentMode: 'UPI',
      date: today,
      reference: 'UPI-MURUGAN-3001',
      note: 'Yearly subscription',
    },
    {
      id: 'sale-2',
      storeId: muruganKitchenStore.id,
      companyName: muruganKitchenStore.companyName,
      planMode: 'yearly',
      amountInr: 3000,
      status: 'Pending',
      paymentMode: 'Bank Transfer',
      date: today,
      reference: 'INV-REN-SPICE',
      note: 'Upcoming yearly renewal invoice',
    },
  ];

  let trialUsed = { emails: [] as string[], phones: [] as string[] };
  trialUsed = recordTrialUsed(trialUsed, kovaiStore.ownerEmail, kovaiStore.ownerPhone);

  const ownerGroups: OwnerGroup[] = [
    {
      id: 'owner-murugan',
      name: 'Sri Murugan Group',
      ownerEmails: ['murugan.owner@gmail.com'],
      storeIds: [muruganEntStore.id, muruganKitchenStore.id],
      createdAt: daysAgo347,
      updatedAt: today,
    },
    {
      id: 'owner-kovai',
      name: 'Kovai Tech Group',
      ownerEmails: ['kovaitech@gmail.com'],
      storeIds: [kovaiStore.id],
      createdAt: today,
      updatedAt: today,
    },
    {
      id: 'owner-madurai',
      name: 'Madurai Traders Group',
      ownerEmails: ['maduraitraders@gmail.com'],
      storeIds: [maduraiStore.id],
      createdAt: daysAgo370,
      updatedAt: daysAgo5,
    },
  ];

  return {
    superAdminEmails: ['spidergridsolutions@gmail.com', 'ksbilling.owner@gmail.com'],
    ownerGroups,
    stores: [
      internalStore,
      muruganEntStore,
      muruganKitchenStore,
      kovaiStore,
      maduraiStore,
    ],
    sales,
    trialUsed,
    billAuditLogs: [],
  };
}
