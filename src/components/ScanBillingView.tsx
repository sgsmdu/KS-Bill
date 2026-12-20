import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Flashlight,
  Focus,
  Plus,
  PlusCircle,
  ScanBarcode,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Product, ScanLogEntry } from '../types/billing';
import {
  CameraScannerError,
  LiveCameraSession,
  startLiveBarcodeCamera,
  triggerScanFeedback,
} from '../utils/barcodeScannerEngine';
import { formatCompactPrice, parseScanInput } from '../utils/billing';
import { playWarningTone } from '../utils/soundCues';

interface ScanBillingViewProps {
  products: Product[];
  soundEnabled?: boolean;
  onAddProduct: (product: Product, qty?: number) => void;
  onAddUnknownBarcodeProduct?: (barcode: string) => void;
}

export const ScanBillingView: React.FC<ScanBillingViewProps> = ({
  products,
  soundEnabled = true,
  onAddProduct,
  onAddUnknownBarcodeProduct,
}) => {
  const [scanInput, setScanInput] = useState('');
  const [multiplier, setMultiplier] = useState<number>(1);
  const [beepEnabled, setBeepEnabled] = useState<boolean>(true);
  const [scanPulse, setScanPulse] = useState<boolean>(false);
  const [scanLog, setScanLog] = useState<ScanLogEntry[]>([]);
  const [lastScannedProduct, setLastScannedProduct] = useState<Product | null>(null);
  const [unknownBarcodePrompt, setUnknownBarcodePrompt] = useState<string | null>(null);

  // Live rear-camera scanner state
  const [liveCameraStatus, setLiveCameraStatus] = useState<'idle' | 'starting' | 'active' | 'error'>('idle');
  const [cameraEngineLabel, setCameraEngineLabel] = useState<string>('');
  const [cameraError, setCameraError] = useState<CameraScannerError | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [focusSupported, setFocusSupported] = useState(false);
  const [focusRing, setFocusRing] = useState<{ x: number; y: number } | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const sessionRef = useRef<LiveCameraSession | null>(null);
  const lastUsbScanRef = useRef<{ code: string; at: number } | null>(null);
  const multiplierRef = useRef<number>(multiplier);
  const beepRef = useRef<boolean>(beepEnabled);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const productsRef = useRef<Product[]>(products);
  const onAddProductRef = useRef(onAddProduct);

  multiplierRef.current = multiplier;
  beepRef.current = beepEnabled && soundEnabled;
  soundEnabledRef.current = soundEnabled;
  productsRef.current = products;
  onAddProductRef.current = onAddProduct;

  const stopLiveCamera = useCallback(() => {
    if (sessionRef.current) {
      sessionRef.current.stop();
      sessionRef.current = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
    setFocusSupported(false);
    setLiveCameraStatus('idle');
    setCameraEngineLabel('');
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
    return () => {
      stopLiveCamera();
    };
  }, [stopLiveCamera]);

  const processDetectedCode = useCallback(
    (rawValue: string, source: 'usb' | 'camera' | 'demo') => {
      const trimmed = rawValue.trim();
      if (!trimmed) return;

      // USB keyboard-wedge debounce (camera already has 1.5s dedup in BarcodeScanLoopController)
      if (source === 'usb') {
        const nowMs = Date.now();
        if (
          lastUsbScanRef.current &&
          lastUsbScanRef.current.code === trimmed &&
          nowMs - lastUsbScanRef.current.at < 450
        ) {
          setScanInput('');
          return;
        }
        lastUsbScanRef.current = { code: trimmed, at: nowMs };
      }

      const activeMultiplier = multiplierRef.current;
      const effectiveRaw =
        activeMultiplier > 1 && !/^\d+\s*[*xX]/.test(trimmed)
          ? `${activeMultiplier}*${trimmed}`
          : trimmed;

      const parsed = parseScanInput(effectiveRaw, productsRef.current);
      const now = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      if (parsed.matched && parsed.product) {
        onAddProductRef.current(parsed.product, parsed.qty);
        setLastScannedProduct(parsed.product);
        setUnknownBarcodePrompt(null);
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
        triggerScanFeedback({ beep: beepRef.current, success: true, vibrate: true });
        setScanPulse(true);
        window.setTimeout(() => setScanPulse(false), 260);
      } else {
        setUnknownBarcodePrompt(trimmed.replace(/^\d+\*/, '').trim() || trimmed);
        setScanLog((prev) => [
          {
            id: `${Date.now()}-${Math.random()}`,
            timestamp: now,
            rawCode: effectiveRaw,
            status: 'not_found',
          },
          ...prev.slice(0, 14),
        ]);
        triggerScanFeedback({ beep: beepRef.current, success: false, vibrate: true });
        playWarningTone(soundEnabledRef.current);
      }

      setScanInput('');
      setMultiplier(1);
      if (source === 'usb') {
        inputRef.current?.focus();
      }
    },
    [],
  );

  const startLiveCamera = async () => {
    stopLiveCamera();
    setCameraError(null);
    setLiveCameraStatus('starting');

    if (!videoRef.current) {
      setLiveCameraStatus('error');
      return;
    }

    try {
      const session = await startLiveBarcodeCamera({
        videoElement: videoRef.current,
        dedupMs: 1500,
        throttleMs: 150,
        onDetected: (code) => {
          processDetectedCode(code, 'camera');
        },
      });
      sessionRef.current = session;
      setTorchSupported(session.torchSupported);
      setFocusSupported(session.focusSupported);
      setCameraEngineLabel(
        session.engine === 'native-barcode-detector' ? 'Native BarcodeDetector' : 'ZXing Engine',
      );
      setLiveCameraStatus('active');
    } catch (err) {
      const camErr =
        err && typeof err === 'object' && 'code' in err && 'message' in err
          ? (err as CameraScannerError)
          : { code: 'UNKNOWN' as const, message: 'Unable to start camera scanner.' };
      setCameraError(camErr);
      setLiveCameraStatus('error');
      playWarningTone(soundEnabledRef.current);
    }
  };

  const handleToggleTorch = async () => {
    if (!sessionRef.current || !torchSupported) return;
    const next = !torchOn;
    const ok = await sessionRef.current.setTorch(next);
    if (ok) setTorchOn(next);
  };

  const handleViewfinderTap = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (liveCameraStatus !== 'active' || !sessionRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xNorm = (e.clientX - rect.left) / Math.max(1, rect.width);
    const yNorm = (e.clientY - rect.top) / Math.max(1, rect.height);
    setFocusRing({ x: xNorm * 100, y: yNorm * 100 });
    window.setTimeout(() => setFocusRing(null), 650);
    await sessionRef.current.tapToFocus(xNorm, yNorm);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    processDetectedCode(scanInput, 'usb');
  };

  return (
    <div
      data-testid="scan-billing-view"
      className="h-full min-h-0 overflow-hidden grid grid-cols-1 xl:grid-cols-12 gap-2.5 items-stretch"
    >
      {/* Left: Barcode Input + Real Rear Camera Scanner + Demo Triggers */}
      <div className="xl:col-span-7 min-h-0 flex flex-col gap-2.5 overflow-y-auto ks-scroll-y pr-0.5">
        <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-3.5">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 truncate">
                Barcode &amp; QR Scanner / பார்கோடு ஸ்கேனர்
              </h2>
              <p className="hidden sm:block text-xs text-slate-500 mt-0.5">
                USB wedge &amp; live camera · Prefix qty <span className="font-mono text-slate-700">3*8901002</span>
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
                data-testid="scan-billing-camera-toggle"
                onClick={() => {
                  if (liveCameraStatus === 'active' || liveCameraStatus === 'starting') {
                    stopLiveCamera();
                  } else {
                    void startLiveCamera();
                  }
                }}
                className={`h-8 px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                  liveCameraStatus === 'active'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                    : 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
                }`}
              >
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {liveCameraStatus === 'active'
                    ? 'Stop Camera'
                    : liveCameraStatus === 'starting'
                      ? 'Starting...'
                      : 'Start Camera'}
                </span>
              </button>
            </div>
          </div>

          {/* USB Keyboard-Wedge Scanner Input Form */}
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
                data-testid="scan-billing-usb-input"
                type="text"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="Scan barcode with USB scanner or type code..."
                autoComplete="off"
                className="w-full h-11 pl-10 pr-3 rounded-lg border-2 border-blue-600/70 bg-white font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              data-testid="scan-billing-submit-btn"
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
                  data-testid={`scan-qty-x${mult}`}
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

          {/* Unknown Barcode Prompt ("Not found - add product?") */}
          {unknownBarcodePrompt && (
            <div
              data-testid="scan-unknown-product-banner"
              className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 flex flex-wrap items-center justify-between gap-2"
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-xs">
                  <div className="font-bold text-amber-950">
                    Not found — add product? / பொருள் இல்லை
                  </div>
                  <div className="text-amber-900 font-mono text-[11px]">
                    Barcode &ldquo;{unknownBarcodePrompt}&rdquo; is not in your catalog (never
                    auto-created).
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {onAddUnknownBarcodeProduct && (
                  <button
                    type="button"
                    data-testid="scan-add-unknown-product-btn"
                    onClick={() => {
                      stopLiveCamera();
                      onAddUnknownBarcodeProduct(unknownBarcodePrompt);
                    }}
                    className="h-8 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <PlusCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add Product</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setUnknownBarcodePrompt(null)}
                  className="h-8 px-2.5 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-amber-900 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Live Camera Viewfinder + Demo Test Barcodes */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          {cameraError && (
            <div
              data-testid="scan-camera-error"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="font-bold">Camera Unavailable ({cameraError.code})</div>
                <p className="mt-0.5">{cameraError.message}</p>
              </div>
            </div>
          )}

          <div
            onClick={handleViewfinderTap}
            className={`relative rounded-xl bg-slate-950 h-44 sm:h-52 overflow-hidden flex flex-col items-center justify-center border transition-colors ${
              scanPulse ? 'border-emerald-400' : 'border-slate-800'
            } ${liveCameraStatus === 'active' ? 'cursor-crosshair' : ''}`}
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`absolute inset-0 w-full h-full object-cover ${
                liveCameraStatus === 'active' ? 'opacity-90' : 'opacity-0 pointer-events-none'
              }`}
            />

            {/* Top Camera Overlay Controls: Torch + Engine Label */}
            {liveCameraStatus === 'active' && (
              <div className="absolute top-2 left-2 right-2 z-20 flex items-center justify-between gap-2">
                <span className="rounded-md bg-slate-900/80 px-2 py-1 text-[10px] font-mono font-semibold text-emerald-300">
                  LIVE · {cameraEngineLabel} · 1.5s dedup
                </span>
                <div className="flex items-center gap-1.5">
                  {focusSupported && (
                    <span className="rounded-md bg-slate-900/80 px-2 py-1 text-[10px] text-slate-200 inline-flex items-center gap-1">
                      <Focus className="w-3 h-3" aria-hidden="true" />
                      Tap to focus
                    </span>
                  )}
                  {torchSupported && (
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        void handleToggleTorch();
                      }}
                      className={`h-7 px-2 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                        torchOn
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-slate-900/80 text-white hover:bg-slate-800'
                      }`}
                    >
                      <Flashlight className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{torchOn ? 'Torch On' : 'Torch'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Tap-to-focus visual ring */}
            {focusRing && (
              <span
                className="pointer-events-none absolute z-20 w-10 h-10 -ml-5 -mt-5 rounded-full border-2 border-amber-400 animate-ping"
                style={{ left: `${focusRing.x}%`, top: `${focusRing.y}%` }}
              />
            )}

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
                ? 'Barcode captured — added to bill (1.5s duplicate guard)'
                : liveCameraStatus === 'active'
                  ? 'Point rear camera at EAN-13, EAN-8, UPC-A, Code 128, or QR'
                  : 'Tap "Start Camera" for live rear-camera scanning or use USB scanner above'}
            </p>
          </div>

          {/* Demo Test Barcodes (Clearly labelled Demo) */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-bold text-slate-800">
                Demo Barcodes (Simulated Test Triggers)
              </h3>
              <span className="text-[11px] text-slate-500">Demo · Tap to test scan flow</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {products
                .filter((p) => p.barcode)
                .slice(0, 5)
                .map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => processDetectedCode(p.barcode, 'demo')}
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
              <button
                type="button"
                data-testid="demo-scan-unknown-billing"
                onClick={() => processDetectedCode('8909988177665', 'demo')}
                className="p-2.5 rounded-lg border border-amber-300 bg-amber-50/70 hover:bg-amber-100 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-[11px] font-bold text-amber-900">
                    8909988177665
                  </span>
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                </div>
                <div className="text-xs font-semibold text-amber-950 truncate mt-1">
                  Demo: Unknown Code
                </div>
                <div className="text-[11px] text-amber-800 mt-0.5">
                  Tests &ldquo;Not found&rdquo; flow
                </div>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right: Live Scan Activity Feed */}
      <div className="xl:col-span-5 min-h-0 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
        <div className="shrink-0 px-3.5 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
          <h2 className="text-xs font-bold text-slate-800">Live Scan Log / ஸ்கேன் பதிவு</h2>
          <span className="font-mono tabular-nums text-[11px] text-slate-500">
            {scanLog.length} scans
          </span>
        </div>

        {scanLog.length === 0 ? (
          <div className="p-6 text-center flex-1 flex flex-col items-center justify-center">
            <ScanBarcode className="w-7 h-7 text-slate-300 mb-2" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-700">Waiting for first scan</p>
          </div>
        ) : (
          <div className="flex-1 min-h-0 divide-y divide-slate-100 overflow-y-auto ks-scroll-y">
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
                        : `Not found: ${entry.rawCode}`}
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
