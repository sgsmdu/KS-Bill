import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Flashlight,
  Focus,
  Keyboard,
  PlusCircle,
  ScanBarcode,
  VideoOff,
  X,
} from 'lucide-react';
import { ManagedProduct } from '../../types/inventory';
import {
  CameraScannerError,
  LiveCameraSession,
  startLiveBarcodeCamera,
  triggerScanFeedback,
} from '../../utils/barcodeScannerEngine';
import { formatCompactPrice } from '../../utils/billing';
import { ProductAvatar } from './ProductAvatar';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  products: ManagedProduct[];
  initialTab?: 'usb' | 'camera';
  onOpenAddWithBarcode: (barcode: string) => void;
  onSelectExistingProduct?: (product: ManagedProduct) => void;
  onDetectedCode?: (barcode: string) => void;
  onClose: () => void;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  products,
  initialTab = 'usb',
  onOpenAddWithBarcode,
  onSelectExistingProduct,
  onDetectedCode,
  onClose,
}) => {
  const [scanTab, setScanTab] = useState<'usb' | 'camera'>(initialTab);
  const [usbInput, setUsbInput] = useState('');
  const [lastCode, setLastCode] = useState<string | null>(null);
  const [matchedProduct, setMatchedProduct] = useState<ManagedProduct | null>(null);
  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null);
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'requesting' | 'active' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<CameraScannerError | null>(null);
  const [engineLabel, setEngineLabel] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [focusSupported, setFocusSupported] = useState(false);
  const [focusRing, setFocusRing] = useState<{ x: number; y: number } | null>(null);

  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const sessionRef = useRef<LiveCameraSession | null>(null);
  const productsRef = useRef(products);
  const onDetectedCodeRef = useRef(onDetectedCode);

  productsRef.current = products;
  onDetectedCodeRef.current = onDetectedCode;

  const stopCamera = useCallback(() => {
    if (sessionRef.current) {
      sessionRef.current.stop();
      sessionRef.current = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
    setFocusSupported(false);
    setEngineLabel('');
    setCameraStatus('idle');
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }
    setScanTab(initialTab);
    setUsbInput('');
    setLastCode(null);
    setMatchedProduct(null);
    setUnknownBarcode(null);
    setCameraError(null);
    setCameraStatus('idle');
    window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => stopCamera();
  }, [isOpen, initialTab, stopCamera]);

  const processBarcode = useCallback(
    (raw: string, fromCamera = false) => {
      const clean = raw.trim();
      if (!clean) return;

      if (!fromCamera) {
        const now = Date.now();
        if (lastScanRef.current.code === clean && now - lastScanRef.current.at < 450) {
          return;
        }
        lastScanRef.current = { code: clean, at: now };
      }

      setLastCode(clean);

      // Direct callback mode (e.g. scanning barcode straight into Purchase Bill Entry)
      if (onDetectedCodeRef.current) {
        triggerScanFeedback({ beep: true, success: true, vibrate: true });
        stopCamera();
        onDetectedCodeRef.current(clean);
        onClose();
        return;
      }

      const found = productsRef.current.find(
        (p) =>
          p.barcode.toLowerCase() === clean.toLowerCase() ||
          p.sku.toLowerCase() === clean.toLowerCase(),
      );

      if (found) {
        setMatchedProduct(found);
        setUnknownBarcode(null);
        triggerScanFeedback({ beep: true, success: true, vibrate: true });
      } else {
        setMatchedProduct(null);
        setUnknownBarcode(clean);
        triggerScanFeedback({ beep: true, success: false, vibrate: true });
      }
      setUsbInput('');
    },
    [onClose, stopCamera],
  );

  if (!isOpen) return null;

  const handleStartCamera = async () => {
    stopCamera();
    setCameraError(null);
    setCameraStatus('requesting');

    if (!videoRef.current) {
      setCameraStatus('error');
      return;
    }

    try {
      const session = await startLiveBarcodeCamera({
        videoElement: videoRef.current,
        dedupMs: 1500,
        throttleMs: 150,
        onDetected: (code) => {
          processBarcode(code, true);
        },
      });
      sessionRef.current = session;
      setTorchSupported(session.torchSupported);
      setFocusSupported(session.focusSupported);
      setEngineLabel(
        session.engine === 'native-barcode-detector' ? 'Native BarcodeDetector' : 'ZXing Engine',
      );
      setCameraStatus('active');
    } catch (err) {
      const camErr =
        err && typeof err === 'object' && 'code' in err && 'message' in err
          ? (err as CameraScannerError)
          : { code: 'UNKNOWN' as const, message: 'Unable to start camera scanner.' };
      setCameraError(camErr);
      setCameraStatus('error');
    }
  };

  const handleToggleTorch = async () => {
    if (!sessionRef.current || !torchSupported) return;
    const next = !torchOn;
    const ok = await sessionRef.current.setTorch(next);
    if (ok) setTorchOn(next);
  };

  const handleTapFocus = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (cameraStatus !== 'active' || !sessionRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xNorm = (e.clientX - rect.left) / Math.max(1, rect.width);
    const yNorm = (e.clientY - rect.top) / Math.max(1, rect.height);
    setFocusRing({ x: xNorm * 100, y: yNorm * 100 });
    window.setTimeout(() => setFocusRing(null), 650);
    await sessionRef.current.tapToFocus(xNorm, yNorm);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="barcode-scanner-title"
      data-testid="barcode-scanner-modal"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <h2 id="barcode-scanner-title" className="text-sm sm:text-base font-bold text-slate-900">
              Barcode Scanner — USB &amp; Camera / பார்கோடு ஸ்கேனர்
            </h2>
            <p className="text-[11px] text-slate-500">
              Supports EAN-13, EAN-8, UPC-A, Code 128, QR. Unknown codes prefill Add Product (never auto-created).
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Close barcode scanner"
            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Method Switcher */}
        <div className="px-4 sm:px-5 pt-3">
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200">
            <button
              type="button"
              data-testid="scanner-tab-usb"
              onClick={() => {
                stopCamera();
                setScanTab('usb');
                window.setTimeout(() => inputRef.current?.focus(), 40);
              }}
              className={`h-9 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                scanTab === 'usb'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5" aria-hidden="true" />
              <span>USB Scanner (PC)</span>
            </button>
            <button
              type="button"
              data-testid="scanner-tab-camera"
              onClick={() => setScanTab('camera')}
              className={`h-9 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                scanTab === 'camera'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Live Rear Camera</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto ks-scroll-y space-y-4">
          {scanTab === 'usb' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                processBarcode(usbInput, false);
              }}
              className="space-y-3"
            >
              <label
                htmlFor="usb-scanner-input"
                className="block text-xs font-semibold text-slate-700"
              >
                USB Keyboard-Wedge Input (auto-focused)
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <ScanBarcode
                    className="w-4 h-4 text-blue-700 absolute left-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    ref={inputRef}
                    id="usb-scanner-input"
                    data-testid="usb-scanner-input"
                    type="text"
                    value={usbInput}
                    onChange={(e) => setUsbInput(e.target.value)}
                    placeholder="Scan barcode with USB gun or type..."
                    autoComplete="off"
                    className="w-full h-10 pl-9 pr-3 rounded-lg border-2 border-blue-600/70 font-mono text-xs sm:text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  data-testid="usb-scanner-submit"
                  className="h-10 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold shrink-0 cursor-pointer"
                >
                  Lookup
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                USB scanners act as keyboard input and press Enter automatically.
              </p>
            </form>
          ) : (
            <div className="space-y-3">
              {cameraError && (
                <div
                  data-testid="modal-camera-error"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-900 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <div className="font-bold">Camera Error ({cameraError.code})</div>
                    <p className="mt-0.5">{cameraError.message}</p>
                  </div>
                </div>
              )}

              <div
                onClick={handleTapFocus}
                className="relative rounded-xl bg-slate-950 h-52 overflow-hidden flex flex-col items-center justify-center border border-slate-800 text-center px-4"
              >
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`absolute inset-0 w-full h-full object-cover ${
                    cameraStatus === 'active' ? 'opacity-90' : 'opacity-0 pointer-events-none'
                  }`}
                />

                {cameraStatus === 'active' && (
                  <div className="absolute top-2 left-2 right-2 z-20 flex items-center justify-between gap-2">
                    <span className="rounded-md bg-slate-900/80 px-2 py-1 text-[10px] font-mono font-semibold text-emerald-300">
                      LIVE · {engineLabel}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {focusSupported && (
                        <span className="rounded-md bg-slate-900/80 px-2 py-1 text-[10px] text-slate-200 inline-flex items-center gap-1">
                          <Focus className="w-3 h-3" aria-hidden="true" />
                          Tap focus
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
                            torchOn ? 'bg-amber-400 text-slate-950' : 'bg-slate-900/80 text-white'
                          }`}
                        >
                          <Flashlight className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{torchOn ? 'On' : 'Torch'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          stopCamera();
                        }}
                        className="h-7 px-2 rounded-md bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Stop
                      </button>
                    </div>
                  </div>
                )}

                {focusRing && (
                  <span
                    className="pointer-events-none absolute z-20 w-10 h-10 -ml-5 -mt-5 rounded-full border-2 border-amber-400 animate-ping"
                    style={{ left: `${focusRing.x}%`, top: `${focusRing.y}%` }}
                  />
                )}

                {cameraStatus !== 'active' && (
                  <div className="relative z-10 space-y-2">
                    <VideoOff className="w-7 h-7 text-slate-400 mx-auto" aria-hidden="true" />
                    <p className="text-xs text-slate-300 max-w-sm">
                      Tap Start Camera below to scan barcodes with your rear camera (BarcodeDetector / ZXing).
                    </p>
                    <button
                      type="button"
                      data-testid="start-camera-scan-btn"
                      onClick={() => void handleStartCamera()}
                      className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {cameraStatus === 'requesting' ? 'Starting Camera...' : 'Start Rear Camera'}
                      </span>
                    </button>
                  </div>
                )}

                {cameraStatus === 'active' && (
                  <div className="relative z-10 w-56 h-20 border-2 border-emerald-400/90 rounded-lg flex items-center justify-center">
                    <div className="w-full h-0.5 bg-red-500/80" />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Demo Test Triggers (Clearly labelled Demo) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-700">
                Demo Barcode Triggers (Simulated)
              </span>
              <span className="text-[10.5px] text-slate-500">Demo · Test existing &amp; unknown</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                data-testid="demo-scan-existing"
                onClick={() => processBarcode(products[0]?.barcode || '8901001', false)}
                className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-blue-50 hover:border-blue-300 font-mono text-[11px] font-semibold text-slate-800 cursor-pointer"
              >
                Demo Existing: {products[0]?.barcode || '8901001'}
              </button>
              <button
                type="button"
                data-testid="demo-scan-unknown"
                onClick={() => processBarcode('89099881', false)}
                className="h-8 px-2.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 font-mono text-[11px] font-semibold text-amber-900 cursor-pointer"
              >
                Demo Unknown: 89099881
              </button>
            </div>
          </div>

          {/* Scan Result Feedback */}
          {matchedProduct && (
            <div
              data-testid="scanner-matched-result"
              className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <ProductAvatar
                  image={matchedProduct.image}
                  shortcutCode={matchedProduct.shortcutCode}
                  name={matchedProduct.name}
                  size="md"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                    <span className="truncate">{matchedProduct.name}</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-600 mt-0.5">
                    Barcode: {matchedProduct.barcode} · Stock: {matchedProduct.stock}{' '}
                    {matchedProduct.unit} · {formatCompactPrice(matchedProduct.price)}
                  </div>
                </div>
              </div>
              {onSelectExistingProduct && (
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    onSelectExistingProduct(matchedProduct);
                    onClose();
                  }}
                  className="h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold shrink-0 cursor-pointer"
                >
                  Open Product
                </button>
              )}
            </div>
          )}

          {unknownBarcode && (
            <div
              data-testid="scanner-unknown-result"
              className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="text-xs font-bold text-amber-950">
                    Not found for barcode <span className="font-mono">{lastCode}</span>
                  </div>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    Open Add Product with this exact scanned barcode prefilled.
                  </p>
                </div>
              </div>
              <button
                type="button"
                data-testid="scanner-add-unknown-btn"
                onClick={() => {
                  stopCamera();
                  onOpenAddWithBarcode(unknownBarcode);
                }}
                className="h-9 px-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <PlusCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Product with Barcode</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
