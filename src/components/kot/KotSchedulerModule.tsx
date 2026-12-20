import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  ChefHat,
  Flame,
  Gamepad2,
  Layers,
  Palette,
  Play,
  Plus,
  Printer,
  Settings2,
  Sparkles,
  Trash2,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  KotBatchSuggestion,
  KotBusinessBucket,
  KotDishCategory,
  KotDishMaster,
  KotTicket,
} from '../../types/kot';
import { CartItem } from '../../types/billing';
import { ManagedProduct } from '../../types/inventory';
import { generateUuid } from '../../utils/money';
import {
  KotControlAction,
  mapKeyboardEventToKotAction,
  pollGamepadActions,
} from '../../utils/kotInputAdapter';
import {
  buildSmartScheduleSuggestions,
  completeKotBatch,
  completeKotTicketItem,
  createKotTicketFromOrder,
  formatSortedPaperKot,
  getAllCooktopUsages,
  pullKotItemToDisplay,
  startKotBatch,
  startKotTicketItem,
  syncCookCount,
  verifyTicketExpo,
} from '../../utils/kotScheduler';

interface KotSchedulerModuleProps {
  businessId: string;
  businessName: string;
  isWithGst: boolean;
  bucket: KotBusinessBucket;
  currentCart?: CartItem[];
  catalogProducts?: ManagedProduct[];
  writable: boolean;
  readOnlyReason?: string;
  actorName: string;
  onUpdateBucket: (next: KotBusinessBucket) => void;
  onNotify?: (msg: string) => void;
}

type KotTab = 'kitchen' | 'new_ticket' | 'master';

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
  writable,
  readOnlyReason,
  actorName,
  onUpdateBucket,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<KotTab>('kitchen');
  const [selectedDisplayIds, setSelectedDisplayIds] = useState<string[]>(() =>
    bucket.displays.map((d) => d.id),
  );
  const [manualCookId, setManualCookId] = useState<string>('');
  const [selectedItemIndex, setSelectedItemIndex] = useState<number>(0);
  const [joystickListening, setJoystickListening] = useState<boolean>(false);
  const [connectedGamepadName, setConnectedGamepadName] = useState<string | null>(null);
  const [lastInputAction, setLastInputAction] = useState<string | null>(null);
  const [inlineWarning, setInlineWarning] = useState<string | null>(null);
  const [paperKotTicket, setPaperKotTicket] = useState<KotTicket | null>(null);

  // "Take Order" modal / inline state
  const [pullTargetState, setPullTargetState] = useState<{
    ticketId: string;
    itemId: string;
    dishName: string;
    currentDisplayId: string;
  } | null>(null);
  const [pullTargetDisplayId, setPullTargetDisplayId] = useState<string>(
    () => bucket.displays[0]?.id ?? 'disp-main',
  );

  // Expo plate check per ticket
  const [expoPlateInputByTicket, setExpoPlateInputByTicket] = useState<Record<string, string>>({});

  // New Ticket Builder state
  const [newTableNumber, setNewTableNumber] = useState<string>(
    () => bucket.tablePlates[0]?.tableNumber ?? 'T1',
  );
  const [newCustomerNotes, setNewCustomerNotes] = useState<string>('');
  const [draftLines, setDraftLines] = useState<{ dishId: string; qty: number; note: string }[]>(() =>
    bucket.dishes[0] ? [{ dishId: bucket.dishes[0].id, qty: 2, note: '' }] : [],
  );

  // Master Setup state: New Dish form
  const [newDishName, setNewDishName] = useState('');
  const [newDishCode, setNewDishCode] = useState('');
  const [newDishCategory, setNewDishCategory] = useState<KotDishCategory>('Main');
  const [newDishCookSec, setNewDishCookSec] = useState('120');
  const [newDishPrepSec, setNewDishPrepSec] = useState('20');
  const [newDishStation, setNewDishStation] = useState('Main');
  const [newDishCooktopId, setNewDishCooktopId] = useState(
    () => bucket.cooktops[0]?.id ?? 'cooktop-tawa',
  );
  const [newDishBatchUnits, setNewDishBatchUnits] = useState('2');

  // Master Setup: New Table Plate Colour form
  const [newTableNumInput, setNewTableNumInput] = useState('');
  const [newTableLabelInput, setNewTableLabelInput] = useState('');
  const [newTableColorName, setNewTableColorName] = useState('Purple');
  const [newTableColorHex, setNewTableColorHex] = useState('#9333EA');

  // Live tick for order-age / max-wait calculation
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  const cooktopUsages = useMemo(() => getAllCooktopUsages(bucket), [bucket]);
  const suggestions = useMemo(
    () => buildSmartScheduleSuggestions(bucket, nowMs),
    [bucket, nowMs],
  );
  const activeBatches = useMemo(
    () => bucket.activeBatches.filter((b) => !b.doneAt),
    [bucket.activeBatches],
  );

  // Visible active/pending KDS items filtered by multi-selected displays
  const visibleItems = useMemo(() => {
    const displayFilter =
      selectedDisplayIds.length > 0
        ? new Set(selectedDisplayIds)
        : new Set(bucket.displays.map((d) => d.id));
    const list: { ticket: KotTicket; item: KotTicket['items'][number] }[] = [];
    for (const ticket of bucket.tickets) {
      for (const item of ticket.items) {
        if (item.status === 'done' || item.status === 'cancelled') continue;
        if (displayFilter.has(item.displayId)) {
          list.push({ ticket, item });
        }
      }
    }
    return list;
  }, [bucket.tickets, bucket.displays, selectedDisplayIds]);

  const activeItemsFlatRef = useRef(visibleItems);
  activeItemsFlatRef.current = visibleItems;

  const notify = (msg: string) => {
    onNotify?.(msg);
  };

  const handleToggleDisplay = (displayId: string) => {
    setSelectedDisplayIds((prev) => {
      if (prev.includes(displayId)) {
        return prev.length === 1 ? prev : prev.filter((id) => id !== displayId);
      }
      return [...prev, displayId];
    });
  };

  const handleStartSuggestion = (sug: KotBatchSuggestion) => {
    if (!writable) {
      setInlineWarning(readOnlyReason || 'KOT Scheduler is read-only.');
      return;
    }
    const res = startKotBatch(bucket, sug, actorName, manualCookId || undefined);
    if (!res.ok) {
      setInlineWarning(res.error || 'Unable to start batch.');
      return;
    }
    setInlineWarning(null);
    onUpdateBucket(res.bucket);
    notify(`Started batch: ${sug.summaryLabel}`);
  };

  const handleCompleteBatch = (batchId: string) => {
    if (!writable) {
      setInlineWarning(readOnlyReason || 'KOT Scheduler is read-only.');
      return;
    }
    const res = completeKotBatch(bucket, batchId, actorName);
    if (!res.ok) {
      setInlineWarning(res.error || 'Could not complete batch.');
      return;
    }
    setInlineWarning(null);
    onUpdateBucket(res.bucket);
    notify('Batch marked Done — cooktop slot released');
  };

  const handleStartSingleItem = (ticketId: string, itemId: string) => {
    if (!writable) {
      setInlineWarning(readOnlyReason || 'KOT Scheduler is read-only.');
      return;
    }
    const res = startKotTicketItem(bucket, ticketId, itemId, actorName, manualCookId || undefined);
    if (!res.ok) {
      setInlineWarning(res.error || 'Unable to start item.');
      return;
    }
    setInlineWarning(null);
    onUpdateBucket(res.bucket);
  };

  const handleDoneSingleItem = (ticketId: string, itemId: string) => {
    if (!writable) {
      setInlineWarning(readOnlyReason || 'KOT Scheduler is read-only.');
      return;
    }
    const res = completeKotTicketItem(bucket, ticketId, itemId, actorName);
    if (!res.ok) {
      setInlineWarning(res.error || 'Unable to complete item.');
      return;
    }
    setInlineWarning(null);
    onUpdateBucket(res.bucket);
  };

  const handleConfirmTakeOrder = () => {
    if (!pullTargetState) return;
    if (!writable) {
      setInlineWarning(readOnlyReason || 'KOT Scheduler is read-only.');
      return;
    }
    const res = pullKotItemToDisplay(
      bucket,
      pullTargetState.ticketId,
      pullTargetState.itemId,
      pullTargetDisplayId,
      actorName,
    );
    onUpdateBucket(res.bucket);
    if (res.blocked || !res.ok) {
      setInlineWarning(res.warning || 'Incompatible Take Order pull blocked.');
      return;
    }
    setInlineWarning(null);
    setPullTargetState(null);
    notify(`Pulled ${pullTargetState.dishName} to selected display`);
  };

  // Unified Hardware Input Dispatcher (Keyboard + Gamepad/Joystick Adapter)
  const executeControlAction = useRef<(action: KotControlAction) => void>(() => {});
  executeControlAction.current = (action: KotControlAction) => {
    setLastInputAction(action);
    const items = activeItemsFlatRef.current;
    if (action === 'NAV_PREV') {
      setSelectedItemIndex((i) => Math.max(0, i - 1));
      return;
    }
    if (action === 'NAV_NEXT') {
      setSelectedItemIndex((i) => Math.min(Math.max(0, items.length - 1), i + 1));
      return;
    }
    if (action === 'NEXT_DISPLAY' || action === 'PREV_DISPLAY') {
      const idx = bucket.displays.findIndex((d) => selectedDisplayIds.includes(d.id));
      const delta = action === 'NEXT_DISPLAY' ? 1 : -1;
      const nextIdx = (idx + delta + bucket.displays.length) % Math.max(1, bucket.displays.length);
      if (bucket.displays[nextIdx]) {
        setSelectedDisplayIds([bucket.displays[nextIdx].id]);
      }
      return;
    }

    const currentEntry = items[selectedItemIndex];
    if (!currentEntry) return;
    if (action === 'START_SELECTED' && currentEntry.item.status === 'pending') {
      handleStartSingleItem(currentEntry.ticket.id, currentEntry.item.id);
    } else if (action === 'DONE_SELECTED') {
      handleDoneSingleItem(currentEntry.ticket.id, currentEntry.item.id);
    } else if (action === 'TAKE_ORDER_PULL') {
      setPullTargetState({
        ticketId: currentEntry.ticket.id,
        itemId: currentEntry.item.id,
        dishName: currentEntry.item.dishName,
        currentDisplayId: currentEntry.item.displayId,
      });
      const alt = bucket.displays.find((d) => d.id !== currentEntry.item.displayId);
      if (alt) setPullTargetDisplayId(alt.id);
    }
  };

  useEffect(() => {
    if (activeTab !== 'kitchen') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const action = mapKeyboardEventToKotAction(e);
      if (!action) return;
      e.preventDefault();
      executeControlAction.current(action);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab]);

  // Gamepad / Joystick polling loop when toggled ON
  const prevGamepadBtnsRef = useRef<boolean[]>([]);
  useEffect(() => {
    if (!joystickListening || activeTab !== 'kitchen') {
      prevGamepadBtnsRef.current = [];
      return;
    }
    let rafId = 0;
    const tick = () => {
      const nav = window.navigator as Navigator & {
        getGamepads?: () => (Gamepad | null)[];
      };
      const pads = typeof nav.getGamepads === 'function' ? nav.getGamepads() : [];
      const firstPad = Array.from(pads || []).find((p) => Boolean(p && p.connected)) ?? null;
      const poll = pollGamepadActions(firstPad, prevGamepadBtnsRef.current);
      prevGamepadBtnsRef.current = poll.nextButtonsState;
      setConnectedGamepadName(poll.connectedName ?? null);
      for (const act of poll.actions) {
        executeControlAction.current(act);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [joystickListening, activeTab]);

  const handleLoadFromCart = () => {
    if (currentCart.length === 0) {
      setInlineWarning('Billing cart is empty — add dishes directly below or from Billing.');
      return;
    }
    const mapped: { dishId: string; qty: number; note: string }[] = [];
    for (const ci of currentCart) {
      const match =
        bucket.dishes.find(
          (d) =>
            d.productId === ci.productId ||
            d.name.toLowerCase() === ci.name.toLowerCase() ||
            d.shortCode.toLowerCase() === ci.shortcutCode.toLowerCase(),
        ) ?? bucket.dishes[0];
      if (match) {
        mapped.push({
          dishId: match.id,
          qty: Math.max(1, Math.round(ci.qty)),
          note: ci.name !== match.name ? `Billing item: ${ci.name}` : '',
        });
      }
    }
    if (mapped.length > 0) {
      setDraftLines(mapped);
      setInlineWarning(null);
    }
  };

  const handleCreateTicket = () => {
    if (!writable) {
      setInlineWarning(readOnlyReason || 'KOT Scheduler is read-only.');
      return;
    }
    try {
      const next = createKotTicketFromOrder(bucket, {
        tableNumber: newTableNumber,
        customerNotes: newCustomerNotes,
        createdBy: actorName,
        lines: draftLines,
      });
      onUpdateBucket(next);
      setInlineWarning(null);
      setNewCustomerNotes('');
      setActiveTab('kitchen');
      notify('KOT ticket created and sent to Kitchen Displays');
    } catch (err) {
      setInlineWarning(err instanceof Error ? err.message : 'Unable to create KOT ticket.');
    }
  };

  const handleAddDishMaster = () => {
    if (!writable || !newDishName.trim()) return;
    const dish: KotDishMaster = {
      id: generateUuid(),
      name: newDishName.trim(),
      shortCode: (newDishCode.trim() || newDishName.trim().slice(0, 6)).toUpperCase(),
      category: newDishCategory,
      cookTimeSec: Math.max(10, parseInt(newDishCookSec, 10) || 120),
      prepBufferSec: Math.max(0, parseInt(newDishPrepSec, 10) || 15),
      station: newDishStation.trim() || 'Main',
      cooktopId: newDishCooktopId,
      batchUnitsPerSlot: Math.max(1, parseInt(newDishBatchUnits, 10) || 1),
    };
    onUpdateBucket({
      ...bucket,
      dishes: [...bucket.dishes, dish],
    });
    setNewDishName('');
    setNewDishCode('');
    notify(`Added dish master: ${dish.name}`);
  };

  const handleAddOrUpdateTablePlate = () => {
    if (!writable || !newTableNumInput.trim() || !newTableColorName.trim()) return;
    const tableNum = newTableNumInput.trim().toUpperCase();
    const existingIdx = bucket.tablePlates.findIndex(
      (t) => t.tableNumber.toLowerCase() === tableNum.toLowerCase(),
    );
    const record = {
      tableNumber: tableNum,
      tableLabel: newTableLabelInput.trim() || `Table ${tableNum}`,
      plateColorName: newTableColorName.trim(),
      plateColorHex: newTableColorHex || '#9333EA',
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
    notify(`Saved table plate colour: ${record.tableLabel} -> ${record.plateColorName}`);
  };

  const formattedPaperKot = useMemo(
    () => (paperKotTicket ? formatSortedPaperKot(paperKotTicket) : null),
    [paperKotTicket],
  );

  return (
    <div data-testid="kot-scheduler-module" className="space-y-4">
      {/* Header Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <UtensilsCrossed className="w-5 h-5 text-orange-600 shrink-0" aria-hidden="true" />
              <span>Restaurant KOT &amp; Smart Kitchen Scheduler</span>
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
            Cooktop capacity slot locking · Cross-table batch suggestions · Multi-display Take Order &amp; Plate-colour Expo
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0">
          <button
            type="button"
            data-testid="kot-tab-kitchen"
            onClick={() => setActiveTab('kitchen')}
            className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'kitchen'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-white'
            }`}
          >
            <Flame className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Kitchen Displays ({visibleItems.length})</span>
          </button>
          <button
            type="button"
            data-testid="kot-tab-new-ticket"
            onClick={() => setActiveTab('new_ticket')}
            className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'new_ticket'
                ? 'bg-blue-700 text-white'
                : 'text-slate-600 hover:bg-white'
            }`}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New KOT Ticket</span>
          </button>
          <button
            type="button"
            data-testid="kot-tab-master"
            onClick={() => setActiveTab('master')}
            className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'master'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-white'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Master Setup</span>
          </button>
        </div>
      </div>

      {!writable && (
        <div
          data-testid="kot-readonly-banner"
          className="px-4 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 text-xs font-semibold flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
          <span>{readOnlyReason || 'KOT add-on is expired / read-only. Active tickets remain viewable.'}</span>
        </div>
      )}

      {inlineWarning && (
        <div
          role="alert"
          data-testid="kot-inline-warning"
          className="px-4 py-2.5 rounded-xl border border-rose-300 bg-rose-50 text-rose-950 text-xs font-semibold flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{inlineWarning}</span>
          </div>
          <button
            type="button"
            onClick={() => setInlineWarning(null)}
            className="text-rose-700 hover:text-rose-950 cursor-pointer"
            aria-label="Dismiss warning"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TAB 1: LIVE KITCHEN & SMART SCHEDULER */}
      {activeTab === 'kitchen' && (
        <div className="space-y-4">
          {/* Control Bar: Displays (Multi-Select), Cooks Auto-Balance, & Keyboard/Joystick Adapter */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-700 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-slate-500" />
                Displays (Multi-Select):
              </span>
              {bucket.displays.map((disp) => {
                const selected = selectedDisplayIds.includes(disp.id);
                return (
                  <button
                    key={disp.id}
                    type="button"
                    data-testid={`kot-display-toggle-${disp.id}`}
                    aria-pressed={selected}
                    onClick={() => handleToggleDisplay(disp.id)}
                    className={`h-7 px-2.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                      selected
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {disp.name}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-slate-500" />
                <select
                  aria-label="Assign cook"
                  data-testid="kot-cook-select"
                  value={manualCookId}
                  onChange={(e) => setManualCookId(e.target.value)}
                  className="h-7 px-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
                >
                  <option value="">
                    Auto-Balance ({bucket.settings.numberOfCooks} Cooks)
                  </option>
                  {bucket.cooks
                    .slice(0, bucket.settings.numberOfCooks)
                    .map((cook) => (
                      <option key={cook.id} value={cook.id}>
                        {cook.name}
                      </option>
                    ))}
                </select>
              </div>

              <button
                type="button"
                data-testid="kot-joystick-toggle"
                onClick={() => setJoystickListening((v) => !v)}
                className={`h-7 px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                  joystickListening
                    ? 'bg-indigo-700 border-indigo-700 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Gamepad2 className="w-3.5 h-3.5" />
                <span>
                  {joystickListening
                    ? connectedGamepadName
                      ? `Joystick: ${connectedGamepadName}`
                      : 'Joystick Listening'
                    : 'Joystick: Parked'}
                </span>
              </button>
            </div>
          </div>

          <div className="text-[11px] text-slate-500 px-1 flex flex-wrap items-center justify-between gap-2">
            <span>
              Shortcuts: <strong className="font-mono text-slate-700">↑/↓</strong> Navigate ·{' '}
              <strong className="font-mono text-slate-700">Enter / F2</strong> Start ·{' '}
              <strong className="font-mono text-slate-700">D / F4</strong> Done ·{' '}
              <strong className="font-mono text-slate-700">T</strong> Take Order ·{' '}
              <strong className="font-mono text-slate-700">[ / ]</strong> Switch Display
            </span>
            {lastInputAction && (
              <span data-testid="kot-last-input-action" className="font-mono text-blue-700 font-semibold">
                Last input: {lastInputAction}
              </span>
            )}
          </div>

          {/* Cooktop Burner / Slot Capacity Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {cooktopUsages.map((usage) => (
              <div
                key={usage.cooktopId}
                data-testid={`cooktop-usage-${usage.cooktopId}`}
                className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between"
              >
                <div>
                  <div className="text-xs font-bold text-slate-900">{usage.name}</div>
                  <div className="text-[11px] text-slate-500">Station: {usage.station}</div>
                </div>
                <div className="text-right">
                  <div className="font-mono tabular-nums text-xs font-extrabold text-slate-900">
                    {usage.lockedSlots}/{usage.totalSlots} locked
                  </div>
                  <div
                    className={`text-[10.5px] font-semibold ${
                      usage.freeSlots > 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {usage.freeSlots} slot(s) free
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Smart Scheduler & Cross-Table Batch Suggestions */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                <span>Smart Scheduler &amp; Cross-Table Suggestions ({suggestions.length})</span>
              </h2>
              <span className="text-[11px] text-slate-500 font-mono">
                Max-wait guard: {Math.round(bucket.settings.maxWaitThresholdSec / 60)}m
              </span>
            </div>

            {suggestions.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">
                No pending batches to schedule. Create a New KOT Ticket to start scheduling.
              </p>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                {suggestions.map((sug) => (
                  <div
                    key={sug.id}
                    data-testid={`kot-suggestion-${sug.id}`}
                    className={`rounded-xl border p-3 flex flex-col justify-between gap-2 ${
                      sug.maxWaitTriggered
                        ? 'border-rose-300 bg-rose-50/40'
                        : sug.isCrossTable
                          ? 'border-blue-300 bg-blue-50/30'
                          : 'border-slate-200 bg-slate-50/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-extrabold text-slate-900">
                            {sug.summaryLabel}
                          </span>
                          {sug.isCrossTable && (
                            <span className="px-1.5 py-0.5 rounded bg-blue-700 text-white text-[10px] font-bold">
                              Cross-Table Batch
                            </span>
                          )}
                          {sug.maxWaitTriggered && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                              Max-Wait Priority
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5">
                          {sug.cooktopName} ({sug.station}) · ~{Math.round(sug.estimatedTotalSec)}s cook · Locks {sug.slotsNeeded} slot
                        </div>
                        {sug.nextWaveLabel && (
                          <div className="text-[11px] font-semibold text-amber-800 mt-0.5">
                            {sug.nextWaveLabel}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {sug.entries.map((e) => (
                            <span
                              key={e.ticketItemId}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[10.5px] font-medium"
                            >
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: e.plateColorHex }}
                              />
                              <span>
                                {e.kotNumber} ({e.tableNumber} · {e.plateColorName}): {e.suggestedQty}×
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={!writable || !sug.canStartNow}
                        data-testid={`kot-start-batch-${sug.id}`}
                        onClick={() => handleStartSuggestion(sug)}
                        className="h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        <span>Start Batch</span>
                      </button>
                    </div>
                    {!sug.canStartNow && sug.reasonIfBlocked && (
                      <div className="text-[11px] font-semibold text-rose-700">
                        {sug.reasonIfBlocked}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Active Running Batches (Click Done to release cooktop slot) */}
          {activeBatches.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <ChefHat className="w-3.5 h-3.5 text-emerald-700" />
                <span>In-Progress Batches ({activeBatches.length})</span>
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {activeBatches.map((batch) => (
                  <div
                    key={batch.id}
                    data-testid={`kot-active-batch-${batch.id}`}
                    className="rounded-xl border border-emerald-300 bg-emerald-50/40 p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 truncate">
                        {batch.label}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Cook: <strong>{batch.cookName || 'Kitchen'}</strong> · Locks {batch.lockedSlots} slot(s)
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!writable}
                      data-testid={`kot-done-batch-${batch.id}`}
                      onClick={() => handleCompleteBatch(batch.id)}
                      className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Done (Release Slot)</span>
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Kitchen Display Cards per Ticket (with Table + Bound Plate Colour + Customer Notes + Expo Check + Paper KOT) */}
          <div className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Kitchen Display Tickets ({bucket.tickets.length})
            </h2>
            {bucket.tickets.length === 0 ? (
              <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-xs text-slate-500">
                No KOT tickets yet for {businessName}. Click &ldquo;New KOT Ticket&rdquo; to create one.
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                {[...bucket.tickets].reverse().map((ticket) => {
                  const displayFilter =
                    selectedDisplayIds.length > 0
                      ? new Set(selectedDisplayIds)
                      : new Set(bucket.displays.map((d) => d.id));
                  const ticketItems = ticket.items.filter((i) => displayFilter.has(i.displayId));
                  if (ticketItems.length === 0) return null;

                  const expoVal =
                    expoPlateInputByTicket[ticket.id] ?? ticket.plateColorName;

                  return (
                    <div
                      key={ticket.id}
                      data-testid={`kot-ticket-card-${ticket.kotNumber}`}
                      className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
                    >
                      <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-xs font-extrabold text-slate-900">
                            {ticket.kotNumber}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[11px] font-bold">
                            {ticket.tableLabel}
                          </span>
                          <span
                            data-testid={`kot-ticket-plate-${ticket.kotNumber}`}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border border-slate-300 bg-white text-[11px] font-bold text-slate-800"
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-black/20"
                              style={{ backgroundColor: ticket.plateColorHex }}
                            />
                            <span>{ticket.plateColorName} Plate</span>
                          </span>
                        </div>

                        <button
                          type="button"
                          data-testid={`kot-paper-btn-${ticket.kotNumber}`}
                          onClick={() => setPaperKotTicket(ticket)}
                          className="h-7 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Printer className="w-3 h-3" />
                          <span>Paper KOT</span>
                        </button>
                      </div>

                      {ticket.customerNotes && (
                        <div className="px-3.5 py-1.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-950 font-medium">
                          Note: {ticket.customerNotes}
                        </div>
                      )}

                      <div className="divide-y divide-slate-100">
                        {ticketItems.map((item) => {
                          const flatIdx = visibleItems.findIndex((v) => v.item.id === item.id);
                          const isHighlighted = flatIdx >= 0 && flatIdx === selectedItemIndex;
                          const dispName =
                            bucket.displays.find((d) => d.id === item.displayId)?.name ??
                            item.station;
                          return (
                            <div
                              key={item.id}
                              data-testid={`kot-item-row-${item.id}`}
                              onClick={() => {
                                if (flatIdx >= 0) setSelectedItemIndex(flatIdx);
                              }}
                              className={`px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
                                isHighlighted ? 'bg-blue-50/70 ring-1 ring-inset ring-blue-400' : ''
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono text-xs font-extrabold text-slate-900">
                                    {item.qty}×
                                  </span>
                                  <span className="text-xs font-bold text-slate-900">
                                    {item.dishName}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold text-slate-600">
                                    {item.category}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[10px] font-semibold">
                                    {dispName}
                                  </span>
                                  {item.doneQty > 0 && item.doneQty < item.qty && (
                                    <span className="font-mono text-[10px] font-bold text-amber-800">
                                      ({item.doneQty}/{item.qty} done)
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  Cook ~{item.cookTimeSec}s + prep {item.prepBufferSec}s
                                  {item.assignedCookName ? ` · Cook: ${item.assignedCookName}` : ''}
                                  {item.note ? ` · ${item.note}` : ''}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {item.status !== 'done' && (
                                  <button
                                    type="button"
                                    disabled={!writable}
                                    data-testid={`kot-take-order-btn-${item.id}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPullTargetState({
                                        ticketId: ticket.id,
                                        itemId: item.id,
                                        dishName: item.dishName,
                                        currentDisplayId: item.displayId,
                                      });
                                      const alt = bucket.displays.find((d) => d.id !== item.displayId);
                                      if (alt) setPullTargetDisplayId(alt.id);
                                    }}
                                    className="h-7 px-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                                  >
                                    <ArrowRightLeft className="w-3 h-3" />
                                    <span>Take Order</span>
                                  </button>
                                )}

                                {item.status === 'pending' && (
                                  <button
                                    type="button"
                                    disabled={!writable}
                                    data-testid={`kot-item-start-${item.id}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleStartSingleItem(ticket.id, item.id);
                                    }}
                                    className="h-7 px-2.5 rounded-md bg-blue-700 hover:bg-blue-800 disabled:opacity-45 text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    OK / Start
                                  </button>
                                )}

                                {item.status !== 'done' ? (
                                  <button
                                    type="button"
                                    disabled={!writable}
                                    data-testid={`kot-item-done-${item.id}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDoneSingleItem(ticket.id, item.id);
                                    }}
                                    className="h-7 px-2.5 rounded-md bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    Done
                                  </button>
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10.5px] font-bold">
                                    Done
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Expo Plate-Colour Verification Footer */}
                      <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-700">Expo Plate Check:</span>
                          <input
                            type="text"
                            aria-label={`Expo plate colour for ${ticket.kotNumber}`}
                            data-testid={`kot-expo-input-${ticket.kotNumber}`}
                            value={expoVal}
                            onChange={(e) =>
                              setExpoPlateInputByTicket((prev) => ({
                                ...prev,
                                [ticket.id]: e.target.value,
                              }))
                            }
                            className="h-7 w-24 px-2 rounded border border-slate-300 bg-white text-xs"
                          />
                          <button
                            type="button"
                            disabled={!writable}
                            data-testid={`kot-expo-verify-${ticket.kotNumber}`}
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
                                setInlineWarning(res.warning || 'Plate colour mismatch at expo.');
                              } else {
                                setInlineWarning(null);
                                notify(`Expo plate verified for ${ticket.kotNumber}`);
                              }
                            }}
                            className="h-7 px-2.5 rounded bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Verify Plate
                          </button>
                        </div>

                        {ticket.expoVerified ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-bold text-[11px]">
                            <Check className="w-3.5 h-3.5" />
                            <span>Expo Verified ({ticket.expoPlateCheckColor})</span>
                          </span>
                        ) : ticket.expoMismatchWarning ? (
                          <span
                            data-testid={`kot-expo-mismatch-${ticket.kotNumber}`}
                            className="text-rose-700 font-bold text-[11px]"
                          >
                            {ticket.expoMismatchWarning}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: NEW KOT TICKET BUILDER */}
      {activeTab === 'new_ticket' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Create KOT Order Ticket</h2>
            <button
              type="button"
              onClick={handleLoadFromCart}
              className="h-8 px-3 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-900 text-xs font-semibold cursor-pointer"
            >
              Load Current Billing Cart ({currentCart.length})
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Table &amp; Bound Plate Colour
              </label>
              <select
                value={newTableNumber}
                onChange={(e) => setNewTableNumber(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
              >
                {bucket.tablePlates.map((t) => (
                  <option key={t.tableNumber} value={t.tableNumber}>
                    {t.tableLabel} ({t.tableNumber}) — {t.plateColorName} Plate
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Customer Notes (printed on KOT &amp; KDS)
              </label>
              <input
                type="text"
                value={newCustomerNotes}
                onChange={(e) => setNewCustomerNotes(e.target.value)}
                placeholder="e.g. Less oil, Crispy dosa, Extra chutney..."
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">Order Lines</span>
              <button
                type="button"
                onClick={() =>
                  bucket.dishes[0] &&
                  setDraftLines((prev) => [
                    ...prev,
                    { dishId: bucket.dishes[0].id, qty: 1, note: '' },
                  ])
                }
                className="h-7 px-2.5 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
              >
                + Add Dish Line
              </button>
            </div>

            {draftLines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <select
                  value={line.dishId}
                  onChange={(e) =>
                    setDraftLines((prev) =>
                      prev.map((l, i) => (i === idx ? { ...l, dishId: e.target.value } : l)),
                    )
                  }
                  className="sm:col-span-5 h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  {bucket.dishes.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} [{d.category} · {d.station} · {d.batchUnitsPerSlot}/slot]
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={line.qty}
                  onChange={(e) =>
                    setDraftLines((prev) =>
                      prev.map((l, i) =>
                        i === idx ? { ...l, qty: Math.max(1, parseInt(e.target.value, 10) || 1) } : l,
                      ),
                    )
                  }
                  className="sm:col-span-2 h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                />
                <input
                  type="text"
                  value={line.note}
                  onChange={(e) =>
                    setDraftLines((prev) =>
                      prev.map((l, i) => (i === idx ? { ...l, note: e.target.value } : l)),
                    )
                  }
                  placeholder="Line note (optional)"
                  className="sm:col-span-4 h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs"
                />
                <button
                  type="button"
                  onClick={() => setDraftLines((prev) => prev.filter((_, i) => i !== idx))}
                  className="sm:col-span-1 h-8 flex items-center justify-center text-slate-400 hover:text-rose-600 cursor-pointer"
                  aria-label="Remove line"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={!writable || draftLines.length === 0}
              data-testid="kot-create-submit-btn"
              onClick={handleCreateTicket}
              className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
            >
              Send to Kitchen Displays
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: MASTER SETUP (DISHES, COOKTOPS/COOKS/DISPLAYS, TABLE PLATE COLOURS) */}
      {activeTab === 'master' && (
        <div className="space-y-4">
          {/* 1. Cooktops, Cooks Count & Display Interchange Mapping */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Cooks, Cooktop Slot Capacity &amp; Display Interchange Mapping
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
                  Max-Wait Guard (Seconds)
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
                    checked={bucket.settings.autoBalanceCooks}
                    onChange={(e) =>
                      onUpdateBucket({
                        ...bucket,
                        settings: { ...bucket.settings, autoBalanceCooks: e.target.checked },
                      })
                    }
                  />
                  <span>Auto-Balance Across Displays</span>
                </label>
              </div>
            </div>

            {/* Display-level allowedDishes interchange */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
              {bucket.displays.map((disp) => (
                <div key={disp.id} className="rounded-lg border border-slate-200 p-2.5 space-y-2">
                  <div className="text-xs font-bold text-slate-900">
                    {disp.name} ({disp.station})
                  </div>
                  <div className="text-[11px] text-slate-500">Allowed Categories (Take Order):</div>
                  <div className="flex flex-wrap gap-1.5">
                    {DISH_CATEGORIES.map((cat) => {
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

          {/* 2. Admin-Editable Per-Table Plate Colours (NO Fixed Pool Lock) */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-purple-700" />
              <span>Editable Table Plate Colours (Custom Colours Supported)</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {bucket.tablePlates.map((tp) => (
                <div
                  key={tp.tableNumber}
                  className="rounded-lg border border-slate-200 p-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900">
                      {tp.tableLabel} ({tp.tableNumber})
                    </div>
                    <div className="flex items-center gap-1.5 mt-1">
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
                    aria-label={`Plate colour hex for ${tp.tableNumber}`}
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
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-100">
              <input
                type="text"
                disabled={!writable}
                value={newTableNumInput}
                onChange={(e) => setNewTableNumInput(e.target.value)}
                placeholder="Table # (e.g. T5)"
                className="h-8 px-2 rounded-lg border border-slate-300 text-xs"
              />
              <input
                type="text"
                disabled={!writable}
                value={newTableLabelInput}
                onChange={(e) => setNewTableLabelInput(e.target.value)}
                placeholder="Label (Table 5)"
                className="h-8 px-2 rounded-lg border border-slate-300 text-xs"
              />
              <input
                type="text"
                disabled={!writable}
                value={newTableColorName}
                onChange={(e) => setNewTableColorName(e.target.value)}
                placeholder="Any colour name..."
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
                Save Table Colour
              </button>
            </div>
          </section>

          {/* 3. Dish Master List + Add Form */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Dishes Master (Cook Time, Buffer &amp; Batch Units/Slot)
            </h2>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 pr-2">Dish</th>
                    <th className="py-1.5 px-2">Category</th>
                    <th className="py-1.5 px-2">Station</th>
                    <th className="py-1.5 px-2 text-right">Cook (s)</th>
                    <th className="py-1.5 px-2 text-right">Buffer (s)</th>
                    <th className="py-1.5 px-2 text-right">Batch / Slot</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bucket.dishes.map((d) => (
                    <tr key={d.id}>
                      <td className="py-1.5 pr-2 font-semibold text-slate-900">
                        {d.name} <span className="font-mono text-slate-400">({d.shortCode})</span>
                      </td>
                      <td className="py-1.5 px-2">{d.category}</td>
                      <td className="py-1.5 px-2">{d.station}</td>
                      <td className="py-1.5 px-2 text-right font-mono">{d.cookTimeSec}</td>
                      <td className="py-1.5 px-2 text-right font-mono">{d.prepBufferSec}</td>
                      <td className="py-1.5 px-2 text-right font-mono font-bold">
                        {d.batchUnitsPerSlot}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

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
                {DISH_CATEGORIES.map((c) => (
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
                value={newDishCookSec}
                onChange={(e) => setNewDishCookSec(e.target.value)}
                placeholder="Cook s"
                title="cook_time_sec"
                className="h-8 px-2 rounded-lg border border-slate-300 text-xs font-mono"
              />
              <input
                type="number"
                disabled={!writable}
                value={newDishPrepSec}
                onChange={(e) => setNewDishPrepSec(e.target.value)}
                placeholder="Buf s"
                title="prep_buffer_sec"
                className="h-8 px-2 rounded-lg border border-slate-300 text-xs font-mono"
              />
              <input
                type="number"
                disabled={!writable}
                value={newDishBatchUnits}
                onChange={(e) => setNewDishBatchUnits(e.target.value)}
                placeholder="Units/slot"
                title="batch_units_per_slot"
                className="h-8 px-2 rounded-lg border border-slate-300 text-xs font-mono"
              />
              <button
                type="button"
                disabled={!writable || !newDishName.trim()}
                onClick={handleAddDishMaster}
                className="h-8 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
              >
                Add Dish
              </button>
            </div>
          </section>
        </div>
      )}

      {/* "Take Order" Pull Modal */}
      {pullTargetState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Take Order pull between displays"
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-4 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Take Order · Pull &ldquo;{pullTargetState.dishName}&rdquo;
              </h3>
              <button
                type="button"
                onClick={() => setPullTargetState(null)}
                className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Select target display. Allowed only when display&apos;s allowedDishes mapping matches.
            </p>
            <select
              data-testid="kot-pull-target-select"
              value={pullTargetDisplayId}
              onChange={(e) => setPullTargetDisplayId(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
            >
              {bucket.displays.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} (Allows: {d.allowedCategories.join(', ')})
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPullTargetState(null)}
                className="h-8 px-3 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="kot-pull-confirm-btn"
                onClick={handleConfirmTakeOrder}
                className="h-8 px-3 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer"
              >
                Pull to Display
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sorted Paper KOT Preview Modal */}
      {formattedPaperKot && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Sorted Paper KOT Preview"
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
                className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre
              data-testid="kot-paper-preview-text"
              className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-[11px] leading-relaxed overflow-x-auto whitespace-pre"
            >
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
                onClick={() => window.print()}
                className="h-8 px-3 rounded-lg bg-blue-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Thermal KOT</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
