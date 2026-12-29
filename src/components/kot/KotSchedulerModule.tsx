import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChefHat,
  Flame,
  KeyRound,
  Palette,
  Play,
  Plus,
  Printer,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { CartItem, CompletedBill, Product } from '../../types/billing';
import { ManagedProduct } from '../../types/inventory';
import {
  KotBatchSuggestion,
  KotBusinessBucket,
  KotDishCategory,
  KotLocalStaffAccount,
  KotServantBillingStyle,
  KotStaffRole,
  KotTicket,
} from '../../types/kot';
import {
  addKotDishCategory,
  buildSmartScheduleSuggestions,
  completeKotBatch,
  createKotLocalStaffAccount,
  createKotTicketFromOrder,
  createValidatedDishMaster,
  deleteDishMasterWithCascade,
  deleteKotDishCategory,
  deleteKotLocalStaffAccount,
  editDishMasterWithProductSync,
  findUnconfiguredMenuDishes,
  formatSortedPaperKot,
  getAllCooktopUsages,
  renameKotDishCategory,
  startKotBatch,
  syncCookCount,
  toggleDishSoldOutWithSync,
  updateKotLocalStaffAccount,
  verifyTicketExpo,
} from '../../utils/kotScheduler';
import { triggerDirectPrint } from '../../utils/directPrint';

interface KotSchedulerModuleProps {
  businessId: string;
  businessName: string;
  isWithGst: boolean;
  bucket: KotBusinessBucket;
  currentCart?: CartItem[];
  catalogProducts?: ManagedProduct[];
  invoices?: CompletedBill[];
  writable: boolean;
  readOnlyReason?: string;
  actorName: string;
  shopEmail?: string;
  recipeAndWastageEnabled?: boolean;
  onUpdateBucket: (next: KotBusinessBucket) => void;
  onSyncCatalogProducts?: (nextProducts: ManagedProduct[]) => void;
  onBulkMarkMenuProducts?: (
    items: { productId: string; isMenuItem: boolean; category?: string; cookTimeSec?: number }[],
  ) => void;
  onKotCreatedForStock?: (ticket: KotTicket, updatedBucket: KotBusinessBucket) => void;
  onLaunchStaffTerminal?: (account: KotLocalStaffAccount) => void;
  onNotify?: (msg: string) => void;
}

type AdminKotTab = 'staff' | 'master' | 'overview';

const DISH_CATEGORIES: KotDishCategory[] = [
  'Starters',
  'Main',
  'Side',
  'Gravy',
  'Pre-Cooked',
];

export const KotSchedulerModule: React.FC<KotSchedulerModuleProps> = ({
  businessName,
  isWithGst,
  bucket,
  currentCart = [],
  catalogProducts = [],
  invoices = [],
  writable,
  readOnlyReason,
  actorName,
  shopEmail = '',
  recipeAndWastageEnabled = false,
  onUpdateBucket,
  onSyncCatalogProducts,
  onBulkMarkMenuProducts,
  onKotCreatedForStock,
  onLaunchStaffTerminal,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<AdminKotTab>('staff');
  const [inlineWarning, setInlineWarning] = useState<string | null>(null);
  const [paperKotTicket, setPaperKotTicket] = useState<KotTicket | null>(null);
  const [expoPlateInputByTicket, setExpoPlateInputByTicket] = useState<Record<string, string>>({});

  // Unlimited Sub-Account creation form
  const [staffName, setStaffName] = useState('');
  const [staffPin, setStaffPin] = useState('');
  const [staffRole, setStaffRole] = useState<KotStaffRole>('table_servant');
  const [staffLinkedEmail, setStaffLinkedEmail] = useState(shopEmail);
  const [staffStyle, setStaffStyle] = useState<KotServantBillingStyle>('touch');
  const [staffStation, setStaffStation] = useState<string>(
    () => bucket.displays[0]?.station ?? 'Main',
  );
  const [staffDisplays, setStaffDisplays] = useState<string[]>(() =>
    bucket.displays.map((d) => d.id),
  );

  // Editable Categories state
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCategoryKey, setEditingCategoryKey] = useState<string | null>(null);
  const [editingCategoryDraft, setEditingCategoryDraft] = useState('');

  const dishCategories = useMemo(
    () =>
      bucket.dishCategories && bucket.dishCategories.length > 0
        ? bucket.dishCategories
        : [...DISH_CATEGORIES],
    [bucket.dishCategories],
  );

  // Raw Material items list from business catalog
  const rawMaterialItems = useMemo(
    () =>
      catalogProducts.filter(
        (p) =>
          p.status === 'active' &&
          (!p.businessId || p.businessId === bucket.businessId) &&
          p.trackStock,
      ),
    [bucket.businessId, catalogProducts],
  );
  const [newDishRawMaterials, setNewDishRawMaterials] = useState<string[]>([]);

  // Menu Onboarding draft & bulk selection map (productId -> { selected, category, cookTimeSec })
  const [onboardingDrafts, setOnboardingDrafts] = useState<
    Record<string, { selected?: boolean; category: KotDishCategory; cookTimeSec: string }>
  >({});

  // Master Setup: New Dish form (validated category + cook_time_sec > 0 required)
  const [newDishName, setNewDishName] = useState('');
  const [newDishCode, setNewDishCode] = useState('');
  const [newDishCategory, setNewDishCategory] = useState<KotDishCategory>('Main');
  const [newDishRate, setNewDishRate] = useState('80');
  const [newDishCookSec, setNewDishCookSec] = useState('120');
  const [newDishPrepSec, setNewDishPrepSec] = useState('20');
  const [newDishStation, setNewDishStation] = useState('Main');
  const [newDishCooktopId, setNewDishCooktopId] = useState(
    () => bucket.cooktops[0]?.id ?? 'cooktop-tawa',
  );
  const [newDishBatchUnits, setNewDishBatchUnits] = useState('2');

  // Inline Edit Dish state
  const [editingDishId, setEditingDishId] = useState<string | null>(null);
  const [editDishDraft, setEditDishDraft] = useState<{
    name: string;
    shortCode: string;
    category: string;
    station: string;
    rate: string;
    cookTimeSec: string;
    batchUnitsPerSlot: string;
  }>({
    name: '',
    shortCode: '',
    category: 'Main',
    station: 'Main',
    rate: '60',
    cookTimeSec: '120',
    batchUnitsPerSlot: '2',
  });

  // Master Setup: Table + Seat Capacity + Plate Colour + Table-Number Token
  const [newTableNumInput, setNewTableNumInput] = useState('');
  const [newTableLabelInput, setNewTableLabelInput] = useState('');
  const [newTableSeatsInput, setNewTableSeatsInput] = useState('4');
  const [newTableColorName, setNewTableColorName] = useState('Purple');
  const [newTableColorHex, setNewTableColorHex] = useState('#9333EA');
  const [newTableTokenInput, setNewTableTokenInput] = useState('');

  // Quick Admin Test KOT Ticket
  const [quickTableNumber, setQuickTableNumber] = useState<string>(
    () => bucket.tablePlates[0]?.tableNumber ?? 'T1',
  );
  const [quickNotes, setQuickNotes] = useState('');
  const [quickDishId, setQuickDishId] = useState<string>(() => bucket.dishes[0]?.id ?? '');
  const [quickQty, setQuickQty] = useState('2');

  const unconfiguredMenuItems = useMemo(
    () => findUnconfiguredMenuDishes(bucket, catalogProducts as Product[]),
    [bucket, catalogProducts],
  );
  const cooktopUsages = useMemo(() => getAllCooktopUsages(bucket), [bucket]);
  const suggestions = useMemo(() => buildSmartScheduleSuggestions(bucket), [bucket]);
  const activeBatches = useMemo(
    () => bucket.activeBatches.filter((b) => !b.doneAt),
    [bucket.activeBatches],
  );
  const openSeats = useMemo(
    () => (bucket.seatSessions ?? []).filter((s) => s.status === 'open'),
    [bucket.seatSessions],
  );

  const staffList = bucket.staffAccounts ?? [];
  const servants = staffList.filter((s) => s.role === 'table_servant');
  const masters = staffList.filter((s) => s.role === 'kitchen_master');
  const keepers = staffList.filter((s) => s.role === 'store_keeper');

  const handleCreateStaffAccount = () => {
    if (!writable) {
      setInlineWarning(readOnlyReason || 'Restaurant KOT setup is read-only.');
      return;
    }
    const resolvedEmail =
      staffLinkedEmail.trim() ||
      (staffRole === 'table_servant'
        ? bucket.settings.kotCommonEmail?.trim()
        : bucket.settings.kitchenMailEmail?.trim()) ||
      undefined;
    const res = createKotLocalStaffAccount(
      bucket,
      {
        name: staffName,
        pinOrPassword: staffPin,
        role: staffRole,
        linkedShopEmail: resolvedEmail,
        servantBillingStyle: staffStyle,
        assignedStation: staffRole === 'kitchen_master' ? staffStation : undefined,
        assignedDisplayIds:
          staffRole === 'kitchen_master' ? staffDisplays : bucket.displays.map((d) => d.id),
      },
      actorName,
    );
    if (!res.ok) {
      setInlineWarning(res.error || 'Unable to create local staff account.');
      return;
    }
    setInlineWarning(null);
    onUpdateBucket(res.bucket);
    setStaffName('');
    setStaffPin('');
    onNotify?.(
      `Created ${staffRole.replace('_', ' ')}: ${res.account?.name} (@${res.account?.username})`,
    );
  };

  const handleSaveOnboardedDish = (prod: Product) => {
    if (!writable) return;
    const draft = onboardingDrafts[prod.id] ?? { category: dishCategories[0] || 'Main', cookTimeSec: '120' };
    const validated = createValidatedDishMaster(
      {
        productId: prod.id,
        name: prod.shortName || prod.name,
        shortCode: prod.shortcutCode,
        category: draft.category,
        cookTimeSec: parseInt(draft.cookTimeSec, 10),
        rate: prod.price,
        taxRate: prod.taxRate,
      },
      {
        allowedCategories: dishCategories,
        requireRawMaterialForMenuItems: false,
      },
    );
    if (!validated.ok || !validated.dish) {
      setInlineWarning(validated.error || 'Set category and cook_time_sec > 0.');
      return;
    }
    setInlineWarning(null);
    onUpdateBucket({
      ...bucket,
      dishes: [...bucket.dishes, validated.dish],
    });
    onNotify?.(`Configured KOT cook time for ${validated.dish.name}`);
  };

  const handleAddDishMaster = () => {
    if (!writable) return;
    const res = createValidatedDishMaster(
      {
        name: newDishName,
        shortCode: newDishCode,
        category: newDishCategory,
        rate: parseFloat(newDishRate) || 60,
        cookTimeSec: parseInt(newDishCookSec, 10),
        prepBufferSec: parseInt(newDishPrepSec, 10) || 15,
        station: newDishStation,
        cooktopId: newDishCooktopId,
        batchUnitsPerSlot: parseInt(newDishBatchUnits, 10) || 2,
        rawMaterialIds: newDishRawMaterials,
      },
      {
        allowedCategories: dishCategories,
        requireRawMaterialForMenuItems: Boolean(
          recipeAndWastageEnabled && bucket.settings.requireRawMaterialForMenuItems,
        ),
      },
    );
    if (!res.ok || !res.dish) {
      setInlineWarning(res.error || 'Dish validation failed.');
      return;
    }
    setInlineWarning(null);
    onUpdateBucket({
      ...bucket,
      dishes: [...bucket.dishes, res.dish],
    });
    setNewDishName('');
    setNewDishCode('');
    setNewDishRawMaterials([]);
    onNotify?.(`Added dish: ${res.dish.name}`);
  };

  const handleAddOrUpdateTablePlate = () => {
    if (!writable || !newTableNumInput.trim() || !newTableColorName.trim()) return;
    const tableNum = newTableNumInput.trim().toUpperCase();
    const seatCount = Math.max(1, Math.min(20, parseInt(newTableSeatsInput, 10) || 4));
    const existingIdx = bucket.tablePlates.findIndex(
      (t) => t.tableNumber.toLowerCase() === tableNum.toLowerCase(),
    );
    const record = {
      tableNumber: tableNum,
      tableLabel: newTableLabelInput.trim() || `Table ${tableNum}`,
      seatCount,
      plateColorName: newTableColorName.trim(),
      plateColorHex: newTableColorHex || '#9333EA',
      tokenNumber: newTableTokenInput.trim() || `TOK-${tableNum}`,
    };
    const nextTables =
      existingIdx >= 0
        ? bucket.tablePlates.map((t, i) => (i === existingIdx ? record : t))
        : [...bucket.tablePlates, record];
    onUpdateBucket({
      ...bucket,
      tablePlates: nextTables,
    });
    setNewTableNumInput('');
    setNewTableLabelInput('');
    setNewTableTokenInput('');
    onNotify?.(`Saved ${record.tableLabel} (${seatCount} seats · ${record.plateColorName} / ${record.tokenNumber})`);
  };

  const handleStartSuggestion = (sug: KotBatchSuggestion) => {
    if (!writable) return;
    const res = startKotBatch(bucket, sug, actorName);
    if (!res.ok) {
      setInlineWarning(res.error || 'Could not start batch.');
      return;
    }
    setInlineWarning(null);
    onUpdateBucket(res.bucket);
  };

  const handleCompleteBatch = (batchId: string) => {
    if (!writable) return;
    const res = completeKotBatch(bucket, batchId, actorName);
    if (res.ok) {
      setInlineWarning(null);
      onUpdateBucket(res.bucket);
    }
  };

  const handleQuickAdminTicket = () => {
    if (!writable || !quickDishId) return;
    try {
      const next = createKotTicketFromOrder(bucket, {
        tableNumber: quickTableNumber,
        customerNotes: quickNotes,
        createdBy: actorName,
        stockDeductedOnKot: bucket.settings.deductStockOnKot,
        lines: [{ dishId: quickDishId, qty: Math.max(1, parseInt(quickQty, 10) || 1) }],
      });
      onUpdateBucket(next);
      const created = next.tickets[next.tickets.length - 1];
      if (created) onKotCreatedForStock?.(created, next);
      setQuickNotes('');
      setInlineWarning(null);
      onNotify?.('Test KOT sent to Kitchen Displays');
    } catch (err) {
      setInlineWarning(err instanceof Error ? err.message : 'Unable to create KOT');
    }
  };

  const formattedPaperKot = useMemo(
    () => (paperKotTicket ? formatSortedPaperKot(paperKotTicket) : null),
    [paperKotTicket],
  );

  return (
    <div data-testid="kot-scheduler-module" className="space-y-4">
      {/* Shop Admin Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <UtensilsCrossed className="w-5 h-5 text-orange-600 shrink-0" aria-hidden="true" />
              <span>Restaurant KOT · Shop Admin Setup</span>
            </h1>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                isWithGst
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-slate-100 border-slate-300 text-slate-700'
              }`}
            >
              {businessName} · {isWithGst ? 'With-GST' : 'Without-GST'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Salted-PIN sub-accounts · Cook-time onboarding · Deduct stock toggle · Tokens &amp; Kitchen Printer Routing
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0">
          <button
            type="button"
            data-testid="kot-tab-staff"
            onClick={() => setActiveTab('staff')}
            className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'staff' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:bg-white'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Staff Sub-Accounts ({staffList.length})</span>
          </button>
          <button
            type="button"
            data-testid="kot-tab-master"
            onClick={() => setActiveTab('master')}
            className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'master' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-white'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Master Setup</span>
          </button>
          <button
            type="button"
            data-testid="kot-tab-overview"
            onClick={() => setActiveTab('overview')}
            className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'overview' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-white'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            <span>Live Overview ({bucket.tickets.length})</span>
          </button>
        </div>
      </div>

      {!writable && (
        <div
          data-testid="kot-readonly-banner"
          className="px-4 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 text-xs font-semibold flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
          <span>{readOnlyReason || 'Restaurant KOT add-on is read-only / expired.'}</span>
        </div>
      )}

      {/* Menu Cook-Time Onboarding & Bulk Mark Prompt (when KOT enabled on existing inventory) */}
      {unconfiguredMenuItems.length > 0 && (
        <div
          data-testid="kot-menu-onboarding-banner"
          className="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-extrabold text-amber-950 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                Menu Cook-Time Onboarding ({unconfiguredMenuItems.length} product(s) can be marked as Kitchen Menu items with Category &amp; Cook Time)
              </span>
            </div>
            {onBulkMarkMenuProducts && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!writable}
                  data-testid="kot-bulk-save-menu-btn"
                  onClick={() => {
                    const checked = unconfiguredMenuItems
                      .filter((p) => onboardingDrafts[p.id]?.selected)
                      .map((p) => {
                        const dft = onboardingDrafts[p.id];
                        return {
                          productId: p.id,
                          isMenuItem: true,
                          category: dft?.category || dishCategories[0] || 'Main',
                          cookTimeSec: Math.max(5, parseInt(dft?.cookTimeSec || '120', 10) || 120),
                        };
                      });
                    if (checked.length === 0) {
                      setInlineWarning('Tick one or more products to mark as Kitchen Menu items.');
                      return;
                    }
                    onBulkMarkMenuProducts(checked);
                  }}
                  className="h-7 px-2.5 rounded-lg bg-slate-900 text-white text-[11px] font-bold cursor-pointer"
                >
                  Save Checked as Menu
                </button>
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {unconfiguredMenuItems.slice(0, 8).map((prod) => {
              const dft = onboardingDrafts[prod.id] ?? {
                selected: false,
                category: (dishCategories[1] || dishCategories[0] || 'Main') as KotDishCategory,
                cookTimeSec: '120',
              };
              return (
                <div
                  key={prod.id}
                  className="rounded-lg bg-white border border-amber-200 p-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <label className="inline-flex items-center gap-1.5 font-bold text-slate-900 truncate cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(dft.selected)}
                      onChange={(e) =>
                        setOnboardingDrafts((p) => ({
                          ...p,
                          [prod.id]: { ...dft, selected: e.target.checked },
                        }))
                      }
                      className="h-3.5 w-3.5 rounded border-amber-400"
                    />
                    <span className="truncate">{prod.shortName || prod.name}</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={dft.category}
                      onChange={(e) =>
                        setOnboardingDrafts((p) => ({
                          ...p,
                          [prod.id]: { ...dft, category: e.target.value as KotDishCategory },
                        }))
                      }
                      className="h-7 px-1.5 rounded border border-slate-300 text-[11px] bg-white"
                    >
                      {dishCategories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={5}
                      value={dft.cookTimeSec}
                      onChange={(e) =>
                        setOnboardingDrafts((p) => ({
                          ...p,
                          [prod.id]: { ...dft, cookTimeSec: e.target.value },
                        }))
                      }
                      title="cook_time_sec"
                      className="w-16 h-7 px-1.5 rounded border border-slate-300 font-mono text-[11px]"
                    />
                    <button
                      type="button"
                      disabled={!writable}
                      onClick={() => handleSaveOnboardedDish(prod as Product)}
                      className="h-7 px-2.5 rounded bg-slate-900 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Mark Menu
                    </button>
                    {onBulkMarkMenuProducts && (
                      <button
                        type="button"
                        disabled={!writable}
                        onClick={() =>
                          onBulkMarkMenuProducts([{ productId: prod.id, isMenuItem: false }])
                        }
                        title="Not a kitchen dish (hide from onboarding)"
                        className="h-7 px-2 rounded border border-slate-300 bg-white text-slate-600 text-[10.5px] font-semibold cursor-pointer"
                      >
                        Not Menu
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {inlineWarning && (
        <div
          role="alert"
          data-testid="kot-inline-warning"
          className="px-4 py-2.5 rounded-xl border border-rose-300 bg-rose-50 text-rose-950 text-xs font-semibold flex items-center justify-between gap-2"
        >
          <span>{inlineWarning}</span>
          <button
            type="button"
            onClick={() => setInlineWarning(null)}
            className="text-rose-700 hover:text-rose-950 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TAB 1: 4-ACCOUNT HIERARCHY & UNLIMITED LOCAL SUB-ACCOUNTS (SALTED SHA-256 HASHED) */}
      {activeTab === 'staff' && (
        <div className="space-y-4">
          <section
            data-testid="kot-four-account-hierarchy"
            className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                4-Account Restaurant Access Hierarchy
              </h2>
              <span className="text-[11px] text-slate-500">
                (a) Admin · (b) Cashier · (c) KOT Common Mail → Servants · (d) Kitchen Mail → Station Masters
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-3 space-y-1.5">
                <label className="block text-[11px] font-bold text-blue-950">
                  (c) KOT Common Mail ID (Table Servant Sub-Accounts)
                </label>
                <input
                  type="email"
                  data-testid="kot-common-email-input"
                  disabled={!writable}
                  value={bucket.settings.kotCommonEmail ?? ''}
                  onChange={(e) =>
                    onUpdateBucket({
                      ...bucket,
                      settings: { ...bucket.settings, kotCommonEmail: e.target.value },
                    })
                  }
                  placeholder="kot.servants@hotel.com"
                  className="w-full h-8 px-2.5 rounded border border-blue-300 bg-white text-xs"
                />
                <div className="text-[10.5px] text-blue-800">
                  Signing in with this mail prompts Table Servant local sub-ID / PIN ({servants.length} active).
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 space-y-1.5">
                <label className="block text-[11px] font-bold text-emerald-950">
                  (d) Kitchen Mail ID (Station Master Displays &amp; Store Keeper)
                </label>
                <input
                  type="email"
                  data-testid="kitchen-mail-email-input"
                  disabled={!writable}
                  value={bucket.settings.kitchenMailEmail ?? ''}
                  onChange={(e) =>
                    onUpdateBucket({
                      ...bucket,
                      settings: { ...bucket.settings, kitchenMailEmail: e.target.value },
                    })
                  }
                  placeholder="kitchen.displays@hotel.com"
                  className="w-full h-8 px-2.5 rounded border border-emerald-300 bg-white text-xs"
                />
                <div className="text-[10.5px] text-emerald-800">
                  Signing in with this mail prompts station-specific Kitchen Master / Store Keeper ({masters.length + keepers.length} active).
                </div>
              </div>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-blue-700" />
                <span>Create Unlimited Local Sub-Account ({businessName})</span>
              </h2>
              <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Salted SHA-256 Protected · Unlimited Staff</span>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Role
                </label>
                <select
                  data-testid="kot-new-staff-role"
                  disabled={!writable}
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value as KotStaffRole)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                >
                  <option value="table_servant">Table Servant</option>
                  <option value="kitchen_master">Kitchen Master</option>
                  <option value="store_keeper">Store Keeper</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Linked Shop Email
                </label>
                <input
                  type="email"
                  data-testid="kot-new-staff-email"
                  disabled={!writable}
                  value={staffLinkedEmail}
                  onChange={(e) => setStaffLinkedEmail(e.target.value)}
                  placeholder="shop.owner@gmail.com"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Name (e.g. Servant 1 / Keeper 1)
                </label>
                <input
                  type="text"
                  data-testid="kot-new-staff-name"
                  disabled={!writable}
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="Enter display name..."
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Password / PIN (min 3 chars)
                </label>
                <input
                  type="password"
                  data-testid="kot-new-staff-pin"
                  disabled={!writable}
                  value={staffPin}
                  onChange={(e) => setStaffPin(e.target.value)}
                  placeholder="Enter secret PIN"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs font-mono"
                />
              </div>

              {staffRole === 'table_servant' ? (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Servant Order Screen Style
                  </label>
                  <select
                    data-testid="kot-new-servant-style"
                    disabled={!writable}
                    value={staffStyle}
                    onChange={(e) => setStaffStyle(e.target.value as KotServantBillingStyle)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    <option value="touch">Touch Mode (Tiles)</option>
                    <option value="numeric">Numeric / Machine Mode</option>
                  </select>
                </div>
              ) : staffRole === 'kitchen_master' ? (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Station &amp; Displays
                  </label>
                  <select
                    data-testid="kot-new-master-station"
                    disabled={!writable}
                    value={staffStation}
                    onChange={(e) => setStaffStation(e.target.value)}
                    className="w-full h-7 px-2 rounded border border-slate-300 bg-white text-[11px] font-semibold"
                  >
                    {Array.from(
                      new Set([
                        ...bucket.displays.map((d) => d.station),
                        ...dishCategories,
                      ]),
                    ).map((st) => (
                      <option key={st} value={st}>
                        {st} Station
                      </option>
                    ))}
                  </select>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {bucket.displays.map((d) => {
                      const on = staffDisplays.includes(d.id);
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() =>
                            setStaffDisplays((prev) =>
                              prev.includes(d.id)
                                ? prev.length > 1
                                  ? prev.filter((x) => x !== d.id)
                                  : prev
                                : [...prev, d.id],
                            )
                          }
                          className={`px-2 py-0.5 rounded text-[10.5px] font-semibold border cursor-pointer ${
                            on
                              ? 'bg-slate-900 border-slate-900 text-white'
                              : 'bg-slate-50 border-slate-300 text-slate-600'
                          }`}
                        >
                          {d.station}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="flex items-end pb-1 text-[11px] text-teal-800 font-semibold">
                  Store Room → Kitchen transfers
                </div>
              )}

              <div className="flex items-end">
                <button
                  type="button"
                  disabled={!writable}
                  data-testid="kot-create-staff-btn"
                  onClick={handleCreateStaffAccount}
                  className="w-full h-9 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-45 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Staff Account</span>
                </button>
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Table Servants ({servants.length})
              </h3>
              {servants.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-lg">
                  No Table Servants yet. Create Servant 1, 2, 3... above.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {servants.map((acc) => (
                    <div
                      key={acc.id}
                      data-testid={`kot-staff-row-${acc.username}`}
                      className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900">
                          {acc.name}{' '}
                          <span className="font-mono text-[11px] text-slate-500">
                            (@{acc.username})
                          </span>
                        </div>
                        <div className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1 mt-0.5">
                          <KeyRound className="w-3 h-3" />
                          <span>Salted Hash Protected · {acc.active ? 'Active' : 'Disabled'}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <select
                          aria-label={`Order mode for ${acc.name}`}
                          disabled={!writable}
                          value={acc.servantBillingStyle}
                          onChange={(e) =>
                            onUpdateBucket(
                              updateKotLocalStaffAccount(bucket, acc.id, {
                                servantBillingStyle: e.target.value as KotServantBillingStyle,
                              }),
                            )
                          }
                          className="h-7 px-2 rounded border border-slate-300 bg-white text-[11px] font-semibold"
                        >
                          <option value="touch">Touch</option>
                          <option value="numeric">Numeric</option>
                        </select>

                        {onLaunchStaffTerminal && (
                          <button
                            type="button"
                            data-testid={`kot-launch-terminal-${acc.username}`}
                            onClick={() => onLaunchStaffTerminal(acc)}
                            className="h-7 px-2.5 rounded bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <ArrowUpRight className="w-3 h-3" />
                            <span>Open Screen</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={!writable}
                          onClick={() =>
                            onUpdateBucket(deleteKotLocalStaffAccount(bucket, acc.id))
                          }
                          aria-label={`Delete ${acc.name}`}
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Kitchen Masters ({masters.length})
              </h3>
              {masters.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-lg">
                  No Kitchen Masters yet. Create Master 1, 2... above.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {masters.map((acc) => (
                    <div
                      key={acc.id}
                      data-testid={`kot-staff-row-${acc.username}`}
                      className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900">
                          {acc.name}{' '}
                          <span className="font-mono text-[11px] text-slate-500">
                            (@{acc.username})
                          </span>
                        </div>
                        <div className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1 mt-0.5">
                          <KeyRound className="w-3 h-3" />
                          <span>
                            {acc.assignedStation ? `${acc.assignedStation} Station · ` : ''}
                            {acc.assignedDisplayIds.length} displays · Salted Hash
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {onLaunchStaffTerminal && (
                          <button
                            type="button"
                            data-testid={`kot-launch-terminal-${acc.username}`}
                            onClick={() => onLaunchStaffTerminal(acc)}
                            className="h-7 px-2.5 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <ArrowUpRight className="w-3 h-3" />
                            <span>Open Display</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!writable}
                          onClick={() =>
                            onUpdateBucket(deleteKotLocalStaffAccount(bucket, acc.id))
                          }
                          aria-label={`Delete ${acc.name}`}
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Store Keepers Column */}
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Store Keepers ({keepers.length})
              </h3>
              {keepers.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-lg">
                  No Store Keepers yet. Create Keeper 1 above for Store Room → Kitchen transfers.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {keepers.map((acc) => (
                    <div
                      key={acc.id}
                      data-testid={`kot-staff-row-${acc.username}`}
                      className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900">
                          {acc.name}{' '}
                          <span className="font-mono text-[11px] text-slate-500">
                            (@{acc.username})
                          </span>
                        </div>
                        <div className="text-[11px] text-teal-700 font-semibold mt-0.5 truncate">
                          {acc.linkedShopEmail ? `Linked: ${acc.linkedShopEmail}` : 'All shop emails'}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {onLaunchStaffTerminal && (
                          <button
                            type="button"
                            data-testid={`kot-launch-terminal-${acc.username}`}
                            onClick={() => onLaunchStaffTerminal(acc)}
                            className="h-7 px-2.5 rounded bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <ArrowUpRight className="w-3 h-3" />
                            <span>Open Store</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!writable}
                          onClick={() =>
                            onUpdateBucket(deleteKotLocalStaffAccount(bucket, acc.id))
                          }
                          aria-label={`Delete ${acc.name}`}
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: MASTER SETUP (STOCK TOGGLE, PRINTER ROUTING, DISPLAYS, TABLES/TOKENS, DISHES) */}
      {activeTab === 'master' && (
        <div className="space-y-4">
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Cooks, Stock Deduction Toggle, Printer Routing &amp; Display Interchange
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Number of Cooks ({bucket.settings.numberOfCooks})
                </label>
                <input
                  type="number"
                  min={1}
                  max={16}
                  disabled={!writable}
                  value={bucket.settings.numberOfCooks}
                  onChange={(e) => {
                    const count = Math.max(1, Math.min(16, parseInt(e.target.value, 10) || 1));
                    onUpdateBucket({
                      ...bucket,
                      settings: { ...bucket.settings, numberOfCooks: count },
                      cooks: syncCookCount(bucket.cooks, count, bucket.displays),
                    });
                  }}
                  className="w-full h-8 px-2.5 rounded-lg border border-slate-300 text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Max-Wait Guard (s)
                </label>
                <input
                  type="number"
                  min={60}
                  disabled={!writable}
                  value={bucket.settings.maxWaitThresholdSec}
                  onChange={(e) =>
                    onUpdateBucket({
                      ...bucket,
                      settings: {
                        ...bucket.settings,
                        maxWaitThresholdSec: Math.max(60, parseInt(e.target.value, 10) || 600),
                      },
                    })
                  }
                  className="w-full h-8 px-2.5 rounded-lg border border-slate-300 text-xs font-mono"
                />
              </div>

              <div className="flex items-end">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer pb-1.5">
                  <input
                    type="checkbox"
                    disabled={!writable}
                    checked={bucket.settings.enableDisplayInterchange !== false}
                    onChange={(e) =>
                      onUpdateBucket({
                        ...bucket,
                        settings: {
                          ...bucket.settings,
                          enableDisplayInterchange: e.target.checked,
                        },
                      })
                    }
                  />
                  <span>Main + Mini 2nd Display Swap</span>
                </label>
              </div>

              <div className="flex flex-wrap items-end gap-4 sm:col-span-2 lg:col-span-4 pt-1 border-t border-slate-100">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-blue-900 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="kot-deduct-stock-toggle"
                    disabled={!writable}
                    checked={Boolean(bucket.settings.deductStockOnKot)}
                    onChange={(e) =>
                      onUpdateBucket({
                        ...bucket,
                        settings: {
                          ...bucket.settings,
                          deductStockOnKot: e.target.checked,
                        },
                      })
                    }
                  />
                  <span>Deduct Stock on KOT (Default OFF)</span>
                </label>

                {recipeAndWastageEnabled && (
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-teal-900 cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="kot-require-raw-material-toggle"
                      disabled={!writable}
                      checked={Boolean(bucket.settings.requireRawMaterialForMenuItems)}
                      onChange={(e) =>
                        onUpdateBucket({
                          ...bucket,
                          settings: {
                            ...bucket.settings,
                            requireRawMaterialForMenuItems: e.target.checked,
                          },
                        })
                      }
                    />
                    <span>Require Raw Material when Adding Food Item</span>
                  </label>
                )}
              </div>
            </div>

            {/* Category-wise Kitchen Printer Routing */}
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-100">
              {dishCategories.map((cat) => (
                <div key={cat}>
                  <label className="block text-[10.5px] font-semibold text-slate-600 mb-1">
                    {cat} Printer
                  </label>
                  <input
                    type="text"
                    disabled={!writable}
                    value={bucket.settings.stationPrinters?.[cat] ?? 'Main Kitchen Printer'}
                    onChange={(e) =>
                      onUpdateBucket({
                        ...bucket,
                        settings: {
                          ...bucket.settings,
                          stationPrinters: {
                            ...(bucket.settings.stationPrinters ?? {}),
                            [cat]: e.target.value,
                          },
                        },
                      })
                    }
                    className="w-full h-7 px-2 rounded border border-slate-300 text-[11px]"
                  />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
              {bucket.displays.map((disp) => (
                <div key={disp.id} className="rounded-lg border border-slate-200 p-2.5 space-y-2">
                  <div className="text-xs font-bold text-slate-900">
                    {disp.name} ({disp.station})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {dishCategories.map((cat) => {
                      const active = disp.allowedCategories.includes(cat);
                      return (
                        <button
                          key={cat}
                          type="button"
                          disabled={!writable}
                          onClick={() => {
                            const nextCats = active
                              ? disp.allowedCategories.filter((c) => c !== cat)
                              : [...disp.allowedCategories, cat];
                            onUpdateBucket({
                              ...bucket,
                              displays: bucket.displays.map((d) =>
                                d.id === disp.id ? { ...d, allowedCategories: nextCats } : d,
                              ),
                            });
                          }}
                          className={`px-2 py-0.5 rounded text-[10.5px] font-semibold border cursor-pointer ${
                            active
                              ? 'bg-blue-700 border-blue-700 text-white'
                              : 'bg-slate-50 border-slate-200 text-slate-600'
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Tables: Seat Capacity (1..N) + Plate Colour + Editable Table-Number Token */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-purple-700" />
              <span>Tables, Seats (1..N), Plate Colours &amp; Table-Number Tokens</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {bucket.tablePlates.map((tp) => (
                <div
                  key={tp.tableNumber}
                  className="rounded-lg border border-slate-200 p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900">
                        {tp.tableLabel} ({tp.tableNumber})
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span
                          className="w-3 h-3 rounded-full border border-black/20 shrink-0"
                          style={{ backgroundColor: tp.plateColorHex }}
                        />
                        <span className="text-xs text-slate-700 font-medium">
                          {tp.plateColorName}
                        </span>
                      </div>
                    </div>
                    <input
                      type="color"
                      disabled={!writable}
                      value={tp.plateColorHex}
                      onChange={(e) =>
                        onUpdateBucket({
                          ...bucket,
                          tablePlates: bucket.tablePlates.map((item) =>
                            item.tableNumber === tp.tableNumber
                              ? { ...item, plateColorHex: e.target.value }
                              : item,
                          ),
                        })
                      }
                      className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-500">Token:</span>
                    <input
                      type="text"
                      disabled={!writable}
                      value={tp.tokenNumber ?? tp.tableNumber}
                      onChange={(e) =>
                        onUpdateBucket({
                          ...bucket,
                          tablePlates: bucket.tablePlates.map((item) =>
                            item.tableNumber === tp.tableNumber
                              ? { ...item, tokenNumber: e.target.value }
                              : item,
                          ),
                        })
                      }
                      className="w-20 h-6 px-1.5 rounded border border-slate-300 font-mono text-xs"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-500">
                      Seats ({tp.tableNumber}-1..{tp.tableNumber}-{tp.seatCount ?? 4})
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      disabled={!writable}
                      aria-label={`Seat count for ${tp.tableNumber}`}
                      value={tp.seatCount ?? 4}
                      onChange={(e) => {
                        const count = Math.max(1, Math.min(20, parseInt(e.target.value, 10) || 1));
                        onUpdateBucket({
                          ...bucket,
                          tablePlates: bucket.tablePlates.map((item) =>
                            item.tableNumber === tp.tableNumber
                              ? { ...item, seatCount: count }
                              : item,
                          ),
                        });
                      }}
                      className="w-14 h-6 px-1.5 rounded border border-slate-300 font-mono text-right"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-7 gap-2 pt-2 border-t border-slate-100">
              <input
                type="text"
                disabled={!writable}
                value={newTableNumInput}
                onChange={(e) => setNewTableNumInput(e.target.value)}
                placeholder="Code (A / T5)"
                className="h-8 px-2 rounded-lg border border-slate-300 text-xs"
              />
              <input
                type="text"
                disabled={!writable}
                value={newTableLabelInput}
                onChange={(e) => setNewTableLabelInput(e.target.value)}
                placeholder="Label (Table A)"
                className="h-8 px-2 rounded-lg border border-slate-300 text-xs"
              />
              <input
                type="text"
                disabled={!writable}
                value={newTableTokenInput}
                onChange={(e) => setNewTableTokenInput(e.target.value)}
                placeholder="Token (TOK-05)"
                className="h-8 px-2 rounded-lg border border-slate-300 text-xs font-mono"
              />
              <input
                type="number"
                min={1}
                max={20}
                disabled={!writable}
                value={newTableSeatsInput}
                onChange={(e) => setNewTableSeatsInput(e.target.value)}
                placeholder="Seats"
                className="h-8 px-2 rounded-lg border border-slate-300 text-xs font-mono"
              />
              <input
                type="text"
                disabled={!writable}
                value={newTableColorName}
                onChange={(e) => setNewTableColorName(e.target.value)}
                placeholder="Plate colour..."
                className="h-8 px-2 rounded-lg border border-slate-300 text-xs"
              />
              <input
                type="color"
                disabled={!writable}
                value={newTableColorHex}
                onChange={(e) => setNewTableColorHex(e.target.value)}
                className="h-8 w-full rounded border border-slate-300 cursor-pointer"
              />
              <button
                type="button"
                disabled={!writable || !newTableNumInput.trim()}
                data-testid="kot-save-table-color-btn"
                onClick={handleAddOrUpdateTablePlate}
                className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
              >
                Save Table
              </button>
            </div>
          </section>

          {/* Editable Menu / KOT Categories */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Editable Menu / KOT Categories (Unlock Defaults)
              </h2>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  data-testid="kot-new-category-input"
                  disabled={!writable}
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="New category..."
                  className="h-7 px-2 rounded border border-slate-300 text-xs"
                />
                <button
                  type="button"
                  disabled={!writable || !newCategoryName.trim()}
                  data-testid="kot-add-category-btn"
                  onClick={() => {
                    const res = addKotDishCategory(bucket, newCategoryName, actorName);
                    if (!res.ok) setInlineWarning(res.error || 'Could not add category.');
                    else {
                      onUpdateBucket(res.bucket);
                      setNewCategoryName('');
                    }
                  }}
                  className="h-7 px-2.5 rounded bg-slate-900 text-white text-xs font-bold cursor-pointer"
                >
                  Add
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {dishCategories.map((cat) => {
                const isEditing = editingCategoryKey === cat;
                return (
                  <div
                    key={cat}
                    data-testid={`kot-category-pill-${cat}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-xs"
                  >
                    {isEditing ? (
                      <>
                        <input
                          type="text"
                          value={editingCategoryDraft}
                          onChange={(e) => setEditingCategoryDraft(e.target.value)}
                          className="h-6 w-28 px-1.5 rounded border border-blue-400 bg-white text-xs font-semibold"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const res = renameKotDishCategory(bucket, {
                              oldName: cat,
                              newName: editingCategoryDraft,
                              actorName,
                            });
                            if (!res.ok) setInlineWarning(res.error || 'Rename failed.');
                            else {
                              onUpdateBucket(res.bucket);
                              setEditingCategoryKey(null);
                            }
                          }}
                          className="text-emerald-700 font-bold cursor-pointer"
                        >
                          Save
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="font-semibold text-slate-900">{cat}</span>
                        <button
                          type="button"
                          disabled={!writable}
                          onClick={() => {
                            setEditingCategoryKey(cat);
                            setEditingCategoryDraft(cat);
                          }}
                          className="text-blue-700 hover:underline text-[11px] font-semibold cursor-pointer"
                        >
                          Edit
                        </button>
                        {dishCategories.length > 1 && (
                          <button
                            type="button"
                            disabled={!writable}
                            onClick={() => {
                              const fallback = dishCategories.find((c) => c !== cat) || dishCategories[0];
                              const res = deleteKotDishCategory(bucket, {
                                categoryName: cat,
                                reassignToCategory: fallback,
                                actorName,
                              });
                              if (res.ok) onUpdateBucket(res.bucket);
                            }}
                            aria-label={`Remove ${cat}`}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Dishes Master */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Dishes Master (Edit, Cascade Delete, Stop / Sold-Out Toggle)
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 pr-2">Dish</th>
                    <th className="py-1.5 px-2">Category</th>
                    <th className="py-1.5 px-2">Station</th>
                    <th className="py-1.5 px-2 text-right">Rate (₹)</th>
                    <th className="py-1.5 px-2 text-right">Cook (s)</th>
                    <th className="py-1.5 px-2 text-right">Batch/Slot</th>
                    <th className="py-1.5 pl-2 text-right">Actions / Stock Out</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bucket.dishes.map((d) => {
                    const isEditing = editingDishId === d.id;
                    if (isEditing) {
                      return (
                        <tr key={d.id} className="bg-blue-50/40">
                          <td className="py-1.5 pr-2">
                            <div className="flex gap-1">
                              <input
                                type="text"
                                value={editDishDraft.name}
                                onChange={(e) =>
                                  setEditDishDraft((p) => ({ ...p, name: e.target.value }))
                                }
                                placeholder="Dish Name"
                                className="h-7 w-32 px-1.5 rounded border border-blue-400 bg-white text-xs font-semibold"
                              />
                              <input
                                type="text"
                                value={editDishDraft.shortCode}
                                onChange={(e) =>
                                  setEditDishDraft((p) => ({ ...p, shortCode: e.target.value }))
                                }
                                placeholder="Code"
                                className="h-7 w-16 px-1.5 rounded border border-blue-400 bg-white font-mono text-xs uppercase"
                              />
                            </div>
                          </td>
                          <td className="py-1.5 px-2">
                            <select
                              value={editDishDraft.category}
                              onChange={(e) =>
                                setEditDishDraft((p) => ({ ...p, category: e.target.value }))
                              }
                              className="h-7 px-1.5 rounded border border-slate-300 bg-white text-xs"
                            >
                              {dishCategories.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="text"
                              value={editDishDraft.station}
                              onChange={(e) =>
                                setEditDishDraft((p) => ({ ...p, station: e.target.value }))
                              }
                              className="h-7 w-20 px-1.5 rounded border border-slate-300 bg-white text-xs"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            <input
                              type="number"
                              min={0}
                              value={editDishDraft.rate}
                              onChange={(e) =>
                                setEditDishDraft((p) => ({ ...p, rate: e.target.value }))
                              }
                              className="h-7 w-16 px-1.5 rounded border border-slate-300 bg-white text-right font-mono text-xs"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            <input
                              type="number"
                              min={5}
                              value={editDishDraft.cookTimeSec}
                              onChange={(e) =>
                                setEditDishDraft((p) => ({ ...p, cookTimeSec: e.target.value }))
                              }
                              className="h-7 w-14 px-1 rounded border border-slate-300 bg-white text-right font-mono text-xs"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            <input
                              type="number"
                              min={1}
                              value={editDishDraft.batchUnitsPerSlot}
                              onChange={(e) =>
                                setEditDishDraft((p) => ({
                                  ...p,
                                  batchUnitsPerSlot: e.target.value,
                                }))
                              }
                              className="h-7 w-12 px-1 rounded border border-slate-300 bg-white text-right font-mono text-xs"
                            />
                          </td>
                          <td className="py-1.5 pl-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              data-testid={`kot-dish-save-${d.id}`}
                              onClick={() => {
                                const res = editDishMasterWithProductSync({
                                  bucket,
                                  products: catalogProducts,
                                  dishId: d.id,
                                  patch: {
                                    name: editDishDraft.name,
                                    shortCode: editDishDraft.shortCode,
                                    category: editDishDraft.category as KotDishCategory,
                                    station: editDishDraft.station.trim() || d.station,
                                    rate: Math.max(0, parseFloat(editDishDraft.rate) || 0),
                                    cookTimeSec: parseInt(editDishDraft.cookTimeSec, 10) || 120,
                                    batchUnitsPerSlot: Math.max(
                                      1,
                                      parseInt(editDishDraft.batchUnitsPerSlot, 10) || 2,
                                    ),
                                  },
                                  actorName,
                                });
                                if (!res.ok) {
                                  setInlineWarning(res.error || 'Unable to save dish edits.');
                                  return;
                                }
                                setInlineWarning(null);
                                onUpdateBucket(res.bucket);
                                onSyncCatalogProducts?.(res.products);
                                setEditingDishId(null);
                                onNotify?.(`Updated dish "${editDishDraft.name}"`);
                              }}
                              className="h-7 px-2 rounded bg-emerald-700 text-white text-[11px] font-bold mr-1 cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingDishId(null)}
                              className="h-7 px-2 rounded border border-slate-300 bg-white text-slate-600 text-[11px] font-semibold cursor-pointer"
                            >
                              Cancel
                            </button>
                          </td>
                        </tr>
                      );
                    }

                    return (
                      <tr key={d.id} className={d.soldOut ? 'bg-rose-50/50' : undefined}>
                        <td className="py-1.5 pr-2 font-semibold text-slate-900">
                          <span className={d.soldOut ? 'line-through text-slate-500' : ''}>
                            {d.name}
                          </span>{' '}
                          <span className="font-mono text-slate-400">({d.shortCode})</span>
                          {d.soldOut && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-extrabold uppercase">
                              Sold Out
                            </span>
                          )}
                          {d.rawMaterialIds && d.rawMaterialIds.length > 0 && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 text-[10px]">
                              {d.rawMaterialIds.length} raw mat
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-2">
                          <select
                            aria-label={`Category for ${d.name}`}
                            disabled={!writable}
                            value={d.category}
                            onChange={(e) => {
                              const res = editDishMasterWithProductSync({
                                bucket,
                                products: catalogProducts,
                                dishId: d.id,
                                patch: { category: e.target.value as KotDishCategory },
                                actorName,
                              });
                              if (res.ok) {
                                onUpdateBucket(res.bucket);
                                onSyncCatalogProducts?.(res.products);
                              }
                            }}
                            className="h-7 px-1.5 rounded border border-slate-200 bg-white text-xs"
                          >
                            {dishCategories.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-1.5 px-2">{d.station}</td>
                        <td className="py-1.5 px-2 text-right font-mono">₹{d.rate ?? 60}</td>
                        <td className="py-1.5 px-2 text-right font-mono">
                          <input
                            type="number"
                            min={5}
                            disabled={!writable}
                            aria-label={`Cook time seconds for ${d.name}`}
                            value={d.cookTimeSec}
                            onChange={(e) => {
                              const res = editDishMasterWithProductSync({
                                bucket,
                                products: catalogProducts,
                                dishId: d.id,
                                patch: {
                                  cookTimeSec: parseInt(e.target.value, 10) || d.cookTimeSec,
                                },
                                actorName,
                              });
                              if (res.ok) {
                                onUpdateBucket(res.bucket);
                                onSyncCatalogProducts?.(res.products);
                              }
                            }}
                            className="w-14 h-6 px-1 text-right rounded border border-slate-200 font-mono"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-bold">
                          {d.batchUnitsPerSlot}
                        </td>
                        <td className="py-1.5 pl-2 text-right whitespace-nowrap space-x-1">
                          <button
                            type="button"
                            disabled={!writable}
                            data-testid={`kot-dish-soldout-${d.id}`}
                            onClick={() => {
                              const nextSoldOut = !d.soldOut;
                              const res = toggleDishSoldOutWithSync({
                                bucket,
                                products: catalogProducts,
                                dishId: d.id,
                                soldOut: nextSoldOut,
                                actorName,
                              });
                              if (res.ok) {
                                onUpdateBucket(res.bucket);
                                onSyncCatalogProducts?.(res.products);
                                onNotify?.(
                                  nextSoldOut
                                    ? `Stopped "${d.name}" (Sold Out) — open KOTs intact`
                                    : `Resumed "${d.name}" for ordering & billing`,
                                );
                              }
                            }}
                            className={`h-6 px-2 rounded border text-[10.5px] font-bold cursor-pointer ${
                              d.soldOut
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                : 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
                            }`}
                          >
                            {d.soldOut ? 'Resume' : 'Stop / Sold Out'}
                          </button>
                          <button
                            type="button"
                            disabled={!writable}
                            data-testid={`kot-dish-edit-${d.id}`}
                            onClick={() => {
                              setEditingDishId(d.id);
                              setEditDishDraft({
                                name: d.name,
                                shortCode: d.shortCode,
                                category: d.category,
                                station: d.station,
                                rate: String(d.rate ?? 60),
                                cookTimeSec: String(d.cookTimeSec),
                                batchUnitsPerSlot: String(d.batchUnitsPerSlot),
                              });
                            }}
                            className="h-6 px-2 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[10.5px] font-semibold text-slate-700 cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={!writable}
                            data-testid={`kot-dish-delete-${d.id}`}
                            onClick={() => {
                              const res = deleteDishMasterWithCascade({
                                bucket,
                                products: catalogProducts,
                                invoices,
                                dishId: d.id,
                                actorName,
                              });
                              if (!res.ok) {
                                setInlineWarning(res.error || 'Delete failed.');
                                return;
                              }
                              onUpdateBucket(res.bucket);
                              onSyncCatalogProducts?.(res.products);
                              onNotify?.(
                                res.catalogAction === 'archived_for_history'
                                  ? `Deleted "${d.name}" from Dishes Master & archived catalog product (historical bills safeguarded)`
                                  : `Deleted "${d.name}" from Dishes Master & catalog`,
                              );
                            }}
                            className="h-6 px-2 rounded border border-rose-200 bg-white hover:bg-rose-50 text-[10.5px] font-bold text-rose-700 cursor-pointer"
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {recipeAndWastageEnabled && rawMaterialItems.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-600">
                  Raw Materials for New Food Item{' '}
                  {bucket.settings.requireRawMaterialForMenuItems ? '(Required)' : '(Optional)'}:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {rawMaterialItems.slice(0, 12).map((rm) => {
                    const selected = newDishRawMaterials.includes(rm.id);
                    return (
                      <button
                        key={rm.id}
                        type="button"
                        onClick={() =>
                          setNewDishRawMaterials((prev) =>
                            prev.includes(rm.id)
                              ? prev.filter((id) => id !== rm.id)
                              : [...prev, rm.id],
                          )
                        }
                        className={`px-2 py-0.5 rounded border text-[11px] font-semibold cursor-pointer ${
                          selected
                            ? 'bg-teal-700 border-teal-700 text-white'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        {rm.shortName || rm.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 pt-2 border-t border-slate-100">
              <input
                type="text"
                disabled={!writable}
                value={newDishName}
                onChange={(e) => setNewDishName(e.target.value)}
                placeholder="Dish name"
                className="col-span-2 h-8 px-2 rounded-lg border border-slate-300 text-xs"
              />
              <select
                disabled={!writable}
                value={newDishCategory}
                onChange={(e) => setNewDishCategory(e.target.value as KotDishCategory)}
                className="h-8 px-2 rounded-lg border border-slate-300 text-xs bg-white"
              >
                {dishCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="text"
                disabled={!writable}
                value={newDishStation}
                onChange={(e) => setNewDishStation(e.target.value)}
                placeholder="Station"
                className="h-8 px-2 rounded-lg border border-slate-300 text-xs"
              />
              <input
                type="number"
                disabled={!writable}
                value={newDishRate}
                onChange={(e) => setNewDishRate(e.target.value)}
                placeholder="Rate ₹"
                className="h-8 px-2 rounded-lg border border-slate-300 text-xs font-mono"
              />
              <input
                type="number"
                disabled={!writable}
                value={newDishCookSec}
                onChange={(e) => setNewDishCookSec(e.target.value)}
                placeholder="Cook s"
                className="h-8 px-2 rounded-lg border border-slate-300 text-xs font-mono"
              />
              <input
                type="number"
                disabled={!writable}
                value={newDishBatchUnits}
                onChange={(e) => setNewDishBatchUnits(e.target.value)}
                placeholder="Units/slot"
                className="h-8 px-2 rounded-lg border border-slate-300 text-xs font-mono"
              />
              <button
                type="button"
                disabled={!writable}
                data-testid="kot-add-dish-btn"
                onClick={handleAddDishMaster}
                className="h-8 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
              >
                Add Dish
              </button>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: LIVE OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {cooktopUsages.map((usage) => (
              <div
                key={usage.cooktopId}
                className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between"
              >
                <div>
                  <div className="text-xs font-bold text-slate-900">{usage.name}</div>
                  <div className="text-[11px] text-slate-500">
                    Open Seats: {openSeats.length} · Stock on KOT:{' '}
                    {bucket.settings.deductStockOnKot ? 'ON' : 'OFF'}
                  </div>
                </div>
                <div className="text-right font-mono text-xs font-extrabold">
                  {usage.lockedSlots}/{usage.totalSlots} locked
                </div>
              </div>
            ))}
          </div>

          <section className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-700">Quick Admin KOT:</span>
            <select
              value={quickTableNumber}
              onChange={(e) => setQuickTableNumber(e.target.value)}
              className="h-8 px-2 rounded border border-slate-300 text-xs bg-white"
            >
              {bucket.tablePlates.map((t) => (
                <option key={t.tableNumber} value={t.tableNumber}>
                  {t.tableLabel} ({t.plateColorName} / #{t.tokenNumber ?? t.tableNumber})
                </option>
              ))}
            </select>
            <select
              value={quickDishId}
              onChange={(e) => setQuickDishId(e.target.value)}
              className="h-8 px-2 rounded border border-slate-300 text-xs bg-white"
            >
              {bucket.dishes.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              value={quickQty}
              onChange={(e) => setQuickQty(e.target.value)}
              className="w-16 h-8 px-2 rounded border border-slate-300 text-xs font-mono"
            />
            <input
              type="text"
              value={quickNotes}
              onChange={(e) => setQuickNotes(e.target.value)}
              placeholder="Notes..."
              className="h-8 px-2 rounded border border-slate-300 text-xs"
            />
            <button
              type="button"
              disabled={!writable}
              onClick={handleQuickAdminTicket}
              className="h-8 px-3 rounded bg-slate-900 text-white text-xs font-bold cursor-pointer"
            >
              Create KOT
            </button>
            <span className="text-[11px] text-slate-500 ml-auto">
              Cart items: {currentCart.length}
            </span>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
              <span>
                Scheduler Suggestions ({suggestions.length}) · Active Batches ({activeBatches.length})
              </span>
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {suggestions.map((sug) => (
                <div
                  key={sug.id}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900">{sug.summaryLabel}</div>
                    <div className="text-[11px] text-slate-500">
                      {sug.cooktopName} · {sug.nextWaveLabel || 'Single wave'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!writable || !sug.canStartNow}
                    onClick={() => handleStartSuggestion(sug)}
                    className="h-7 px-2.5 rounded bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span>Start</span>
                  </button>
                </div>
              ))}
              {activeBatches.map((b) => (
                <div
                  key={b.id}
                  className="rounded-xl border border-emerald-300 bg-emerald-50/40 p-3 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900">{b.label}</div>
                    <div className="text-[11px] text-slate-600">
                      <ChefHat className="w-3 h-3 inline mr-1" />
                      {b.cookName} · Locks {b.lockedSlots} slot
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!writable}
                    onClick={() => handleCompleteBatch(b.id)}
                    className="h-7 px-2.5 rounded bg-slate-900 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Done</span>
                  </button>
                </div>
              ))}
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {[...bucket.tickets].reverse().map((ticket) => {
              const expoVal = expoPlateInputByTicket[ticket.id] ?? ticket.plateColorName;
              return (
                <div
                  key={ticket.id}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                >
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold">
                      {ticket.kotNumber} · {ticket.tableLabel} ({ticket.plateColorName} / #
                      {ticket.tokenNumber || ticket.tableNumber})
                      {ticket.voided ? ' [VOID]' : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPaperKotTicket(ticket)}
                      className="h-7 px-2 rounded border border-slate-300 bg-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Printer className="w-3 h-3" />
                      <span>Paper KOT</span>
                    </button>
                  </div>
                  <div className="p-3 flex items-center justify-between gap-2 text-xs">
                    <span>{ticket.items.map((i) => `${i.qty}× ${i.dishName}`).join(', ')}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="text"
                        value={expoVal}
                        onChange={(e) =>
                          setExpoPlateInputByTicket((p) => ({
                            ...p,
                            [ticket.id]: e.target.value,
                          }))
                        }
                        className="h-7 w-20 px-1.5 rounded border border-slate-300 text-xs"
                      />
                      <button
                        type="button"
                        disabled={!writable}
                        onClick={() => {
                          const res = verifyTicketExpo(
                            bucket,
                            ticket.id,
                            expoVal,
                            actorName,
                            false,
                          );
                          onUpdateBucket(res.bucket);
                          if (res.mismatch || !res.ok) {
                            setInlineWarning(res.warning || 'Expo colour mismatch!');
                          }
                        }}
                        className="h-7 px-2 rounded bg-slate-900 text-white text-[11px] font-bold cursor-pointer"
                      >
                        {ticket.expoVerified ? <Check className="w-3 h-3 inline" /> : 'Verify'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {formattedPaperKot && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-4 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Sorted Paper KOT · {formattedPaperKot.kotNumber}
              </h3>
              <button
                type="button"
                onClick={() => setPaperKotTicket(null)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-[11px] whitespace-pre overflow-x-auto">
              {formattedPaperKot.text}
            </pre>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPaperKotTicket(null)}
                className="h-8 px-3 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                data-testid="kot-direct-print-thermal-btn"
                onClick={() => {
                  if (!formattedPaperKot) return;
                  const res = triggerDirectPrint({
                    target: 'kitchen_station',
                    printerName:
                      bucket.settings.defaultKitchenPrinter || 'Main Kitchen Printer',
                    content: formattedPaperKot.text,
                    directPrintEnabled: true,
                  });
                  if (!res.ok) {
                    setInlineWarning(res.error || 'Unable to print thermal KOT.');
                  } else {
                    setPaperKotTicket(null);
                  }
                }}
                className="h-8 px-3 rounded-lg bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                Print Thermal KOT
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
