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
  LogOut,
  Play,
  Printer,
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
  formatSortedPaperKot,
  getAllCooktopUsages,
  pullKotItemToDisplay,
  resolveKitchenMasterDisplaySetup,
  startKotBatch,
  startKotTicketItem,
  triggerShortcutStartByNumber,
  verifyTicketExpo,
} from '../../utils/kotScheduler';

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

/**
 * Focused Kitchen Master KDS View:
 * - Shows ONLY incoming table order lists, cooktop batches, and display selection controls.
 * - Hides item rates, cash/billing/checkout controls, and Master Setup.
 * - When multi-display interchange is enabled, displays Main Display large + 2nd Display as
 *   a clickable compact side panel that swaps cleanly with Main.
 * - Visible number shortcuts (1, 2, 3...) + Enter start cooking immediately without mouse.
 */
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
    () => bucket.settings.primaryDisplayId || initialDisplayIds[0] || bucket.displays[0]?.id || 'disp-main',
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

  // Numeric shortcut listener (e.g. press "1" then "Enter" -> immediately Start cooking shortcut #1!)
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

  // Gamepad polling hook when unparked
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

  // Group Main Display items by Ticket for clear Kitchen Display Cards (no rates/billing!)
  const mainTicketsWithItems = useMemo(() => {
    return bucket.tickets
      .map((t) => ({
        ticket: t,
        rows: mainQueue.filter((q) => q.ticket.id === t.id),
      }))
      .filter((g) => g.rows.length > 0);
  }, [bucket.tickets, mainQueue]);

  const formattedPaperKot = useMemo(
    () => (paperKotTicket ? formatSortedPaperKot(paperKotTicket) : null),
    [paperKotTicket],
  );

  return (
    <div
      data-testid="kitchen-master-view"
      className="h-[100dvh] h-dvh overflow-hidden flex flex-col bg-[#F6F7F9] text-slate-900"
    >
      {/* Focused Header (Incoming Displays + Shortcuts + Sign Out — No Rates/Billing/Master Setup) */}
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

      {/* Keyboard Shortcut Buffer + Cooktop Slot Strip */}
      <div className="shrink-0 bg-white border-b border-slate-200 px-3 sm:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] text-slate-600">
            Shortcuts: Type <strong className="font-mono text-slate-900">1, 2, 3...</strong> +{' '}
            <strong className="font-mono text-slate-900">Enter</strong> to Start immediately ·{' '}
            <strong className="font-mono text-slate-900">S</strong> Swap Main / 2nd Display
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

      {/* Main Content: Single Display OR Main Display + Click-to-Swap Mini 2nd Display */}
      <div className="flex-1 min-h-0 max-w-[1600px] w-full mx-auto p-2 sm:p-3 grid grid-cols-1 lg:grid-cols-12 gap-3 overflow-hidden">
        {/* MAIN DISPLAY (Large Primary Pane) */}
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
              {mainQueue.length} active item(s)
            </span>
          </div>

          {/* Smart Batch Suggestions for Main Display */}
          {suggestions.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2 shrink-0">
              <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                <span>Smart Batch Suggestions</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {suggestions.map((sug) => (
                  <div
                    key={sug.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">
                        {sug.summaryLabel}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {sug.cooktopName} · Locks {sug.slotsNeeded} slot
                        {sug.nextWaveLabel ? ` · ${sug.nextWaveLabel}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!writable || !sug.canStartNow}
                      onClick={() => handleStartBatch(sug)}
                      className="h-7 px-2.5 rounded bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      <span>Start</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* In-Progress Batches */}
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
                        {b.label}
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
                return (
                  <div
                    key={ticket.id}
                    data-testid={`kitchen-ticket-card-${ticket.kotNumber}`}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
                  >
                    <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-xs font-extrabold text-slate-900">
                          {ticket.kotNumber}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[11px] font-bold">
                          {ticket.tableLabel}
                        </span>
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border border-slate-300 bg-white text-[10.5px] font-bold">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: ticket.plateColorHex }}
                          />
                          <span>{ticket.plateColorName}</span>
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPaperKotTicket(ticket)}
                        className="h-6 px-2 rounded border border-slate-300 bg-white text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3 h-3" />
                        <span>Print</span>
                      </button>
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
                                {item.category} · ~{item.cookTimeSec}s
                                {item.assignedCookName ? ` · ${item.assignedCookName}` : ''}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {item.status === 'pending' && (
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

                    {/* Expo Plate Colour Verification */}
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
        </section>

        {/* COMPACT MINI 2ND DISPLAY (Click anywhere on header or swap button to Swap <-> Main Display) */}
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

      {/* Sorted Paper KOT Print Modal */}
      {formattedPaperKot && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-4 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Paper KOT · {formattedPaperKot.kotNumber}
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
                onClick={() => window.print()}
                className="h-8 px-3 rounded-lg bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                Print KOT
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
