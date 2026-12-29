import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Bell,
  CheckCircle2,
  Clock,
  CornerDownLeft,
  Delete,
  LogOut,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { CartItem, Category, HeldBill, Product, QuantityInputMode } from '../../types/billing';
import {
  KotBusinessBucket,
  KotDishMaster,
  KotLocalStaffAccount,
  KotOrderType,
  KotTicket,
} from '../../types/kot';
import { computeKeypadQuantity, formatCompactPrice, formatCurrency } from '../../utils/billing';
import {
  filterServantDishesTwoRow,
  resolveServantFoodTypeCategories,
} from '../../utils/touchKeyboardRouting';
import { TouchQuantityKeypad } from '../TouchQuantityKeypad';
import { playTapCue } from '../../utils/soundCues';
import {
  closeTableAllSeatsToCashierHold,
  closeTableSeatToCashierHold,
  getEffectiveDishesWithRates,
  getKotWaitTimerState,
  getSeatKey,
  getTableSeatSlots,
  openTableSeat,
  sendSeatOrderToKitchen,
  toggleSeatBillRequest,
  transferSeatOrders,
} from '../../utils/kotScheduler';

interface TableServantViewProps {
  businessName: string;
  isWithGst: boolean;
  bucket: KotBusinessBucket;
  account: KotLocalStaffAccount;
  catalogProducts?: Product[];
  billingCategories?: Category[];
  soundEnabled?: boolean;
  writable: boolean;
  readOnlyReason?: string;
  onUpdateBucket: (next: KotBusinessBucket) => void;
  onKotCreatedForStock?: (ticket: KotTicket, updatedBucket: KotBusinessBucket) => void;
  onSendSeatToCashierHold: (heldBill: HeldBill, closedSeatLabel: string) => void;
  onSignOut: () => void;
  onNotify?: (msg: string) => void;
}

const QUICK_MODIFIERS = ['Allergy', 'Rush', 'Hold', 'Less spicy', 'No onion', 'Extra crisp', 'No sugar'];

interface DraftOrderLine {
  dishId: string;
  qty: number;
  note: string;
  modifiers: string[];
}

export const TableServantView: React.FC<TableServantViewProps> = ({
  businessName,
  isWithGst,
  bucket,
  account,
  catalogProducts = [],
  billingCategories = [],
  soundEnabled = true,
  writable,
  readOnlyReason,
  onUpdateBucket,
  onKotCreatedForStock,
  onSendSeatToCashierHold,
  onSignOut,
  onNotify,
}) => {
  const dishes = useMemo(
    () => getEffectiveDishesWithRates(bucket, catalogProducts),
    [bucket, catalogProducts],
  );

  const [selectedTableNum, setSelectedTableNum] = useState<string>(
    () => bucket.tablePlates[0]?.tableNumber ?? 'T1',
  );
  const [selectedSeatNum, setSelectedSeatNum] = useState<number>(1);
  const [orderType, setOrderType] = useState<KotOrderType>('dine_in');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedFoodCategoryId, setSelectedFoodCategoryId] = useState<string>('all');
  const [servantSearch, setServantSearch] = useState<string>('');
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [selectedDishId, setSelectedDishId] = useState<string | null>(null);
  const [qtyMode, setQtyMode] = useState<QuantityInputMode>('DIRECT');
  const [baseQty, setBaseQty] = useState<number>(0);
  const [digitBuffer, setDigitBuffer] = useState<string>('');

  const availableCategories = useMemo(
    () => [
      'All',
      ...(bucket.dishCategories && bucket.dishCategories.length > 0
        ? bucket.dishCategories
        : ['Starters', 'Main', 'Side', 'Gravy', 'Pre-Cooked']),
    ],
    [bucket.dishCategories],
  );
  const foodTypeCategories = useMemo(
    () => resolveServantFoodTypeCategories(billingCategories),
    [billingCategories],
  );
  useEffect(() => {
    if (
      selectedFoodCategoryId !== 'all' &&
      !foodTypeCategories.some((c) => c.id === selectedFoodCategoryId)
    ) {
      setSelectedFoodCategoryId('all');
    }
  }, [foodTypeCategories, selectedFoodCategoryId]);
  const [customerNotes, setCustomerNotes] = useState<string>('');
  const [draftLines, setDraftLines] = useState<DraftOrderLine[]>([]);
  const [statusAlert, setStatusAlert] = useState<string | null>(null);

  // Close warning confirmation dialog state (Seat OR Combined Table Split)
  const [closeConfirmMode, setCloseConfirmMode] = useState<
    null | { kind: 'seat' } | { kind: 'table_split' | 'table_combined' }
  >(null);

  // Transfer seat modal state
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferTargetTable, setTransferTargetTable] = useState<string>(
    () => bucket.tablePlates[1]?.tableNumber ?? bucket.tablePlates[0]?.tableNumber ?? 'T1',
  );
  const [transferTargetSeat, setTransferTargetSeat] = useState<number>(1);

  // Numeric/Machine mode local state
  const [machineStage, setMachineStage] = useState<'CODE' | 'QTY'>('CODE');
  const [machineCodeInput, setMachineCodeInput] = useState<string>('');
  const [machineQtyInput, setMachineQtyInput] = useState<string>('');
  const [machineSelectedDish, setMachineSelectedDish] = useState<KotDishMaster | null>(null);

  // Live timer refresh (10s)
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 10000);
    return () => window.clearInterval(id);
  }, []);

  const selectedTable = useMemo(
    () =>
      bucket.tablePlates.find((t) => t.tableNumber === selectedTableNum) ??
      bucket.tablePlates[0] ??
      null,
    [bucket.tablePlates, selectedTableNum],
  );

  const seatSlots = useMemo(
    () => (selectedTable ? getTableSeatSlots(selectedTable) : []),
    [selectedTable],
  );

  const activeSeatKey = selectedTable
    ? getSeatKey(selectedTable.tableNumber, selectedSeatNum)
    : '';
  const activeSeatSession = useMemo(
    () => (bucket.seatSessions ?? []).find((s) => s.seatKey === activeSeatKey) ?? null,
    [bucket.seatSessions, activeSeatKey],
  );

  const openSeatsOnSelectedTable = useMemo(
    () =>
      (bucket.seatSessions ?? []).filter(
        (s) => s.tableNumber === selectedTable?.tableNumber && s.status === 'open',
      ),
    [bucket.seatSessions, selectedTable?.tableNumber],
  );

  const seatWaitTimer = useMemo(
    () =>
      activeSeatSession?.openedAt
        ? getKotWaitTimerState(activeSeatSession.openedAt, nowMs)
        : null,
    [activeSeatSession?.openedAt, nowMs],
  );

  const filteredEntries = useMemo(
    () =>
      filterServantDishesTwoRow({
        dishes,
        catalogProducts,
        billingCategories,
        selectedCookingCategory: selectedCategory,
        selectedFoodCategoryId,
        searchQuery: servantSearch,
      }),
    [
      dishes,
      catalogProducts,
      billingCategories,
      selectedCategory,
      selectedFoodCategoryId,
      servantSearch,
    ],
  );

  const filteredDishes = useMemo(
    () => filteredEntries.map((e) => e.dish),
    [filteredEntries],
  );

  const selectedCartProxy: CartItem | null = useMemo(() => {
    if (!selectedDishId) return null;
    const line = draftLines.find((l) => l.dishId === selectedDishId);
    const dish = dishes.find((d) => d.id === selectedDishId);
    if (!line || !dish) return null;
    return {
      productId: dish.id,
      plu: dish.shortCode,
      sku: dish.shortCode,
      shortcutCode: dish.shortCode,
      barcode: '',
      categoryId: '',
      name: dish.name,
      shortName: dish.name,
      tamilName: '',
      unit: 'Portion',
      rate: dish.rate ?? 0,
      originalPrice: dish.rate ?? 0,
      discountPercent: 0,
      taxRate: dish.taxRate ?? 0,
      qty: line.qty,
    };
  }, [dishes, draftLines, selectedDishId]);

  const previewKeypadQty = useMemo(() => {
    if (!selectedCartProxy) return 0;
    return computeKeypadQuantity(baseQty, qtyMode, digitBuffer);
  }, [selectedCartProxy, baseQty, qtyMode, digitBuffer]);

  const setDraftDishQty = (dishId: string, nextQty: number) => {
    setDraftLines((prev) => {
      if (nextQty <= 0) {
        return prev.filter((l) => l.dishId !== dishId);
      }
      const exists = prev.some((l) => l.dishId === dishId);
      if (!exists) {
        return [...prev, { dishId, qty: nextQty, note: '', modifiers: [] }];
      }
      return prev.map((l) => (l.dishId === dishId ? { ...l, qty: nextQty } : l));
    });
  };

  const handleTouchDishSelectOrAdd = (dish: KotDishMaster) => {
    if (dish.soldOut) {
      setStatusAlert(`"${dish.name}" is Stopped / Sold Out and cannot be added.`);
      return;
    }
    playTapCue(soundEnabled);
    const existing = draftLines.find((l) => l.dishId === dish.id);
    if (existing) {
      setSelectedDishId(dish.id);
      setBaseQty(existing.qty);
    } else {
      setDraftDishQty(dish.id, 1);
      setSelectedDishId(dish.id);
      setBaseQty(1);
    }
    setQtyMode('DIRECT');
    setDigitBuffer('');
  };

  const addDishToDraft = (dish: KotDishMaster, qtyDelta: number = 1) => {
    if (qtyDelta > 0 && dish.soldOut) {
      setStatusAlert(`"${dish.name}" is Stopped / Sold Out and cannot be added.`);
      return;
    }
    setDraftLines((prev) => {
      const idx = prev.findIndex((l) => l.dishId === dish.id);
      if (idx >= 0) {
        const nextQty = prev[idx].qty + qtyDelta;
        if (nextQty <= 0) return prev.filter((_, i) => i !== idx);
        return prev.map((l, i) => (i === idx ? { ...l, qty: nextQty } : l));
      }
      if (qtyDelta <= 0) return prev;
      return [...prev, { dishId: dish.id, qty: qtyDelta, note: '', modifiers: [] }];
    });
  };

  const toggleDraftModifier = (dishId: string, mod: string) => {
    setDraftLines((prev) =>
      prev.map((l) => {
        if (l.dishId !== dishId) return l;
        const exists = l.modifiers.includes(mod);
        return {
          ...l,
          modifiers: exists ? l.modifiers.filter((m) => m !== mod) : [...l.modifiers, mod],
        };
      }),
    );
  };

  const draftTotal = useMemo(() => {
    return draftLines.reduce((sum, l) => {
      const d = dishes.find((x) => x.id === l.dishId);
      return sum + (d?.rate ?? 0) * l.qty;
    }, 0);
  }, [dishes, draftLines]);

  const runningSeatTotal = useMemo(() => {
    if (!activeSeatSession) return 0;
    return activeSeatSession.orders.reduce((sum, o) => sum + o.rate * o.qty, 0);
  }, [activeSeatSession]);

  const handleOpenSeatNow = () => {
    if (!selectedTable || !writable) return;
    const res = openTableSeat(
      bucket,
      selectedTable.tableNumber,
      selectedSeatNum,
      account.name,
      new Date().toISOString(),
      orderType,
    );
    if (!res.ok) {
      setStatusAlert(res.error || 'Could not open seat.');
      return;
    }
    setStatusAlert(null);
    onUpdateBucket(res.bucket);
    onNotify?.(`Opened ${selectedTable.tableNumber}-${selectedSeatNum}`);
  };

  const handleSendToKitchen = () => {
    if (!writable) {
      setStatusAlert(readOnlyReason || 'Restaurant KOT is currently read-only.');
      return;
    }
    if (!selectedTable || draftLines.length === 0) {
      setStatusAlert('Select items before clicking Send to Kitchen.');
      return;
    }
    const res = sendSeatOrderToKitchen(bucket, {
      tableNumber: selectedTable.tableNumber,
      seatNumber: selectedSeatNum,
      lines: draftLines,
      orderType,
      customerNotes,
      actorName: account.name,
      servantName: account.name,
      catalogProducts,
    });
    if (!res.ok || !res.ticket) {
      setStatusAlert(res.error || 'Failed to send KOT.');
      return;
    }
    setStatusAlert(null);
    onUpdateBucket(res.bucket);
    onKotCreatedForStock?.(res.ticket, res.bucket);
    setDraftLines([]);
    setCustomerNotes('');
    onNotify?.(
      `Sent ${res.ticket.kotNumber} for ${selectedTable.tableNumber}-${selectedSeatNum} (${selectedTable.plateColorName} plate) to Kitchen`,
    );
  };

  const handleConfirmCloseAction = () => {
    if (!writable || !selectedTable || !closeConfirmMode) return;
    if (closeConfirmMode.kind === 'seat') {
      const res = closeTableSeatToCashierHold(bucket, {
        tableNumber: selectedTable.tableNumber,
        seatNumber: selectedSeatNum,
        actorName: account.name,
      });
      if (!res.ok || !res.heldBill || !res.closedSeatLabel) {
        setStatusAlert(res.error || 'Unable to close seat.');
        setCloseConfirmMode(null);
        return;
      }
      setStatusAlert(null);
      onUpdateBucket(res.bucket);
      onSendSeatToCashierHold(res.heldBill, res.closedSeatLabel);
      setCloseConfirmMode(null);
      setDraftLines([]);
      onNotify?.(`Closed ${res.closedSeatLabel} & pushed bill to Cashier Hold Line`);
      return;
    }

    const splitMode =
      closeConfirmMode.kind === 'table_split' ? 'per_seat' : 'combined_table';
    const res = closeTableAllSeatsToCashierHold(bucket, {
      tableNumber: selectedTable.tableNumber,
      splitMode,
      actorName: account.name,
    });
    if (!res.ok || res.heldBills.length === 0) {
      setStatusAlert(res.error || 'Unable to close table.');
      setCloseConfirmMode(null);
      return;
    }
    setStatusAlert(null);
    onUpdateBucket(res.bucket);
    for (const hb of res.heldBills) {
      onSendSeatToCashierHold(hb, hb.label);
    }
    setCloseConfirmMode(null);
    setDraftLines([]);
    onNotify?.(
      `Closed ${selectedTable.tableLabel} (${res.heldBills.length} Hold Bill(s) sent to Cashier)`,
    );
  };

  const handleTransferSeat = () => {
    if (!writable || !selectedTable) return;
    const res = transferSeatOrders(bucket, {
      fromTable: selectedTable.tableNumber,
      fromSeat: selectedSeatNum,
      toTable: transferTargetTable,
      toSeat: transferTargetSeat,
      actorName: account.name,
    });
    if (!res.ok) {
      setStatusAlert(res.error || 'Seat transfer failed.');
      return;
    }
    setStatusAlert(null);
    onUpdateBucket(res.bucket);
    setSelectedTableNum(transferTargetTable);
    setSelectedSeatNum(transferTargetSeat);
    setTransferModalOpen(false);
    onNotify?.(`Transferred to ${transferTargetTable}-${transferTargetSeat}`);
  };

  const handleNumericDigit = (digit: string) => {
    if (machineStage === 'CODE') {
      setMachineCodeInput((prev) => `${prev}${digit}`.slice(0, 6));
    } else {
      setMachineQtyInput((prev) => `${prev}${digit}`.slice(0, 3));
    }
  };

  const handleNumericEnter = () => {
    if (machineStage === 'CODE') {
      const code = machineCodeInput.trim().toLowerCase();
      if (!code) return;
      const numericIdx = parseInt(code, 10);
      const found =
        dishes.find((d) => d.shortCode.toLowerCase() === code) ??
        (Number.isFinite(numericIdx) && numericIdx >= 1 && numericIdx <= dishes.length
          ? dishes[numericIdx - 1]
          : undefined);
      if (!found) {
        setStatusAlert(`Menu code "${machineCodeInput}" not found.`);
        return;
      }
      if (found.soldOut) {
        setStatusAlert(`"${found.name}" is Stopped / Sold Out and cannot be added.`);
        return;
      }
      setStatusAlert(null);
      setMachineSelectedDish(found);
      setMachineStage('QTY');
      setMachineQtyInput('');
    } else if (machineSelectedDish) {
      const qty = Math.max(1, parseInt(machineQtyInput || '1', 10) || 1);
      addDishToDraft(machineSelectedDish, qty);
      setMachineStage('CODE');
      setMachineCodeInput('');
      setMachineQtyInput('');
      setMachineSelectedDish(null);
    }
  };

  const timerTone =
    seatWaitTimer?.band === 'red'
      ? 'bg-rose-100 border-rose-300 text-rose-800'
      : seatWaitTimer?.band === 'amber'
        ? 'bg-amber-100 border-amber-300 text-amber-900'
        : 'bg-emerald-100 border-emerald-300 text-emerald-800';

  return (
    <div
      data-testid="table-servant-view"
      className="h-[100dvh] h-dvh overflow-hidden flex flex-col bg-[#F6F7F9] text-slate-900"
    >
      {/* Header */}
      <header className="shrink-0 bg-white border-b border-slate-200 px-3 sm:px-5 min-h-12 py-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-orange-600 text-white flex items-center justify-center shrink-0">
            <UtensilsCrossed className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-extrabold text-slate-900 truncate">
                Table Servant · {account.name}
              </span>
              <span
                data-testid="servant-mode-badge"
                className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-800 text-[10.5px] font-bold uppercase"
              >
                {account.servantBillingStyle === 'numeric' ? 'Numeric Mode' : 'Touch Mode'}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {businessName} · {isWithGst ? 'With-GST' : 'Without-GST'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Order Type Selector: Dine-in | Parcel | Delivery */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            {(
              [
                { id: 'dine_in', label: 'Dine-in' },
                { id: 'parcel', label: 'Parcel' },
                { id: 'delivery', label: 'Delivery' },
              ] as { id: KotOrderType; label: string }[]
            ).map((ot) => (
              <button
                key={ot.id}
                type="button"
                data-testid={`servant-ordertype-${ot.id}`}
                onClick={() => setOrderType(ot.id)}
                className={`h-7 px-2 rounded-md text-[11px] font-bold cursor-pointer ${
                  orderType === ot.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {ot.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="servant-signout-btn"
            onClick={onSignOut}
            aria-label="Sign out"
            title="Sign out"
            className="shrink-0 h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      {statusAlert && (
        <div
          role="alert"
          data-testid="servant-status-alert"
          className="shrink-0 mx-3 mt-2 px-3 py-1.5 rounded-lg border border-rose-300 bg-rose-50 text-rose-900 text-xs font-semibold flex items-center justify-between"
        >
          <span>{statusAlert}</span>
          <button
            type="button"
            onClick={() => setStatusAlert(null)}
            className="text-xs font-bold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Layout */}
      <div className="flex-1 min-h-0 max-w-[1600px] w-full mx-auto p-2 sm:p-3 grid grid-cols-1 lg:grid-cols-12 gap-2.5 overflow-hidden">
        {/* Left: Table + Seat Selector at top + Menu (Touch or Numeric) */}
        <div className="lg:col-span-8 min-h-0 flex flex-col gap-2 overflow-hidden">
          <div className="shrink-0 bg-white border border-slate-200 rounded-xl p-2.5 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {bucket.tablePlates.map((t) => {
                const active = t.tableNumber === selectedTable?.tableNumber;
                const openSeats = (bucket.seatSessions ?? []).filter(
                  (s) => s.tableNumber === t.tableNumber && s.status === 'open',
                );
                const oldestOpen = openSeats.reduce<string | undefined>((earliest, s) => {
                  if (!s.openedAt) return earliest;
                  return !earliest || s.openedAt < earliest ? s.openedAt : earliest;
                }, undefined);
                const tblTimer = oldestOpen ? getKotWaitTimerState(oldestOpen, nowMs) : null;
                return (
                  <button
                    key={t.tableNumber}
                    type="button"
                    data-testid={`servant-table-btn-${t.tableNumber}`}
                    onClick={() => {
                      setSelectedTableNum(t.tableNumber);
                      setSelectedSeatNum(1);
                    }}
                    className={`h-8 px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                      active
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white/50 shrink-0"
                      style={{ backgroundColor: t.plateColorHex }}
                    />
                    <span>{t.tableLabel}</span>
                    {t.tokenNumber && (
                      <span className="font-mono text-[10px] opacity-75">#{t.tokenNumber}</span>
                    )}
                    {openSeats.length > 0 && tblTimer && (
                      <span
                        data-testid={`table-timer-dot-${t.tableNumber}`}
                        className={`px-1 rounded text-[9.5px] font-mono font-extrabold ${
                          tblTimer.band === 'red'
                            ? 'bg-rose-600 text-white'
                            : tblTimer.band === 'amber'
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-emerald-600 text-white'
                        }`}
                      >
                        {openSeats.length}·{tblTimer.elapsedMinutes}m
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {selectedTable && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-600 mr-1">
                    {selectedTable.plateColorName} · {selectedTable.tokenNumber || selectedTable.tableNumber}:
                  </span>
                  {seatSlots.map((slot) => {
                    const sess = (bucket.seatSessions ?? []).find(
                      (s) => s.seatKey === slot.seatKey,
                    );
                    const isOpen = sess?.status === 'open';
                    const selected = slot.seatNumber === selectedSeatNum;
                    return (
                      <button
                        key={slot.seatKey}
                        type="button"
                        data-testid={`servant-seat-btn-${slot.seatLabel}`}
                        onClick={() => setSelectedSeatNum(slot.seatNumber)}
                        className={`h-7 px-2 rounded-md border text-[11px] font-bold cursor-pointer transition-colors ${
                          selected
                            ? 'bg-blue-700 border-blue-700 text-white'
                            : isOpen
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {slot.seatLabel}
                        {sess?.billRequested ? ' 🔔' : isOpen ? ' ●' : ''}
                      </button>
                    );
                  })}
                </div>

                {activeSeatSession?.status !== 'open' ? (
                  <button
                    type="button"
                    disabled={!writable}
                    data-testid="servant-open-seat-btn"
                    onClick={handleOpenSeatNow}
                    className="h-7 px-2.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Open {selectedTable.tableNumber}-{selectedSeatNum}
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!writable}
                      onClick={() => setTransferModalOpen(true)}
                      className="h-7 px-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowRightLeft className="w-3 h-3" />
                      <span>Transfer</span>
                    </button>
                    <button
                      type="button"
                      disabled={!writable}
                      onClick={() =>
                        onUpdateBucket(
                          toggleSeatBillRequest(bucket, {
                            tableNumber: selectedTable.tableNumber,
                            seatNumber: selectedSeatNum,
                            requested: !activeSeatSession.billRequested,
                            actorName: account.name,
                          }),
                        )
                      }
                      className={`h-7 px-2 rounded-md border text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                        activeSeatSession.billRequested
                          ? 'bg-amber-100 border-amber-400 text-amber-950'
                          : 'bg-white border-slate-300 text-slate-700'
                      }`}
                    >
                      <Bell className="w-3 h-3" />
                      <span>{activeSeatSession.billRequested ? 'Bill Requested' : 'Request Bill'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {account.servantBillingStyle === 'touch' ? (
            <div
              data-testid="servant-touch-workspace"
              className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-hidden"
            >
              {/* Search + 2-Row Category Filters (Row 1: Cooking Category · Row 2: Food Type Category) */}
              <div className="shrink-0 bg-white border border-slate-200 rounded-xl p-2 space-y-1.5">
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="servant-product-search"
                    data-testid="servant-product-search"
                    type="text"
                    value={servantSearch}
                    onChange={(e) => setServantSearch(e.target.value)}
                    placeholder="Search dish name, code, or Tamil name..."
                    className="w-full h-8 pl-8 pr-7 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
                  />
                  {servantSearch && (
                    <button
                      type="button"
                      onClick={() => setServantSearch('')}
                      aria-label="Clear dish search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {/* Row 1: Cooking Category (editable KOT categories) */}
                <div
                  data-testid="servant-cooking-category-row"
                  aria-label="Cooking categories"
                  className="flex items-center gap-1.5 overflow-x-auto ks-scroll-x pb-0.5"
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 whitespace-nowrap shrink-0 mr-0.5">
                    Cooking:
                  </span>
                  {availableCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      data-testid={`servant-cooking-cat-${cat}`}
                      onClick={() => {
                        playTapCue(soundEnabled);
                        setSelectedCategory(cat);
                      }}
                      className={`h-7 px-2.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                        selectedCategory === cat
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                {/* Row 2: Food Type Category (synced with store billing categories) */}
                <div
                  data-testid="servant-food-category-row"
                  aria-label="Food type categories"
                  className="flex items-center gap-1.5 overflow-x-auto ks-scroll-x pb-0.5"
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 whitespace-nowrap shrink-0 mr-0.5">
                    Food Type:
                  </span>
                  {foodTypeCategories.map((cat) => {
                    const active = selectedFoodCategoryId === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        data-testid={`servant-food-cat-${cat.id}`}
                        onClick={() => {
                          playTapCue(soundEnabled);
                          setSelectedFoodCategoryId(cat.id);
                        }}
                        aria-pressed={active}
                        className={`h-7 px-2.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1 cursor-pointer ${
                          active
                            ? 'bg-blue-700 border-blue-700 text-white'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span
                          className={`font-mono text-[10px] ${
                            active ? 'text-blue-100' : 'text-slate-400'
                          }`}
                        >
                          {cat.code}
                        </span>
                        <span>{cat.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Unified Touch Billing Grid + Quantity Keypad */}
              <div className="flex-1 min-h-0 flex items-stretch gap-1.5 sm:gap-2 overflow-hidden">
                <div className="flex-1 min-w-0 h-full min-h-0 bg-white border border-slate-200 rounded-xl p-1.5 sm:p-2.5 flex flex-col overflow-hidden">
                  <div className="shrink-0 flex items-center justify-between gap-2 mb-1.5 text-xs text-slate-600">
                    <span className="font-semibold text-slate-900 truncate">
                      {selectedCategory} ·{' '}
                      {foodTypeCategories.find((c) => c.id === selectedFoodCategoryId)?.name ??
                        'All'}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500">
                      {filteredEntries.length} items
                    </span>
                  </div>

                  <div className="flex-1 min-h-0 overflow-y-auto ks-scroll-y grid grid-cols-3 sm:grid-cols-4 xl:grid-cols-5 gap-1.5 sm:gap-2 content-start pr-0.5">
                    {filteredEntries.map(({ dish, linkedProduct, foodCategory }) => {
                      const inDraft = draftLines.find((l) => l.dishId === dish.id);
                      const qtyInDraft = inDraft?.qty ?? 0;
                      const isSelected = selectedDishId === dish.id && qtyInDraft > 0;
                      const showImage =
                        Boolean(linkedProduct?.image) && !brokenImages[dish.id];

                      return (
                        <button
                          key={dish.id}
                          type="button"
                          disabled={Boolean(dish.soldOut)}
                          data-testid={`servant-dish-tile-${dish.shortCode}`}
                          onClick={() => handleTouchDishSelectOrAdd(dish)}
                          className={`group relative w-full flex flex-col justify-between rounded-lg border text-left overflow-hidden select-none transition-colors ${
                            dish.soldOut
                              ? 'border-rose-200 bg-rose-50/60 opacity-65 cursor-not-allowed'
                              : isSelected
                                ? 'border-blue-700 bg-blue-50/40 ring-2 ring-blue-600/30 cursor-pointer'
                                : qtyInDraft > 0
                                  ? 'border-blue-400 bg-blue-50/20 cursor-pointer'
                                  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50 cursor-pointer'
                          }`}
                        >
                          {dish.soldOut ? (
                            <span
                              data-testid={`servant-dish-soldout-${dish.shortCode}`}
                              className="absolute top-1 right-1 z-10 px-1 py-0.5 rounded bg-rose-600 text-white text-[9px] font-extrabold uppercase leading-none"
                            >
                              Sold Out
                            </span>
                          ) : (
                            qtyInDraft > 0 && (
                              <span className="absolute top-1 right-1 z-10 px-1.5 py-0.5 rounded bg-blue-700 text-white font-mono text-[9.5px] font-bold leading-none">
                                Qty: {qtyInDraft}
                              </span>
                            )
                          )}

                          {showImage ? (
                            <div className="w-full h-11 sm:h-14 bg-slate-100 overflow-hidden border-b border-slate-100">
                              <img
                                src={linkedProduct?.image}
                                alt={dish.name}
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                draggable={false}
                                onError={() =>
                                  setBrokenImages((prev) => ({
                                    ...prev,
                                    [dish.id]: true,
                                  }))
                                }
                                className="w-full h-full object-cover"
                              />
                            </div>
                          ) : (
                            <div
                              className={`w-full h-11 sm:h-14 px-1.5 py-1 flex flex-col items-center justify-center gap-0.5 border-b border-slate-100 ${
                                foodCategory?.accentBg ?? 'bg-slate-100'
                              }`}
                            >
                              <span className="font-mono text-sm sm:text-base font-extrabold text-slate-900 leading-none tracking-tight">
                                {dish.shortCode}
                              </span>
                              <span
                                className={`font-mono text-[8.5px] font-semibold leading-none opacity-80 truncate max-w-full ${
                                  foodCategory?.accentText ?? 'text-slate-600'
                                }`}
                              >
                                {dish.category}
                              </span>
                            </div>
                          )}

                          <div className="p-1 sm:p-1.5 flex flex-col justify-between gap-0.5 flex-1 w-full">
                            <span className="text-[10px] sm:text-[11px] font-semibold text-slate-900 leading-[1.2] line-clamp-2 break-words">
                              {dish.name}
                            </span>
                            <div className="font-mono tabular-nums text-[10px] sm:text-xs font-bold text-blue-700 leading-tight mt-auto pt-0.5">
                              {formatCompactPrice(dish.rate ?? 0)}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <TouchQuantityKeypad
                  selectedItem={selectedCartProxy}
                  qtyMode={qtyMode}
                  baseQty={baseQty}
                  buffer={digitBuffer}
                  previewQty={previewKeypadQty}
                  soundEnabled={soundEnabled}
                  onDigit={(digit) => {
                    if (!selectedCartProxy) return;
                    const currBase = digitBuffer === '' ? selectedCartProxy.qty : baseQty;
                    if (digitBuffer === '') setBaseQty(currBase);
                    const nextBuf = (digitBuffer === '0' ? digit : digitBuffer + digit).slice(0, 4);
                    setDigitBuffer(nextBuf);
                    const computed = computeKeypadQuantity(currBase, qtyMode, nextBuf);
                    if (computed > 0) setDraftDishQty(selectedCartProxy.productId, computed);
                  }}
                  onSetMode={(nextMode) => {
                    if (!selectedCartProxy) return;
                    setBaseQty(selectedCartProxy.qty);
                    setQtyMode(nextMode);
                    setDigitBuffer('');
                  }}
                  onBackspace={() => {
                    if (!selectedCartProxy) return;
                    const nextBuf = digitBuffer.slice(0, -1);
                    setDigitBuffer(nextBuf);
                    if (nextBuf === '') {
                      if (baseQty > 0) setDraftDishQty(selectedCartProxy.productId, baseQty);
                    } else {
                      const computed = computeKeypadQuantity(baseQty, qtyMode, nextBuf);
                      if (computed > 0) setDraftDishQty(selectedCartProxy.productId, computed);
                    }
                  }}
                  onClear={() => {
                    if (!selectedCartProxy) return;
                    if (digitBuffer !== '' && baseQty > 0) {
                      setDraftDishQty(selectedCartProxy.productId, baseQty);
                    }
                    setDigitBuffer('');
                    setQtyMode('DIRECT');
                    setBaseQty(selectedCartProxy.qty);
                  }}
                  onConfirm={() => {
                    if (!selectedCartProxy) return;
                    const finalQty = computeKeypadQuantity(baseQty, qtyMode, digitBuffer);
                    setDraftDishQty(selectedCartProxy.productId, finalQty);
                    setBaseQty(finalQty);
                    setDigitBuffer('');
                    setQtyMode('DIRECT');
                  }}
                  onDeleteSelected={() => {
                    if (!selectedCartProxy) return;
                    setDraftDishQty(selectedCartProxy.productId, 0);
                    setDigitBuffer('');
                    setQtyMode('DIRECT');
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 gap-2.5 overflow-hidden">
              <div className="xl:col-span-6 min-h-0 flex flex-col gap-2 overflow-y-auto ks-scroll-y">
                <div className="bg-slate-900 text-white rounded-xl p-3 border border-slate-800 space-y-1.5 shrink-0">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-blue-600 font-mono font-bold">
                      {machineStage === 'CODE' ? 'ENTER MENU # / CODE' : 'ENTER QUANTITY'}
                    </span>
                    <span className="font-mono text-slate-400">Numeric Mode</span>
                  </div>
                  <div className="rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 flex items-center justify-between">
                    <span className="text-xs text-slate-300 truncate">
                      {machineStage === 'QTY' && machineSelectedDish
                        ? `${machineSelectedDish.name} (${formatCurrency(machineSelectedDish.rate ?? 0)})`
                        : 'Type dish index # then ENTER'}
                    </span>
                    <span
                      data-testid="servant-numeric-display"
                      className="font-mono text-xl font-extrabold text-white"
                    >
                      {machineStage === 'CODE'
                        ? machineCodeInput || '---'
                        : machineQtyInput || '1'}
                    </span>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-2.5 space-y-2 shrink-0">
                  <div className="grid grid-cols-3 gap-1.5">
                    {['7', '8', '9', '4', '5', '6', '1', '2', '3'].map((d) => (
                      <button
                        key={d}
                        type="button"
                        data-testid={`servant-num-key-${d}`}
                        onClick={() => handleNumericDigit(d)}
                        className="h-10 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 font-mono text-base font-bold cursor-pointer"
                      >
                        {d}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        machineStage === 'CODE'
                          ? setMachineCodeInput((p) => p.slice(0, -1))
                          : setMachineQtyInput((p) => p.slice(0, -1))
                      }
                      aria-label="Backspace"
                      className="h-10 rounded-lg border border-slate-200 bg-slate-100 flex items-center justify-center cursor-pointer"
                    >
                      <Delete className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNumericDigit('0')}
                      className="h-10 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 font-mono text-base font-bold cursor-pointer"
                    >
                      0
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMachineStage('CODE');
                        setMachineCodeInput('');
                        setMachineQtyInput('');
                        setMachineSelectedDish(null);
                      }}
                      aria-label="Clear"
                      className="h-10 rounded-lg border border-slate-200 bg-slate-100 flex items-center justify-center cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  </div>
                  <button
                    type="button"
                    data-testid="servant-num-enter"
                    onClick={handleNumericEnter}
                    className="w-full h-11 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CornerDownLeft className="w-4 h-4" />
                    <span>
                      {machineStage === 'CODE' ? 'ENTER · SELECT DISH' : 'ENTER · ADD TO ORDER'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="xl:col-span-6 min-h-0 bg-white border border-slate-200 rounded-xl p-2.5 flex flex-col overflow-hidden">
                <div className="text-xs font-bold text-slate-800 mb-2 shrink-0">
                  Menu Shortcut List (with Rates)
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto ks-scroll-y space-y-1.5 pr-0.5">
                  {dishes.map((dish, idx) => (
                    <button
                      key={dish.id}
                      type="button"
                      disabled={Boolean(dish.soldOut)}
                      onClick={() => {
                        if (dish.soldOut) {
                          setStatusAlert(`"${dish.name}" is Stopped / Sold Out.`);
                          return;
                        }
                        setMachineSelectedDish(dish);
                        setMachineStage('QTY');
                        setMachineQtyInput('');
                      }}
                      className={`w-full px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 text-left ${
                        dish.soldOut
                          ? 'border-rose-200 bg-rose-50/60 opacity-65 cursor-not-allowed'
                          : 'border-slate-200 bg-slate-50/70 hover:bg-blue-50 cursor-pointer'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-xs font-extrabold text-blue-700 mr-1.5">
                          #{idx + 1} ({dish.shortCode})
                        </span>
                        <span className="text-xs font-semibold text-slate-900">{dish.name}</span>
                        {dish.soldOut && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9.5px] font-extrabold uppercase">
                            Sold Out
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-xs font-bold text-slate-900 shrink-0">
                        {formatCurrency(dish.rate ?? 0)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Running Bill + Streamlined Draft List (NO redundant qty column) */}
        <aside className="lg:col-span-4 min-h-0 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
          <div className="shrink-0 px-3.5 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 truncate flex items-center gap-1.5">
                <span>
                  {selectedTable?.tableNumber}-{selectedSeatNum} · {selectedTable?.plateColorName}
                </span>
                {seatWaitTimer && (
                  <span
                    data-testid="servant-seat-wait-timer"
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold ${timerTone}`}
                  >
                    <Clock className="w-2.5 h-2.5" />
                    {seatWaitTimer.label}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-500">
                {activeSeatSession?.status === 'open'
                  ? `Running Bill: ${formatCurrency(runningSeatTotal)}`
                  : 'Seat Idle'}
              </div>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto ks-scroll-y p-3 space-y-3">
            {activeSeatSession && activeSeatSession.orders.length > 0 && (
              <div
                data-testid="servant-running-seat-orders"
                className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-2.5 space-y-1.5"
              >
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">
                  Sent to Kitchen (Running Bill · {activeSeatSession.seatLabel})
                </div>
                {activeSeatSession.orders.map((ord, idx) => (
                  <div
                    key={`${ord.dishId}-${idx}`}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-slate-800 truncate">
                      <strong>{ord.qty}×</strong> {ord.name}
                      {ord.modifiers && ord.modifiers.length > 0 && (
                        <span className="text-[10px] text-amber-800 ml-1">
                          [{ord.modifiers.join(', ')}]
                        </span>
                      )}
                    </span>
                    <span className="font-mono font-bold text-slate-900 shrink-0">
                      {formatCurrency(ord.rate * ord.qty)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Next Batch Draft ({draftLines.length})
              </div>
              {draftLines.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center border border-dashed border-slate-200 rounded-lg">
                  Tap dishes or enter shortcut numbers to prepare a kitchen batch.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {draftLines.map((line) => {
                    const dish = dishes.find((d) => d.id === line.dishId);
                    if (!dish) return null;
                    return (
                      <div key={line.dishId} className="p-2.5 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">{dish.name}</div>
                            <div className="font-mono text-[11px] text-blue-700 font-bold">
                              {formatCurrency((dish.rate ?? 0) * line.qty)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => addDishToDraft(dish, -1)}
                              className="w-6 h-6 rounded border border-slate-200 flex items-center justify-center cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="font-mono font-bold w-6 text-center">{line.qty}</span>
                            <button
                              type="button"
                              onClick={() => addDishToDraft(dish, 1)}
                              className="w-6 h-6 rounded border border-slate-200 flex items-center justify-center cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDraftLines((prev) =>
                                  prev.filter((l) => l.dishId !== line.dishId),
                                )
                              }
                              aria-label={`Remove ${dish.name}`}
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Per-item Modifiers & Special Note */}
                        <div className="flex flex-wrap items-center gap-1">
                          {QUICK_MODIFIERS.map((mod) => {
                            const active = line.modifiers.includes(mod);
                            return (
                              <button
                                key={mod}
                                type="button"
                                onClick={() => toggleDraftModifier(dish.id, mod)}
                                className={`px-1.5 py-0.5 rounded text-[10px] border cursor-pointer ${
                                  active
                                    ? 'bg-amber-600 border-amber-600 text-white font-bold'
                                    : 'bg-slate-50 border-slate-200 text-slate-600'
                                }`}
                              >
                                {mod}
                              </button>
                            );
                          })}
                          <input
                            type="text"
                            value={line.note}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((l) =>
                                  l.dishId === dish.id ? { ...l, note: e.target.value } : l,
                                ),
                              )
                            }
                            placeholder="Item note..."
                            className="h-6 flex-1 min-w-[90px] px-1.5 rounded border border-slate-200 text-[11px]"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Kitchen / Table Notes
              </label>
              <input
                type="text"
                value={customerNotes}
                onChange={(e) => setCustomerNotes(e.target.value)}
                placeholder="Order note..."
                className="w-full h-8 px-2.5 rounded-lg border border-slate-300 text-xs"
              />
            </div>
          </div>

          <div className="shrink-0 p-3 border-t border-slate-200 bg-slate-50 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-slate-700">
              <span>Batch Est. Total</span>
              <span className="font-mono">{formatCurrency(draftTotal)}</span>
            </div>

            <button
              type="button"
              disabled={!writable || draftLines.length === 0}
              data-testid="servant-send-kot-btn"
              onClick={handleSendToKitchen}
              className="w-full h-10 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-45 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send to Kitchen</span>
            </button>

            <div className="grid grid-cols-1 gap-1.5">
              <button
                type="button"
                disabled={!writable || !activeSeatSession || activeSeatSession.orders.length === 0}
                data-testid="servant-close-seat-btn"
                onClick={() => setCloseConfirmMode({ kind: 'seat' })}
                className="w-full h-9 rounded-xl border border-emerald-700 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Close Seat &amp; Send to Cashier Hold Line</span>
              </button>

              {openSeatsOnSelectedTable.length > 1 && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={!writable}
                    onClick={() => setCloseConfirmMode({ kind: 'table_split' })}
                    className="h-8 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold cursor-pointer"
                  >
                    Split Table ({openSeatsOnSelectedTable.length})
                  </button>
                  <button
                    type="button"
                    disabled={!writable}
                    onClick={() => setCloseConfirmMode({ kind: 'table_combined' })}
                    className="h-8 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold cursor-pointer"
                  >
                    Close All Combined
                  </button>
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Warning Confirmation Modal before Closing Seat / Table */}
      {closeConfirmMode && selectedTable && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="servant-close-confirm-dialog"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-amber-300 max-w-md w-full p-4 space-y-3 shadow-xl">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  {closeConfirmMode.kind === 'seat'
                    ? `Close Seat ${selectedTable.tableNumber}-${selectedSeatNum}?`
                    : `Close ${selectedTable.tableLabel} Orders?`}
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  This will clear the active order state on this{' '}
                  {closeConfirmMode.kind === 'seat' ? 'seat' : 'table'}, reset it for the next
                  customer, and push the complete bill to the Cashier Hold Line.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                data-testid="servant-close-cancel-btn"
                onClick={() => setCloseConfirmMode(null)}
                className="h-8 px-3 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer"
              >
                Keep Open
              </button>
              <button
                type="button"
                data-testid="servant-close-confirm-btn"
                onClick={handleConfirmCloseAction}
                className="h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
              >
                Confirm Close &amp; Send to Cashier
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transfer Seat Modal */}
      {transferModalOpen && selectedTable && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-4 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">
                Transfer Seat {selectedTable.tableNumber}-{selectedSeatNum}
              </h3>
              <button
                type="button"
                onClick={() => setTransferModalOpen(false)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={transferTargetTable}
                onChange={(e) => setTransferTargetTable(e.target.value)}
                className="h-9 px-2 rounded-lg border border-slate-300 text-xs bg-white"
              >
                {bucket.tablePlates.map((t) => (
                  <option key={t.tableNumber} value={t.tableNumber}>
                    {t.tableLabel} ({t.plateColorName})
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={20}
                value={transferTargetSeat}
                onChange={(e) =>
                  setTransferTargetSeat(Math.max(1, parseInt(e.target.value, 10) || 1))
                }
                className="h-9 px-2 rounded-lg border border-slate-300 text-xs font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTransferModalOpen(false)}
                className="h-8 px-3 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleTransferSeat}
                className="h-8 px-3 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer"
              >
                Move Orders
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
