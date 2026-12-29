import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Ban,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  FastForward,
  Flame,
  Gamepad2,
  Layers,
  LogOut,
  Pause,
  Play,
  Printer,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  KotBatchSuggestion,
  KotBusinessBucket,
  KotLocalStaffAccount,
  KotTicket,
} from '../../types/kot';
import {
  mapKeyboardEventToKotAction,
  pollGamepadActions,
} from '../../utils/kotInputAdapter';
import {
  buildNumberedKitchenQueue,
  buildSmartScheduleSuggestions,
  completeKotBatch,
  completeKotTicketItem,
  getAllCooktopUsages,
  getKotWaitTimerState,
  getPrinterRoutingForTicket,
  markKotTicketReprinted,
  moveKotItemToWaitingList,
  overrideSchedulerSuggestion,
  pullKotItemToDisplay,
  resolveKitchenMasterDisplaySetup,
  restoreKotItemFromWaitingList,
  skipSchedulerSuggestion,
  startKotBatch,
  startKotTicketItem,
  triggerShortcutStartByNumber,
  verifyTicketExpo,
  voidKotTicketOrItem,
} from '../../utils/kotScheduler';
import { triggerDirectPrint } from '../../utils/directPrint';

interface KitchenMasterViewProps {
  businessName: string;
  isWithGst: boolean;
  bucket: KotBusinessBucket;
  account: KotLocalStaffAccount;
  writable: boolean;
  readOnlyReason?: string;
  onUpdateBucket: (next: KotBusinessBucket) => void;
  onSignOut: () => void;
  onNotify?: (msg: string) => void;
}

export const KitchenMasterView: React.FC<KitchenMasterViewProps> = ({
  businessName,
  isWithGst,
  bucket,
  account,
  writable,
  readOnlyReason,
  onUpdateBucket,
  onSignOut,
  onNotify,
}) => {
  const initialDisplayIds =
    account.assignedDisplayIds.length > 0
      ? account.assignedDisplayIds
      : bucket.displays.map((d) => d.id);

  const [activeDisplayIds, setActiveDisplayIds] = useState<string[]>(initialDisplayIds);
  const [primaryDisplayId, setPrimaryDisplayId] = useState<string>(
    () =>
      bucket.settings.primaryDisplayId ||
      initialDisplayIds[0] ||
      bucket.displays[0]?.id ||
      'disp-main',
  );
  const [secondaryDisplayId, setSecondaryDisplayId] = useState<string | undefined>(
    () => bucket.settings.secondaryDisplayId || initialDisplayIds[1],
  );
  const [shortcutBuffer, setShortcutBuffer] = useState<string>('');
  const [joystickListening, setJoystickListening] = useState<boolean>(false);
  const [connectedGamepadName, setConnectedGamepadName] = useState<string | null>(null);
  const [inlineWarning, setInlineWarning] = useState<string | null>(null);
  const [paperKotTicket, setPaperKotTicket] = useState<KotTicket | null>(null);
  const [expoPlateInputByTicket, setExpoPlateInputByTicket] = useState<Record<string, string>>({});
  const [voidModalTarget, setVoidModalTarget] = useState<{
    ticketId: string;
    kotNumber: string;
    itemId?: string;
    itemName?: string;
  } | null>(null);
  const [voidReasonInput, setVoidReasonInput] = useState('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  const displayLayout = useMemo(
    () =>
      resolveKitchenMasterDisplaySetup(
        bucket,
        activeDisplayIds,
        primaryDisplayId,
        secondaryDisplayId,
      ),
    [bucket, activeDisplayIds, primaryDisplayId, secondaryDisplayId],
  );

  const mainQueue = useMemo(
    () => buildNumberedKitchenQueue(bucket, displayLayout.mainDisplay.id),
    [bucket, displayLayout.mainDisplay.id],
  );

  const secondaryQueue = useMemo(
    () =>
      displayLayout.secondaryDisplay
        ? buildNumberedKitchenQueue(bucket, displayLayout.secondaryDisplay.id)
        : [],
    [bucket, displayLayout.secondaryDisplay],
  );

  const waitingListItems = useMemo(() => {
    const waitSet = new Set(bucket.waitingListItemIds ?? []);
    if (waitSet.size === 0) return [];
    const list: { ticket: KotTicket; item: KotTicket['items'][number] }[] = [];
    for (const t of bucket.tickets) {
      if (t.voided) continue;
      for (const item of t.items) {
        if (waitSet.has(item.id) && item.status === 'pending') {
          list.push({ ticket: t, item });
        }
      }
    }
    return list;
  }, [bucket.tickets, bucket.waitingListItemIds]);

  const cooktopUsages = useMemo(() => getAllCooktopUsages(bucket), [bucket]);
  const suggestions = useMemo(
    () =>
      buildSmartScheduleSuggestions(bucket, nowMs).filter(
        (s) => s.displayId === displayLayout.mainDisplay.id,
      ),
    [bucket, nowMs, displayLayout.mainDisplay.id],
  );
  const activeBatches = useMemo(
    () => bucket.activeBatches.filter((b) => !b.doneAt),
    [bucket.activeBatches],
  );

  const handleSwapMainAndSecondary = () => {
    if (!displayLayout.secondaryDisplay) return;
    const prevMain = displayLayout.mainDisplay.id;
    const prevSecondary = displayLayout.secondaryDisplay.id;
    setPrimaryDisplayId(prevSecondary);
    setSecondaryDisplayId(prevMain);
    setShortcutBuffer('');
  };

  const handleToggleActiveDisplay = (dispId: string) => {
    setActiveDisplayIds((prev) => {
      if (prev.includes(dispId)) {
        if (prev.length === 1) return prev;
        const next = prev.filter((id) => id !== dispId);
        if (primaryDisplayId === dispId && next[0]) {
          setPrimaryDisplayId(next[0]);
        }
        return next;
      }
      return [...prev, dispId];
    });
  };

  const handleStartBatch = (sug: KotBatchSuggestion) => {
    if (!writable) {
      setInlineWarning(readOnlyReason || 'Kitchen scheduler is read-only.');
      return;
    }
    const res = startKotBatch(bucket, sug, account.name);
    if (!res.ok) {
      setInlineWarning(res.error || 'Unable to start batch.');
      return;
    }
    setInlineWarning(null);
    onUpdateBucket(res.bucket);
    onNotify?.(`Started ${sug.summaryLabel}`);
  };

  const handleOverrideSuggestion = (sug: KotBatchSuggestion) => {
    if (!writable) return;
    const res = overrideSchedulerSuggestion(bucket, sug, account.name);
    if (!res.ok) {
      setInlineWarning(res.error || 'Override failed.');
      return;
    }
    setInlineWarning(null);
    onUpdateBucket(res.bucket);
    onNotify?.(`Scheduler override started: ${sug.summaryLabel}`);
  };

  const handleDoneBatch = (batchId: string) => {
    if (!writable) return;
    const res = completeKotBatch(bucket, batchId, account.name);
    if (!res.ok) {
      setInlineWarning(res.error || 'Could not mark batch Done.');
      return;
    }
    setInlineWarning(null);
    onUpdateBucket(res.bucket);
    onNotify?.('Cooktop slot released');
  };

  const handleTakeOrderFromSecondary = (
    ticketId: string,
    itemId: string,
    targetDisplayId: string,
  ) => {
    if (!writable) return;
    const res = pullKotItemToDisplay(
      bucket,
      ticketId,
      itemId,
      targetDisplayId,
      account.name,
    );
    onUpdateBucket(res.bucket);
    if (res.blocked || !res.ok) {
      setInlineWarning(res.warning || 'Incompatible Take Order pull blocked.');
    } else {
      setInlineWarning(null);
      onNotify?.(`Pulled dish to ${bucket.displays.find((d) => d.id === targetDisplayId)?.name}`);
    }
  };

  const handleSubmitVoid = () => {
    if (!voidModalTarget || !writable) return;
    const res = voidKotTicketOrItem(bucket, {
      ticketId: voidModalTarget.ticketId,
      itemId: voidModalTarget.itemId,
      reason: voidReasonInput,
      actorRole: 'kitchen_master',
      actorName: account.name,
    });
    if (!res.ok) {
      setInlineWarning(res.error || 'Void failed.');
      return;
    }
    setInlineWarning(null);
    onUpdateBucket(res.bucket);
    setVoidModalTarget(null);
    setVoidReasonInput('');
    onNotify?.(`Voided ${voidModalTarget.kotNumber}`);
  };

  // Numeric shortcut listener (1, 2, 3... + Enter -> Start cooking)
  const shortcutStateRef = useRef({
    bucket,
    mainDisplayId: displayLayout.mainDisplay.id,
    shortcutBuffer,
    mainQueue,
    writable,
  });
  shortcutStateRef.current = {
    bucket,
    mainDisplayId: displayLayout.mainDisplay.id,
    shortcutBuffer,
    mainQueue,
    writable,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as { tagName?: string; isContentEditable?: boolean } | null;
      const tag = targetEl?.tagName?.toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || targetEl?.isContentEditable) {
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setShortcutBuffer((prev) => `${prev}${e.key}`.slice(0, 3));
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        setShortcutBuffer((prev) => prev.slice(0, -1));
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setShortcutBuffer('');
        return;
      }
      if (e.key === 'Enter') {
        const snap = shortcutStateRef.current;
        if (snap.shortcutBuffer) {
          e.preventDefault();
          const num = parseInt(snap.shortcutBuffer, 10);
          setShortcutBuffer('');
          if (!snap.writable) {
            setInlineWarning(readOnlyReason || 'Kitchen scheduler is read-only.');
            return;
          }
          const res = triggerShortcutStartByNumber(
            snap.bucket,
            snap.mainDisplayId,
            num,
            account.name,
          );
          if (!res.ok) {
            setInlineWarning(res.error || `Shortcut #${num} failed.`);
          } else {
            setInlineWarning(null);
            onUpdateBucket(res.bucket);
            onNotify?.(`Started #${num}: ${res.matchedItem?.item.dishName}`);
          }
          return;
        }
      }
      const mapped = mapKeyboardEventToKotAction(e);
      if (mapped === 'SWAP_DISPLAYS') {
        e.preventDefault();
        handleSwapMainAndSecondary();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const prevGamepadRef = useRef<boolean[]>([]);
  useEffect(() => {
    if (!joystickListening) {
      prevGamepadRef.current = [];
      return;
    }
    let rafId = 0;
    const tick = () => {
      const nav = window.navigator as Navigator & { getGamepads?: () => (Gamepad | null)[] };
      const pads = typeof nav.getGamepads === 'function' ? nav.getGamepads() : [];
      const pad = Array.from(pads || []).find((p) => Boolean(p && p.connected)) ?? null;
      const poll = pollGamepadActions(pad, prevGamepadRef.current);
      prevGamepadRef.current = poll.nextButtonsState;
      setConnectedGamepadName(poll.connectedName ?? null);
      for (const act of poll.actions) {
        if (act === 'START_SELECTED') {
          const res = triggerShortcutStartByNumber(
            shortcutStateRef.current.bucket,
            shortcutStateRef.current.mainDisplayId,
            1,
            account.name,
          );
          if (res.ok) onUpdateBucket(res.bucket);
        } else if (act === 'NEXT_DISPLAY' || act === 'PREV_DISPLAY' || act === 'SWAP_DISPLAYS') {
          handleSwapMainAndSecondary();
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  });

  const mainTicketsWithItems = useMemo(() => {
    return bucket.tickets
      .filter((t) => !t.voided)
      .map((t) => ({
        ticket: t,
        rows: mainQueue.filter((q) => q.ticket.id === t.id),
      }))
      .filter((g) => g.rows.length > 0);
  }, [bucket.tickets, mainQueue]);

  const routedPrintChunks = useMemo(
    () => (paperKotTicket ? getPrinterRoutingForTicket(paperKotTicket, bucket) : []),
    [paperKotTicket, bucket],
  );

  return (
    <div
      data-testid="kitchen-master-view"
      className="h-[100dvh] h-dvh overflow-hidden flex flex-col bg-[#F6F7F9] text-slate-900"
    >
      {/* Header */}
      <header className="shrink-0 bg-slate-900 text-white border-b border-slate-800 px-3 sm:px-5 min-h-12 py-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <Flame className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-extrabold truncate">
              Kitchen Master · {account.name}
            </div>
            <div className="text-[11px] text-slate-300 truncate">
              {businessName} · {isWithGst ? 'With-GST' : 'Without-GST'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {bucket.displays.map((d) => {
            const active = activeDisplayIds.includes(d.id);
            return (
              <button
                key={d.id}
                type="button"
                data-testid={`kitchen-display-select-${d.id}`}
                onClick={() => handleToggleActiveDisplay(d.id)}
                className={`h-7 px-2 rounded-lg border text-[11px] font-bold cursor-pointer ${
                  active
                    ? 'bg-blue-600 border-blue-500 text-white'
                    : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {d.name}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setJoystickListening((v) => !v)}
            className={`h-7 px-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
              joystickListening
                ? 'bg-indigo-600 border-indigo-500 text-white'
                : 'bg-slate-800 border-slate-700 text-slate-300'
            }`}
          >
            <Gamepad2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline">
              {joystickListening ? connectedGamepadName || 'Joystick ON' : 'Joystick'}
            </span>
          </button>

          <button
            type="button"
            data-testid="kitchen-signout-btn"
            onClick={onSignOut}
            aria-label="Sign out"
            title="Sign out"
            className="shrink-0 h-8 px-2.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      {/* Shortcut Strip & Slot Capacity */}
      <div className="shrink-0 bg-white border-b border-slate-200 px-3 sm:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] text-slate-600">
            Type <strong className="font-mono text-slate-900">1, 2, 3...</strong> +{' '}
            <strong className="font-mono text-slate-900">Enter</strong> to Start ·{' '}
            <strong className="font-mono text-slate-900">S</strong> Swap Displays
          </span>
          {shortcutBuffer && (
            <span
              data-testid="kitchen-shortcut-buffer"
              className="px-2 py-0.5 rounded bg-blue-700 text-white font-mono text-xs font-extrabold animate-pulse"
            >
              Shortcut #{shortcutBuffer} → Press Enter
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {cooktopUsages.map((u) => (
            <span
              key={u.cooktopId}
              className={`px-2 py-0.5 rounded-md border font-mono text-[11px] font-bold ${
                u.freeSlots > 0
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {u.name}: {u.lockedSlots}/{u.totalSlots} slots
            </span>
          ))}
        </div>
      </div>

      {inlineWarning && (
        <div
          role="alert"
          data-testid="kitchen-inline-warning"
          className="shrink-0 mx-3 mt-2 px-3 py-1.5 rounded-lg border border-rose-300 bg-rose-50 text-rose-900 text-xs font-semibold flex items-center justify-between"
        >
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{inlineWarning}</span>
          </span>
          <button
            type="button"
            onClick={() => setInlineWarning(null)}
            className="text-xs font-bold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Display + Optional Compact Mini 2nd Display */}
      <div className="flex-1 min-h-0 max-w-[1600px] w-full mx-auto p-2 sm:p-3 grid grid-cols-1 lg:grid-cols-12 gap-3 overflow-hidden">
        <section
          data-testid="kitchen-main-display"
          aria-label={`Main Display: ${displayLayout.mainDisplay.name}`}
          className={`${
            displayLayout.mode === 'dual_interchange' ? 'lg:col-span-8' : 'lg:col-span-12'
          } min-h-0 flex flex-col gap-2.5 overflow-y-auto ks-scroll-y pr-0.5`}
        >
          <div className="shrink-0 bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-700" />
              <h2 className="text-sm font-extrabold text-slate-900">
                {displayLayout.mainDisplay.name} ({displayLayout.mainDisplay.station})
              </h2>
            </div>
            <span className="font-mono text-xs text-slate-500 font-semibold">
              {mainQueue.length} active · {waitingListItems.length} waiting
            </span>
          </div>

          {/* Advisory Smart Batch Suggestions (Start / Skip / Override) */}
          {suggestions.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2 shrink-0">
              <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                <span>Advisory Batch Suggestions (Skip / Override Supported)</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {suggestions.map((sug) => (
                  <div
                    key={sug.id}
                    data-testid={`kitchen-sug-${sug.id}`}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {sug.summaryLabel}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {sug.cooktopName} · Locks {sug.slotsNeeded} slot
                          {sug.nextWaveLabel ? ` · ${sug.nextWaveLabel}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={!writable || !sug.canStartNow}
                          onClick={() => handleStartBatch(sug)}
                          className="h-7 px-2 rounded bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                          <span>Start</span>
                        </button>
                        <button
                          type="button"
                          disabled={!writable}
                          data-testid={`kitchen-skip-${sug.id}`}
                          onClick={() =>
                            onUpdateBucket(
                              skipSchedulerSuggestion(bucket, sug.id, account.name),
                            )
                          }
                          title="Skip advisory suggestion"
                          className="h-7 px-2 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <FastForward className="w-3 h-3" />
                          <span>Skip</span>
                        </button>
                        <button
                          type="button"
                          disabled={!writable}
                          data-testid={`kitchen-override-${sug.id}`}
                          onClick={() => handleOverrideSuggestion(sug)}
                          title="Force override priority/capacity"
                          className="h-7 px-2 rounded border border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-950 text-[11px] font-bold cursor-pointer"
                        >
                          Override
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Active Running Batches */}
          {activeBatches.length > 0 && (
            <div className="bg-white border border-emerald-200 rounded-xl p-3 space-y-2 shrink-0">
              <div className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                <ChefHat className="w-3.5 h-3.5" />
                <span>Cooking Now (Locked Slots)</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {activeBatches.map((b) => (
                  <div
                    key={b.id}
                    className="rounded-lg border border-emerald-300 bg-emerald-50/50 p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 truncate">
                        {b.label} {b.overridden ? '· [OVERRIDDEN]' : ''}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        {b.cookName || 'Kitchen'} · {b.lockedSlots} slot(s) locked
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!writable}
                      onClick={() => handleDoneBatch(b.id)}
                      className="h-7 px-2.5 rounded bg-slate-900 text-white text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Done</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Incoming Table Orders on Main Display */}
          {mainTicketsWithItems.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-xs text-slate-500">
              No pending items on {displayLayout.mainDisplay.name}.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {mainTicketsWithItems.map(({ ticket, rows }) => {
                const expoVal = expoPlateInputByTicket[ticket.id] ?? ticket.plateColorName;
                const timer = getKotWaitTimerState(ticket.createdAt, nowMs);
                const timerClass =
                  timer.band === 'red'
                    ? 'bg-rose-600 text-white'
                    : timer.band === 'amber'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-emerald-600 text-white';
                return (
                  <div
                    key={ticket.id}
                    data-testid={`kitchen-ticket-card-${ticket.kotNumber}`}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
                  >
                    <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span className="font-mono text-xs font-extrabold text-slate-900">
                          {ticket.kotNumber}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10.5px] font-bold">
                          {ticket.tableLabel}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[10px] font-bold uppercase">
                          {(ticket.orderType ?? 'dine_in').replace('_', '-')}
                        </span>
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border border-slate-300 bg-white text-[10.5px] font-bold">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: ticket.plateColorHex }}
                          />
                          <span>
                            {ticket.plateColorName} / #{ticket.tokenNumber || ticket.tableNumber}
                          </span>
                        </span>
                        <span
                          data-testid={`kitchen-wait-timer-${ticket.kotNumber}`}
                          className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-mono text-[10px] font-extrabold ${timerClass}`}
                        >
                          <Clock className="w-2.5 h-2.5" />
                          {timer.label}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const updated = markKotTicketReprinted(bucket, ticket.id, account.name);
                            onUpdateBucket(updated);
                            const fresh =
                              updated.tickets.find((t) => t.id === ticket.id) ?? ticket;
                            setPaperKotTicket(fresh);
                          }}
                          className="h-6 px-2 rounded border border-slate-300 bg-white text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Printer className="w-3 h-3" />
                          <span>
                            {ticket.reprintCount && ticket.reprintCount > 0 ? 'Reprint' : 'Print'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={!writable}
                          data-testid={`kitchen-void-ticket-${ticket.kotNumber}`}
                          onClick={() =>
                            setVoidModalTarget({
                              ticketId: ticket.id,
                              kotNumber: ticket.kotNumber,
                            })
                          }
                          title="Void / Cancel KOT"
                          className="h-6 px-1.5 rounded border border-rose-200 bg-rose-50 text-rose-700 text-[10.5px] font-bold flex items-center gap-0.5 cursor-pointer"
                        >
                          <Ban className="w-3 h-3" />
                          <span>Void</span>
                        </button>
                      </div>
                    </div>

                    {ticket.customerNotes && (
                      <div className="px-3 py-1 bg-amber-50 border-b border-amber-200 text-[11px] font-semibold text-amber-950">
                        Note: {ticket.customerNotes}
                      </div>
                    )}

                    <div className="divide-y divide-slate-100">
                      {rows.map(({ shortcutNumber, item }) => (
                        <div
                          key={item.id}
                          data-testid={`kitchen-item-row-${item.id}`}
                          className="px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {shortcutNumber !== null && (
                              <span
                                data-testid={`kitchen-shortcut-badge-${shortcutNumber}`}
                                className="w-6 h-6 rounded-full bg-blue-700 text-white font-mono text-xs font-extrabold flex items-center justify-center shrink-0"
                                title={`Press ${shortcutNumber} + Enter to start cooking`}
                              >
                                {shortcutNumber}
                              </span>
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 truncate">
                                {item.qty}× {item.dishName}
                              </div>
                              <div className="text-[10.5px] text-slate-500">
                                {item.category} · ~{item.cookTimeSec}s ·{' '}
                                {item.printerName || item.station}
                                {item.assignedCookName ? ` · ${item.assignedCookName}` : ''}
                              </div>
                              {(item.note || (item.modifiers && item.modifiers.length > 0)) && (
                                <div className="flex flex-wrap items-center gap-1 mt-0.5">
                                  {(item.modifiers ?? []).map((mod) => {
                                    const lower = mod.toLowerCase();
                                    const badgeCls =
                                      lower === 'allergy'
                                        ? 'bg-rose-100 text-rose-800 border border-rose-300'
                                        : lower === 'rush'
                                          ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                          : lower === 'hold'
                                            ? 'bg-indigo-100 text-indigo-800 border border-indigo-300'
                                            : 'bg-slate-100 text-slate-700 border border-slate-200';
                                    return (
                                      <span
                                        key={mod}
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${badgeCls}`}
                                      >
                                        {mod}
                                      </span>
                                    );
                                  })}
                                  {item.note && (
                                    <span className="text-[10.5px] font-semibold text-amber-800">
                                      {item.note}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {item.status === 'pending' && (
                              <>
                                <button
                                  type="button"
                                  disabled={!writable}
                                  data-testid={`kitchen-wait-btn-${item.id}`}
                                  onClick={() =>
                                    onUpdateBucket(
                                      moveKotItemToWaitingList(bucket, item.id, account.name),
                                    )
                                  }
                                  title="Move to Later Waiting List"
                                  className="h-7 px-1.5 rounded border border-slate-300 bg-white text-slate-600 text-[10.5px] font-semibold cursor-pointer"
                                >
                                  <Pause className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={!writable}
                                  data-testid={`kitchen-start-btn-${item.id}`}
                                  onClick={() => {
                                    const res = startKotTicketItem(
                                      bucket,
                                      ticket.id,
                                      item.id,
                                      account.name,
                                    );
                                    if (!res.ok) setInlineWarning(res.error || 'Cannot start');
                                    else onUpdateBucket(res.bucket);
                                  }}
                                  className="h-7 px-2 rounded bg-blue-700 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  OK / Start
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              disabled={!writable}
                              data-testid={`kitchen-done-btn-${item.id}`}
                              onClick={() => {
                                const res = completeKotTicketItem(
                                  bucket,
                                  ticket.id,
                                  item.id,
                                  account.name,
                                );
                                if (!res.ok) setInlineWarning(res.error || 'Cannot mark done');
                                else onUpdateBucket(res.bucket);
                              }}
                              className="h-7 px-2 rounded bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              Done
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1">
                        <span className="font-semibold text-slate-600">Expo:</span>
                        <input
                          type="text"
                          value={expoVal}
                          onChange={(e) =>
                            setExpoPlateInputByTicket((p) => ({
                              ...p,
                              [ticket.id]: e.target.value,
                            }))
                          }
                          className="h-6 w-20 px-1.5 rounded border border-slate-300 bg-white text-[11px]"
                        />
                        <button
                          type="button"
                          disabled={!writable}
                          onClick={() => {
                            const res = verifyTicketExpo(
                              bucket,
                              ticket.id,
                              expoVal,
                              account.name,
                              false,
                            );
                            onUpdateBucket(res.bucket);
                            if (res.mismatch || !res.ok) {
                              setInlineWarning(res.warning || 'Expo colour mismatch!');
                            }
                          }}
                          className="h-6 px-2 rounded bg-slate-900 text-white text-[10.5px] font-bold cursor-pointer"
                        >
                          Verify
                        </button>
                      </div>
                      {ticket.expoVerified && (
                        <span className="text-emerald-700 font-bold flex items-center gap-0.5">
                          <Check className="w-3 h-3" /> Verified
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Later Waiting List Drawer */}
          {waitingListItems.length > 0 && (
            <section
              data-testid="kitchen-waiting-list-panel"
              className="bg-amber-50/70 border border-amber-300 rounded-xl p-3 space-y-2 shrink-0"
            >
              <div className="text-xs font-bold text-amber-950">
                Later / Waiting List ({waitingListItems.length})
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {waitingListItems.map(({ ticket, item }) => (
                  <div
                    key={item.id}
                    className="rounded-lg bg-white border border-amber-200 p-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="truncate font-semibold">
                      {ticket.kotNumber} ({ticket.tableLabel}): {item.qty}× {item.dishName}
                    </span>
                    <button
                      type="button"
                      disabled={!writable}
                      data-testid={`kitchen-restore-wait-${item.id}`}
                      onClick={() =>
                        onUpdateBucket(
                          restoreKotItemFromWaitingList(bucket, item.id, account.name),
                        )
                      }
                      className="h-6 px-2 rounded bg-amber-600 text-white text-[10.5px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Restore</span>
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </section>

        {/* MINI 2ND DISPLAY (Click to Swap with Main) */}
        {displayLayout.mode === 'dual_interchange' && displayLayout.secondaryDisplay && (
          <aside
            data-testid="kitchen-mini-second-display"
            aria-label={`Mini 2nd Display: ${displayLayout.secondaryDisplay.name}`}
            className="lg:col-span-4 min-h-0 bg-white border-2 border-indigo-300 rounded-xl flex flex-col overflow-hidden"
          >
            <button
              type="button"
              data-testid="kitchen-swap-displays-btn"
              onClick={handleSwapMainAndSecondary}
              className="shrink-0 w-full px-3.5 py-2.5 bg-indigo-50 hover:bg-indigo-100 border-b border-indigo-200 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
            >
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-indigo-950 truncate">
                  2nd Display: {displayLayout.secondaryDisplay.name}
                </div>
                <div className="text-[10.5px] font-semibold text-indigo-700">
                  Click here to swap with Main Display
                </div>
              </div>
              <span className="px-2 py-1 rounded-lg bg-indigo-700 text-white text-[10.5px] font-bold flex items-center gap-1 shrink-0">
                <ArrowRightLeft className="w-3 h-3" />
                <span>Swap</span>
              </span>
            </button>

            <div className="flex-1 min-h-0 overflow-y-auto ks-scroll-y p-2.5 space-y-2">
              {secondaryQueue.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">
                  No incoming orders on {displayLayout.secondaryDisplay.name}.
                </p>
              ) : (
                secondaryQueue.map(({ ticket, item }) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-1 text-[11px]">
                      <span className="font-mono font-bold text-slate-900">
                        {ticket.kotNumber} · {ticket.tableLabel}
                      </span>
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0"
                        style={{ backgroundColor: ticket.plateColorHex }}
                        title={`${ticket.plateColorName} Plate`}
                      />
                    </div>
                    <div className="text-xs font-bold text-slate-900">
                      {item.qty}× {item.dishName}{' '}
                      <span className="text-[10px] font-normal text-slate-500">
                        ({item.category})
                      </span>
                    </div>
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={!writable}
                        data-testid={`kitchen-pull-to-main-${item.id}`}
                        onClick={() =>
                          handleTakeOrderFromSecondary(
                            ticket.id,
                            item.id,
                            displayLayout.mainDisplay.id,
                          )
                        }
                        className="h-6 px-2 rounded border border-indigo-300 bg-white hover:bg-indigo-50 text-indigo-800 text-[10.5px] font-bold cursor-pointer"
                      >
                        Take Order → Main
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Void / Cancel Modal */}
      {voidModalTarget && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="kitchen-void-dialog"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-rose-200 max-w-sm w-full p-4 space-y-3 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900">
              Void / Cancel {voidModalTarget.kotNumber}
            </h3>
            <input
              type="text"
              data-testid="kitchen-void-reason-input"
              value={voidReasonInput}
              onChange={(e) => setVoidReasonInput(e.target.value)}
              placeholder="Required void reason (e.g. Guest cancelled)"
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setVoidModalTarget(null);
                  setVoidReasonInput('');
                }}
                className="h-8 px-3 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer"
              >
                Keep
              </button>
              <button
                type="button"
                data-testid="kitchen-void-confirm-btn"
                onClick={handleSubmitVoid}
                className="h-8 px-3 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer"
              >
                Confirm Void
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printer-Routed KOT Print Modal */}
      {paperKotTicket && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-4 space-y-3 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Routed Kitchen Tickets · {paperKotTicket.kotNumber}
              </h3>
              <button
                type="button"
                onClick={() => setPaperKotTicket(null)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              {routedPrintChunks.map((chunk) => (
                <div key={chunk.printerName} className="space-y-1">
                  <div className="text-[11px] font-bold text-blue-800 uppercase">
                    Printer Route: {chunk.printerName}
                  </div>
                  <pre className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-[11px] whitespace-pre overflow-x-auto">
                    {chunk.text}
                  </pre>
                </div>
              ))}
            </div>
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
                data-testid="kitchen-direct-print-routed-btn"
                onClick={() => {
                  const targets =
                    routedPrintChunks.length > 0
                      ? routedPrintChunks
                      : [
                          {
                            printerName:
                              bucket.settings.defaultKitchenPrinter || 'Main Kitchen Printer',
                            text: `${paperKotTicket.kotNumber}`,
                          },
                        ];
                  for (const chunk of targets) {
                    const res = triggerDirectPrint({
                      target: 'kitchen_station',
                      printerName: chunk.printerName,
                      content: chunk.text,
                      directPrintEnabled: true,
                    });
                    if (!res.ok) {
                      setInlineWarning(res.error || 'Kitchen printer failed.');
                      return;
                    }
                  }
                  setPaperKotTicket(null);
                }}
                className="h-8 px-3 rounded-lg bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                Direct Print Routed KOTs
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
