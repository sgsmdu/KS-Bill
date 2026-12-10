import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  AlertCircle,
  ScanBarcode,
  Volume2,
  VolumeX,
  Plus,
} from 'lucide-react';
import { Product, ScanLogEntry } from '../types/billing';
import { formatCompactPrice, parseScanInput } from '../utils/billing';

interface ScanBillingViewProps {
  products: Product[];
  onAddProduct: (product: Product, qty?: number) => void;
}

function playBeep(success: boolean) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = success ? 1320 : 340;
    gain.gain.value = 0.06;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (success ? 0.08 : 0.16));
  } catch {
    // Ignore audio context restrictions
  }
}

export const ScanBillingView: React.FC<ScanBillingViewProps> = ({
  products,
  onAddProduct,
}) => {
  const [scanInput, setScanInput] = useState('');
  const [multiplier, setMultiplier] = useState<number>(1);
  const [cameraActive, setCameraActive] = useState<boolean>(true);
  const [beepEnabled, setBeepEnabled] = useState<boolean>(true);
  const [scanPulse, setScanPulse] = useState<boolean>(false);
  const [scanLog, setScanLog] = useState<ScanLogEntry[]>([]);
  const [lastScannedProduct, setLastScannedProduct] = useState<Product | null>(null);
  const [liveCameraStatus, setLiveCameraStatus] = useState<'idle' | 'active' | 'denied'>('idle');
  const [cameraNotice, setCameraNotice] = useState<string>('');
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastScanRef = useRef<{ code: string; at: number } | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const stopLiveCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setLiveCameraStatus('idle');
  };

  const startLiveCamera = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setLiveCameraStatus('denied');
      setCameraNotice('Browser camera API unavailable — use USB scanner or sample barcodes below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setLiveCameraStatus('active');
      setCameraNotice('Mobile camera active. Align barcode inside frame.');
    } catch {
      setLiveCameraStatus('denied');
      setCameraNotice('Camera permission unavailable on this device — USB scanner & sample triggers remain ready.');
    }
  };

  const triggerScan = (rawValue: string) => {
    const trimmed = rawValue.trim();
    if (!trimmed) return;

    // 450ms single-scan duplicate guard so one USB trigger never double-increments quantity
    const nowMs = Date.now();
    if (
      lastScanRef.current &&
      lastScanRef.current.code === trimmed &&
      nowMs - lastScanRef.current.at < 450
    ) {
      setScanInput('');
      return;
    }
    lastScanRef.current = { code: trimmed, at: nowMs };

    const effectiveRaw =
      multiplier > 1 && !/^\d+\s*[*xX]/.test(trimmed)
        ? `${multiplier}*${trimmed}`
        : trimmed;

    const parsed = parseScanInput(effectiveRaw, products);
    const now = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    if (parsed.matched && parsed.product) {
      onAddProduct(parsed.product, parsed.qty);
      setLastScannedProduct(parsed.product);
      setScanLog((prev) => [
        {
          id: `${Date.now()}-${Math.random()}`,
          timestamp: now,
          rawCode: effectiveRaw,
          status: 'added',
          productName: parsed.product!.shortName,
          qtyAdded: parsed.qty,
          unitPrice: parsed.product!.price,
        },
        ...prev.slice(0, 14),
      ]);
      if (beepEnabled) playBeep(true);
      setScanPulse(true);
      window.setTimeout(() => setScanPulse(false), 260);
    } else {
      setScanLog((prev) => [
        {
          id: `${Date.now()}-${Math.random()}`,
          timestamp: now,
          rawCode: effectiveRaw,
          status: 'not_found',
        },
        ...prev.slice(0, 14),
      ]);
      if (beepEnabled) playBeep(false);
    }

    setScanInput('');
    setMultiplier(1);
    inputRef.current?.focus();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    triggerScan(scanInput);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
      {/* Left: Barcode Input + USB & Mobile Camera Scanner + Test Barcodes */}
      <div className="xl:col-span-7 flex flex-col gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Barcode &amp; QR Scanner Input
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Supports USB Barcode Scanner (keyboard wedge) &amp; Mobile Camera. Prefix qty e.g.{' '}
                <span className="font-mono text-slate-700">3*8901002</span>.
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setBeepEnabled((b) => !b)}
                aria-label={beepEnabled ? 'Mute scan beep' : 'Enable scan beep'}
                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-medium flex items-center gap-1 cursor-pointer"
              >
                {beepEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">{beepEnabled ? 'Beep On' : 'Muted'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (liveCameraStatus === 'active') {
                    stopLiveCamera();
                  } else {
                    setCameraActive(true);
                    void startLiveCamera();
                  }
                }}
                className={`h-8 px-2.5 rounded-lg border text-xs font-medium flex items-center gap-1 cursor-pointer ${
                  liveCameraStatus === 'active'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{liveCameraStatus === 'active' ? 'Stop Camera' : 'Camera Scan'}</span>
              </button>
            </div>
          </div>

          {/* Scanner Input Form */}
          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <label htmlFor="scan-barcode-input" className="sr-only">
                Scan or enter barcode
              </label>
              <ScanBarcode
                className="w-4 h-4 text-blue-700 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                id="scan-barcode-input"
                type="text"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="Scan barcode (8901001–8901035) or type 2*8901003..."
                autoComplete="off"
                className="w-full h-11 pl-10 pr-3 rounded-lg border-2 border-blue-600/70 bg-white font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="h-11 px-5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              Scan &amp; Add
            </button>
          </form>

          {/* Burst Qty Multiplier */}
          <div className="mt-3 flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-slate-500">Next Scan Qty:</span>
              {[1, 2, 5, 10].map((mult) => (
                <button
                  key={mult}
                  type="button"
                  onClick={() => setMultiplier(mult)}
                  aria-pressed={multiplier === mult}
                  className={`h-7 px-2.5 rounded-md font-mono text-xs font-semibold transition-colors cursor-pointer ${
                    multiplier === mult
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  ×{mult}
                </button>
              ))}
            </div>

            {lastScannedProduct && (
              <button
                type="button"
                onClick={() => onAddProduct(lastScannedProduct, 1)}
                className="text-xs font-semibold text-blue-700 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add another {lastScannedProduct.shortName}</span>
              </button>
            )}
          </div>
        </div>

        {/* Camera Viewfinder + Instant Sample Barcodes */}
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          {cameraActive && (
            <div
              className={`relative rounded-xl bg-slate-950 h-36 sm:h-40 mb-4 overflow-hidden flex flex-col items-center justify-center border transition-colors ${
                scanPulse ? 'border-emerald-400' : 'border-slate-800'
              }`}
            >
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`absolute inset-0 w-full h-full object-cover ${
                  liveCameraStatus === 'active' ? 'opacity-80' : 'opacity-0 pointer-events-none'
                }`}
              />
              {/* Framing reticle corners */}
              <div className="relative z-10 w-56 h-20 flex items-center justify-center">
                <span className="absolute top-0 left-0 w-4 h-4 border-t-2 border-l-2 border-blue-400 rounded-tl-sm" />
                <span className="absolute top-0 right-0 w-4 h-4 border-t-2 border-r-2 border-blue-400 rounded-tr-sm" />
                <span className="absolute bottom-0 left-0 w-4 h-4 border-b-2 border-l-2 border-blue-400 rounded-bl-sm" />
                <span className="absolute bottom-0 right-0 w-4 h-4 border-b-2 border-r-2 border-blue-400 rounded-br-sm" />
                <div
                  className={`w-full h-0.5 transition-colors ${
                    scanPulse ? 'bg-emerald-400' : 'bg-red-500/80'
                  }`}
                />
              </div>
              <p className="relative z-10 text-[11px] font-mono text-slate-300 mt-2 px-3 text-center">
                {scanPulse
                  ? 'Barcode captured — added to bill (single-scan guarded)'
                  : cameraNotice || 'Align barcode within frame, scan via USB, or tap a sample barcode below'}
              </p>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-bold text-slate-800">
                Sample Barcodes (Prototype Test Triggers)
              </h3>
              <span className="text-[11px] text-slate-500">Tap any barcode to simulate scan</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {products.slice(0, 6).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => triggerScan(p.barcode)}
                  className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-blue-50 hover:border-blue-300 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-[11px] font-bold text-slate-800">
                      {p.barcode}
                    </span>
                    <ScanBarcode className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                  </div>
                  <div className="text-xs font-semibold text-slate-900 truncate mt-1">
                    {p.shortName}
                  </div>
                  <div className="font-mono tabular-nums text-[11px] text-blue-700 font-semibold mt-0.5">
                    {formatCompactPrice(p.price)}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right: Live Scan Activity Feed */}
      <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
          <h2 className="text-xs font-bold text-slate-800">Live Scan Log</h2>
          <span className="font-mono tabular-nums text-[11px] text-slate-500">
            {scanLog.length} scans
          </span>
        </div>

        {scanLog.length === 0 ? (
          <div className="p-8 text-center flex-1 flex flex-col items-center justify-center">
            <ScanBarcode className="w-8 h-8 text-slate-300 mb-2" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-700">Waiting for first scan</p>
            <p className="text-xs text-slate-500 mt-1 max-w-xs">
              Scan an item or click one of the sample barcodes on the left to add items instantly.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 overflow-y-auto max-h-[440px] ks-scroll-y">
            {scanLog.map((entry) => (
              <div
                key={entry.id}
                className="px-4 py-2.5 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {entry.status === 'added' ? (
                    <CheckCircle2
                      className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                  ) : (
                    <AlertCircle
                      className="w-4 h-4 text-red-600 mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {entry.status === 'added'
                        ? `${entry.qtyAdded} × ${entry.productName}`
                        : `Unrecognized barcode: ${entry.rawCode}`}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {entry.rawCode} · {entry.timestamp}
                    </div>
                  </div>
                </div>
                {entry.status === 'added' && entry.unitPrice !== undefined && (
                  <span className="font-mono tabular-nums text-xs font-bold text-slate-800 shrink-0">
                    {formatCompactPrice(entry.unitPrice * (entry.qtyAdded ?? 1))}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
