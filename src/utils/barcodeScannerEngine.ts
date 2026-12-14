/**
 * Real Camera Barcode Scanner Engine:
 * - Uses browser native BarcodeDetector API when available
 * - Falls back dynamically to @zxing/browser (zero upfront bundle overhead)
 * - Supported formats: EAN-13, EAN-8, UPC-A, Code 128, QR
 * - Throttled continuous scan loop + 1.5s same-code deduplication
 * - Rear camera (facingMode: 'environment'), torch toggle, tap-to-focus, beep + vibrate
 * - Clean error classification: permission denied, no camera, non-HTTPS insecure context
 */

export const SUPPORTED_BARCODE_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'code_128',
  'qr_code',
] as const;

export type SupportedBarcodeFormat = (typeof SUPPORTED_BARCODE_FORMATS)[number];

export type CameraScannerErrorCode =
  | 'INSECURE_CONTEXT'
  | 'UNSUPPORTED_BROWSER'
  | 'PERMISSION_DENIED'
  | 'NO_CAMERA'
  | 'CAMERA_IN_USE'
  | 'UNKNOWN';

export interface CameraScannerError {
  code: CameraScannerErrorCode;
  message: string;
}

export interface DetectedBarcode {
  rawValue: string;
  format?: string;
}

export interface BarcodeFrameDetector {
  readonly engine: 'native-barcode-detector' | 'zxing-browser';
  detect(video: HTMLVideoElement): Promise<DetectedBarcode | null>;
  dispose(): void;
}

export function classifyCameraError(
  err: unknown,
  isSecureContext: boolean = typeof window !== 'undefined' ? window.isSecureContext : true,
  hasMediaDevices: boolean = typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia),
): CameraScannerError {
  if (!isSecureContext) {
    return {
      code: 'INSECURE_CONTEXT',
      message:
        'Camera barcode scanning requires HTTPS (or localhost). Open KS Billing over HTTPS, or use a USB barcode scanner.',
    };
  }
  if (!hasMediaDevices) {
    return {
      code: 'UNSUPPORTED_BROWSER',
      message:
        'This browser does not support camera access. Use Chrome/Edge/Safari on HTTPS or connect a USB barcode scanner.',
    };
  }

  const name =
    err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : '';
  const msg =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message)
      : '';

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    /permission|denied/i.test(msg)
  ) {
    return {
      code: 'PERMISSION_DENIED',
      message:
        'Camera permission was denied. Allow camera access in your browser site settings and try again, or use a USB scanner.',
    };
  }
  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    /no camera|not found|requested device/i.test(msg)
  ) {
    return {
      code: 'NO_CAMERA',
      message:
        'No camera was detected on this device. Connect a webcam or use the USB keyboard-wedge barcode scanner.',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      code: 'CAMERA_IN_USE',
      message:
        'Camera is currently being used by another app or tab. Close the other camera app and retry.',
    };
  }
  return {
    code: 'UNKNOWN',
    message: msg || 'Unable to start camera scanner. Use USB barcode scanner as fallback.',
  };
}

/**
 * Pure, deterministic scan-loop controller for unit testing & production use:
 * - Throttles frame decoding to `throttleMs` (default 140ms)
 * - Suppresses identical barcode reads within `dedupMs` (default 1500ms)
 * - Guarantees clean stop/dispose
 */
export class BarcodeScanLoopController {
  private readonly throttleMs: number;
  private readonly dedupMs: number;
  private readonly nowFn: () => number;
  private lastDecodeAt = 0;
  private lastAcceptedCode = '';
  private lastAcceptedAt = 0;
  private inFlight = false;
  private stopped = false;

  constructor(options?: {
    throttleMs?: number;
    dedupMs?: number;
    now?: () => number;
  }) {
    this.throttleMs = options?.throttleMs ?? 140;
    this.dedupMs = options?.dedupMs ?? 1500;
    this.nowFn = options?.now ?? (() => Date.now());
  }

  stop(): void {
    this.stopped = true;
  }

  isStopped(): boolean {
    return this.stopped;
  }

  resetDedup(): void {
    this.lastAcceptedCode = '';
    this.lastAcceptedAt = 0;
  }

  /**
   * Executes one throttled scan tick. Returns accepted barcode string or null if throttled/duplicate/empty.
   */
  async tick(
    detectFn: () => Promise<DetectedBarcode | null>,
    onAccepted?: (code: string, format?: string) => void,
  ): Promise<string | null> {
    if (this.stopped || this.inFlight) return null;
    const now = this.nowFn();
    if (this.lastDecodeAt > 0 && now - this.lastDecodeAt < this.throttleMs) {
      return null;
    }

    this.lastDecodeAt = now;
    this.inFlight = true;
    try {
      const detected = await detectFn();
      if (this.stopped || !detected) return null;
      const code = detected.rawValue.trim();
      if (!code) return null;

      const acceptedNow = this.nowFn();
      if (
        this.lastAcceptedCode === code &&
        acceptedNow - this.lastAcceptedAt < this.dedupMs
      ) {
        return null;
      }

      this.lastAcceptedCode = code;
      this.lastAcceptedAt = acceptedNow;
      onAccepted?.(code, detected.format);
      return code;
    } catch {
      return null;
    } finally {
      this.inFlight = false;
    }
  }
}

export function triggerScanFeedback(options?: { beep?: boolean; success?: boolean; vibrate?: boolean }): void {
  const success = options?.success ?? true;
  if (options?.vibrate !== false && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(success ? 60 : [80, 40, 80]);
    } catch {
      // Ignore vibration restrictions
    }
  }
  if (options?.beep !== false && typeof window !== 'undefined') {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = success ? 1420 : 340;
      gain.gain.value = 0.06;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + (success ? 0.08 : 0.16));
    } catch {
      // Ignore AudioContext autoplay restrictions
    }
  }
}

interface NativeBarcodeDetectorCtor {
  new (options?: { formats?: string[] }): {
    detect(source: HTMLVideoElement): Promise<{ rawValue: string; format?: string }[]>;
  };
  getSupportedFormats?: () => Promise<string[]>;
}

/**
 * Creates a frame detector: native BarcodeDetector when available, otherwise dynamically imports @zxing/browser.
 */
export async function createBarcodeFrameDetector(): Promise<BarcodeFrameDetector> {
  const nativeCtor =
    typeof window !== 'undefined'
      ? (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor }).BarcodeDetector
      : undefined;

  if (nativeCtor) {
    try {
      let formats: string[] = [...SUPPORTED_BARCODE_FORMATS];
      if (typeof nativeCtor.getSupportedFormats === 'function') {
        const supported = await nativeCtor.getSupportedFormats();
        const overlap = formats.filter((f) => supported.includes(f));
        if (overlap.length > 0) formats = overlap;
      }
      const detector = new nativeCtor({ formats });
      return {
        engine: 'native-barcode-detector',
        async detect(video: HTMLVideoElement): Promise<DetectedBarcode | null> {
          if (video.readyState < 2 || video.videoWidth === 0) return null;
          const results = await detector.detect(video);
          if (!results || results.length === 0) return null;
          const first = results[0];
          return first?.rawValue ? { rawValue: first.rawValue, format: first.format } : null;
        },
        dispose() {
          // Native detector requires no explicit disposal
        },
      };
    } catch {
      // Fall through to @zxing/browser
    }
  }

  // Dynamic import fallback: @zxing/browser + @zxing/library
  const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
    import('@zxing/browser'),
    import('@zxing/library'),
  ]);

  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.CODE_128,
    BarcodeFormat.QR_CODE,
  ]);
  const reader = new BrowserMultiFormatReader(hints);
  const canvas = document.createElement('canvas');

  return {
    engine: 'zxing-browser',
    async detect(video: HTMLVideoElement): Promise<DetectedBarcode | null> {
      if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
        return null;
      }
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      try {
        const result = reader.decodeFromCanvas(canvas);
        const rawValue = result?.getText?.() || '';
        return rawValue
          ? { rawValue, format: String(result.getBarcodeFormat?.() ?? 'zxing') }
          : null;
      } catch {
        // NotFoundException on frames without a barcode is normal
        return null;
      }
    },
    dispose() {
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

export interface LiveCameraSession {
  engine: BarcodeFrameDetector['engine'];
  torchSupported: boolean;
  focusSupported: boolean;
  setTorch(enabled: boolean): Promise<boolean>;
  tapToFocus(xNorm: number, yNorm: number): Promise<boolean>;
  stop(): void;
}

/**
 * Starts rear camera stream, attaches to <video>, runs throttled continuous detection with 1.5s dedup,
 * and returns controls for torch, tap-to-focus, and guaranteed clean teardown.
 */
export async function startLiveBarcodeCamera(params: {
  videoElement: HTMLVideoElement;
  onDetected: (code: string, format?: string) => void;
  dedupMs?: number;
  throttleMs?: number;
}): Promise<LiveCameraSession> {
  const secure = typeof window !== 'undefined' ? window.isSecureContext : true;
  const hasDevices =
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

  if (!secure || !hasDevices) {
    throw classifyCameraError(null, secure, hasDevices);
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    });
  } catch (err) {
    throw classifyCameraError(err, secure, hasDevices);
  }

  const videoTrack = stream.getVideoTracks()[0];
  const caps = (
    videoTrack && typeof videoTrack.getCapabilities === 'function'
      ? videoTrack.getCapabilities()
      : {}
  ) as Record<string, unknown>;

  const torchSupported = Boolean(caps.torch);
  const focusModes = Array.isArray(caps.focusMode) ? (caps.focusMode as string[]) : [];
  const focusSupported =
    focusModes.includes('single-shot') || focusModes.includes('continuous') || Boolean(caps.pointsOfInterest);

  const detector = await createBarcodeFrameDetector();
  const loop = new BarcodeScanLoopController({
    throttleMs: params.throttleMs ?? 150,
    dedupMs: params.dedupMs ?? 1500,
  });

  params.videoElement.srcObject = stream;
  params.videoElement.setAttribute('playsinline', 'true');
  params.videoElement.muted = true;
  await params.videoElement.play().catch(() => {});

  let rafId: number | null = null;
  const schedule = () => {
    if (loop.isStopped()) return;
    rafId = window.requestAnimationFrame(() => {
      void loop
        .tick(() => detector.detect(params.videoElement), params.onDetected)
        .finally(schedule);
    });
  };
  schedule();

  return {
    engine: detector.engine,
    torchSupported,
    focusSupported,
    async setTorch(enabled: boolean): Promise<boolean> {
      if (!videoTrack || !torchSupported) return false;
      try {
        await videoTrack.applyConstraints({
          advanced: [{ torch: enabled } as MediaTrackConstraintSet],
        });
        return true;
      } catch {
        return false;
      }
    },
    async tapToFocus(xNorm: number, yNorm: number): Promise<boolean> {
      if (!videoTrack || !focusSupported) return false;
      try {
        const constraint: Record<string, unknown> = {};
        if (caps.pointsOfInterest) {
          constraint.pointsOfInterest = [{ x: Math.max(0, Math.min(1, xNorm)), y: Math.max(0, Math.min(1, yNorm)) }];
        }
        if (focusModes.includes('single-shot')) {
          constraint.focusMode = 'single-shot';
        } else if (focusModes.includes('continuous')) {
          constraint.focusMode = 'continuous';
        }
        await videoTrack.applyConstraints({
          advanced: [constraint as MediaTrackConstraintSet],
        });
        return true;
      } catch {
        return false;
      }
    },
    stop() {
      loop.stop();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      detector.dispose();
      stream.getTracks().forEach((t) => t.stop());
      if (params.videoElement.srcObject === stream) {
        params.videoElement.srcObject = null;
      }
    },
  };
}
