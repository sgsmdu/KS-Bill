import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CornerDownLeft,
  Delete,
  LogOut,
  Minus,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import { Product } from '../../types/billing';
import {
  KotBusinessBucket,
  KotDishCategory,
  KotDishMaster,
  KotLocalStaffAccount,
} from '../../types/kot';
import { formatCurrency } from '../../utils/billing';
import {
  closeTableSeatToCashierHold,
  getEffectiveDishesWithRates,
  getSeatKey,
  getTableSeatSlots,
  openTableSeat,
  sendSeatOrderToKitchen,
} from '../../utils/kotScheduler';
import { HeldBill } from '../../types/billing';

interface TableServantViewProps {
  businessName: string;
  isWithGst: boolean;
  bucket: KotBusinessBucket;
  account: KotLocalStaffAccount;
  catalogProducts?: Product[];
  writable: boolean;
  readOnlyReason?: string;
  onUpdateBucket: (next: KotBusinessBucket) => void;
  onSendSeatToCashierHold: (heldBill: HeldBill, closedSeatLabel: string) => void;
  onSignOut: () => void;
  onNotify?: (msg: string) => void;
}

const ALL_CATEGORIES: ('All' | KotDishCategory)[] = [
  'All',
  'Starters',
  'Main',
  'Side',
  'Gravy',
  'Pre-Cooked',
];

export const TableServantView: React.FC<TableServantViewProps> = ({
  businessName,
  isWithGst,
  bucket,
  account,
  catalogProducts = [],
  writable,
  readOnlyReason,
  onUpdateBucket,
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
  const [selectedCategory, setSelectedCategory] = useState<'All' | KotDishCategory>('All');
  const [customerNotes, setCustomerNotes] = useState<string>('');
  const [draftLines, setDraftLines] = useState<{ dishId: string; qty: number; note: string }[]>([]);
  const [statusAlert, setStatusAlert] = useState<string | null>(null);

  // Numeric/Machine mode local state (PLU/shortCode -> Qty)
  const [machineStage, setMachineStage] = useState<'CODE' | 'QTY'>('CODE');
  const [machineCodeInput, setMachineCodeInput] = useState<string>('');
  const [machineQtyInput, setMachineQtyInput] = useState<string>('');
  const [machineSelectedDish, setMachineSelectedDish] = useState<KotDishMaster | null>(null);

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

  const filteredDishes = useMemo(
    () =>
      selectedCategory === 'All'
        ? dishes
        : dishes.filter((d) => d.category === selectedCategory),
    [dishes, selectedCategory],
  );

  const addDishToDraft = (dish: KotDishMaster, qtyDelta: number = 1) => {
    setDraftLines((prev) => {
      const idx = prev.findIndex((l) => l.dishId === dish.id);
      if (idx >= 0) {
        const nextQty = prev[idx].qty + qtyDelta;
        if (nextQty <= 0) return prev.filter((_, i) => i !== idx);
        return prev.map((l, i) => (i === idx ? { ...l, qty: nextQty } : l));
      }
      if (qtyDelta <= 0) return prev;
      return [...prev, { dishId: dish.id, qty: qtyDelta, note: '' }];
    });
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
    const res = openTableSeat(bucket, selectedTable.tableNumber, selectedSeatNum, account.name);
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
      customerNotes,
      actorName: account.name,
      servantName: account.name,
      catalogProducts,
    });
    if (!res.ok) {
      setStatusAlert(res.error || 'Failed to send KOT.');
      return;
    }
    setStatusAlert(null);
    onUpdateBucket(res.bucket);
    setDraftLines([]);
    setCustomerNotes('');
    onNotify?.(
      `Sent ${res.ticket?.kotNumber} for ${selectedTable.tableNumber}-${selectedSeatNum} (${selectedTable.plateColorName} plate) to Kitchen`,
    );
  };

  const handleCloseSeatAndSendToCashier = () => {
    if (!writable) {
      setStatusAlert(readOnlyReason || 'Restaurant KOT is currently read-only.');
      return;
    }
    if (!selectedTable) return;
    const res = closeTableSeatToCashierHold(bucket, {
      tableNumber: selectedTable.tableNumber,
      seatNumber: selectedSeatNum,
      actorName: account.name,
    });
    if (!res.ok || !res.heldBill || !res.closedSeatLabel) {
      setStatusAlert(res.error || 'Unable to close seat.');
      return;
    }
    setStatusAlert(null);
    onUpdateBucket(res.bucket);
    onSendSeatToCashierHold(res.heldBill, res.closedSeatLabel);
    onNotify?.(`Closed ${res.closedSeatLabel} — sent complete order to Cashier Hold Line`);
  };

  // Numeric/Machine mode keypad handlers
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

  return (
    <div
      data-testid="table-servant-view"
      className="h-[100dvh] h-dvh overflow-hidden flex flex-col bg-[#F6F7F9] text-slate-900"
    >
      {/* Clean Dedicated Servant Header (No Billing / Payment / Admin Links) */}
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

      {/* Main Split Body */}
      <div className="flex-1 min-h-0 max-w-[1600px] w-full mx-auto p-2 sm:p-3 grid grid-cols-1 lg:grid-cols-12 gap-2.5 overflow-hidden">
        {/* Left: Table/Seat Bar + Menu Items (Touch OR Numeric) */}
        <div className="lg:col-span-8 min-h-0 flex flex-col gap-2 overflow-hidden">
          {/* Table + Per-Seat Slots Strip */}
          <div className="shrink-0 bg-white border border-slate-200 rounded-xl p-2.5 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mr-1">
                Tables:
              </span>
              {bucket.tablePlates.map((t) => {
                const active = t.tableNumber === selectedTable?.tableNumber;
                const openSeatsCount = (bucket.seatSessions ?? []).filter(
                  (s) => s.tableNumber === t.tableNumber && s.status === 'open',
                ).length;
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
                    {openSeatsCount > 0 && (
                      <span className="px-1 py-0.2 rounded bg-emerald-600 text-white text-[10px]">
                        {openSeatsCount} open
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Per-Seat Slots (1..N) */}
            {selectedTable && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-600 mr-1">
                    Seats ({selectedTable.plateColorName} Plate):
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
                        {slot.seatLabel} {isOpen ? '● Open' : ''}
                      </button>
                    );
                  })}
                </div>

                {activeSeatSession?.status !== 'open' && (
                  <button
                    type="button"
                    disabled={!writable}
                    data-testid="servant-open-seat-btn"
                    onClick={handleOpenSeatNow}
                    className="h-7 px-2.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Open {selectedTable.tableNumber}-{selectedSeatNum}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* TOUCH MODE MENU */}
          {account.servantBillingStyle === 'touch' ? (
            <div className="flex-1 min-h-0 bg-white border border-slate-200 rounded-xl p-2.5 flex flex-col gap-2 overflow-hidden">
              <div className="shrink-0 flex flex-wrap items-center gap-1.5">
                {ALL_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`h-7 px-2.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                      selectedCategory === cat
                        ? 'bg-blue-700 border-blue-700 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto ks-scroll-y grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2 content-start pr-0.5">
                {filteredDishes.map((dish, idx) => {
                  const inDraft = draftLines.find((l) => l.dishId === dish.id);
                  return (
                    <button
                      key={dish.id}
                      type="button"
                      data-testid={`servant-dish-tile-${dish.shortCode}`}
                      onClick={() => addDishToDraft(dish, 1)}
                      className={`relative rounded-xl border p-2.5 text-left flex flex-col justify-between gap-1.5 cursor-pointer transition-colors ${
                        inDraft
                          ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600/30'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      {inDraft && (
                        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-blue-700 text-white font-mono text-[10px] font-bold">
                          ×{inDraft.qty}
                        </span>
                      )}
                      <div>
                        <div className="font-mono text-[10px] font-bold text-slate-400">
                          {idx + 1}. {dish.shortCode} · {dish.category}
                        </div>
                        <div className="text-xs font-bold text-slate-900 mt-0.5 leading-snug">
                          {dish.name}
                        </div>
                      </div>
                      <div className="font-mono tabular-nums text-xs font-extrabold text-blue-700">
                        {formatCurrency(dish.rate ?? 0)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            /* NUMERIC / MACHINE MODE MENU + KEYPAD */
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
                        : 'Type dish index # (e.g. 1..7) then ENTER'}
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
                      onClick={() => {
                        setMachineSelectedDish(dish);
                        setMachineStage('QTY');
                        setMachineQtyInput('');
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-blue-50 flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-xs font-extrabold text-blue-700 mr-1.5">
                          #{idx + 1} ({dish.shortCode})
                        </span>
                        <span className="text-xs font-semibold text-slate-900">{dish.name}</span>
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

        {/* Right: Current Seat Order & "Send to Kitchen" + Close Seat to Cashier */}
        <aside className="lg:col-span-4 min-h-0 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
          <div className="shrink-0 px-3.5 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 truncate">
                Seat {selectedTable?.tableNumber}-{selectedSeatNum} ·{' '}
                {selectedTable?.plateColorName} Plate
              </div>
              <div className="text-[11px] text-slate-500">
                Status:{' '}
                <strong
                  className={
                    activeSeatSession?.status === 'open' ? 'text-emerald-700' : 'text-slate-600'
                  }
                >
                  {activeSeatSession?.status === 'open'
                    ? `Open (${activeSeatSession.orders.length} item(s) sent)`
                    : 'Idle — sends auto-open'}
                </strong>
              </div>
            </div>
            {activeSeatSession?.status === 'open' && (
              <span className="font-mono text-xs font-extrabold text-emerald-700">
                {formatCurrency(runningSeatTotal)}
              </span>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto ks-scroll-y p-3 space-y-3">
            {/* Previously Sent Orders for this Seat (Reorders stay attached here!) */}
            {activeSeatSession && activeSeatSession.orders.length > 0 && (
              <div
                data-testid="servant-running-seat-orders"
                className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-2.5 space-y-1.5"
              >
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">
                  Already Sent to Kitchen (Seat {activeSeatSession.seatLabel})
                </div>
                {activeSeatSession.orders.map((ord, idx) => (
                  <div
                    key={`${ord.dishId}-${idx}`}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-slate-800 truncate">
                      <strong>{ord.qty}×</strong> {ord.name}{' '}
                      <span className="font-mono text-[10px] text-slate-500">
                        ({ord.kotNumbers.join(', ')})
                      </span>
                    </span>
                    <span className="font-mono font-bold text-slate-900 shrink-0">
                      {formatCurrency(ord.rate * ord.qty)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* New Batch Draft */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Current Batch Draft ({draftLines.length})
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
                      <div
                        key={line.dishId}
                        className="px-2.5 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{dish.name}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {formatCurrency(dish.rate ?? 0)} × {line.qty}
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
                              setDraftLines((prev) => prev.filter((l) => l.dishId !== line.dishId))
                            }
                            aria-label={`Remove ${dish.name}`}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Kitchen / Customer Notes
              </label>
              <input
                type="text"
                value={customerNotes}
                onChange={(e) => setCustomerNotes(e.target.value)}
                placeholder="e.g. Less spice, Crispy, No onion..."
                className="w-full h-8 px-2.5 rounded-lg border border-slate-300 text-xs"
              />
            </div>
          </div>

          {/* Primary Actions: Send to Kitchen + Close Seat to Cashier Hold Line */}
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

            <button
              type="button"
              disabled={!writable || !activeSeatSession || activeSeatSession.orders.length === 0}
              data-testid="servant-close-seat-btn"
              onClick={handleCloseSeatAndSendToCashier}
              className="w-full h-9 rounded-xl border border-emerald-700 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Close Seat &amp; Send to Cashier Hold Line</span>
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
};
