import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ALLOWED_OCR_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export const MAX_OCR_PAGES = 10;
export const MAX_SINGLE_PAGE_BYTES = 5 * 1024 * 1024; // 5 MB decoded per page
export const MAX_TOTAL_OCR_BYTES = 12 * 1024 * 1024; // 12 MB decoded combined
export const MAX_VOICE_TRANSCRIPT_CHARS = 500;

export interface PlatformRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
}

export interface PlatformResponse {
  status: number;
  headers?: Record<string, string>;
  body: Record<string, unknown>;
}

export interface VerifiedAuthUser {
  uid: string;
  email?: string;
}

export type IdTokenVerifier = (idToken: string) => Promise<VerifiedAuthUser>;

export interface OcrPageInput {
  mimeType: string;
  base64Data: string;
  name: string;
  decodedBytes: number;
}

export interface RateLimitConfig {
  windowMs: number;
  ocrUserLimitPerWindow: number;
  ocrBusinessLimitPerWindow: number;
  voiceUserLimitPerWindow: number;
  voiceBusinessLimitPerWindow: number;
  ocrDailyUserPageQuota: number;
  ocrDailyBusinessPageQuota: number;
}

export const DEFAULT_RATE_LIMIT_CONFIG: RateLimitConfig = {
  windowMs: 60_000,
  ocrUserLimitPerWindow: Number(process.env.OCR_USER_RPM) || 12,
  ocrBusinessLimitPerWindow: Number(process.env.OCR_BUSINESS_RPM) || 30,
  voiceUserLimitPerWindow: Number(process.env.VOICE_USER_RPM) || 20,
  voiceBusinessLimitPerWindow: Number(process.env.VOICE_BUSINESS_RPM) || 50,
  ocrDailyUserPageQuota: Number(process.env.OCR_DAILY_USER_PAGE_QUOTA) || 50,
  ocrDailyBusinessPageQuota: Number(process.env.OCR_DAILY_BUSINESS_PAGE_QUOTA) || 150,
};

export interface QuotaCheckResult {
  allowed: boolean;
  code?: 'RATE_LIMIT_USER' | 'RATE_LIMIT_BUSINESS' | 'DAILY_QUOTA_USER' | 'DAILY_QUOTA_BUSINESS';
  message?: string;
  retryAfterSeconds?: number;
  limit?: number;
  remaining?: number;
  resetAt?: string;
  dailyUsed?: number;
  dailyLimit?: number;
}

export class SlidingWindowQuotaStore {
  private readonly requestBuckets = new Map<string, number[]>();
  private readonly dailyPageUsage = new Map<string, number>();

  private getUtcDateKey(nowMs: number): string {
    return new Date(nowMs).toISOString().slice(0, 10);
  }

  private getSecondsUntilNextUtcDay(nowMs: number): { seconds: number; resetAt: string } {
    const d = new Date(nowMs);
    const nextMidnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0);
    return {
      seconds: Math.max(1, Math.ceil((nextMidnight - nowMs) / 1000)),
      resetAt: new Date(nextMidnight).toISOString(),
    };
  }

  private checkSlidingBucket(
    key: string,
    limit: number,
    windowMs: number,
    nowMs: number,
  ): { ok: boolean; retryAfterSeconds: number; remaining: number; resetAt: string } {
    const cutoff = nowMs - windowMs;
    const prev = (this.requestBuckets.get(key) || []).filter((ts) => ts > cutoff);
    if (prev.length >= limit) {
      const oldest = prev[0] ?? nowMs;
      const retryAfterMs = Math.max(1000, oldest + windowMs - nowMs);
      this.requestBuckets.set(key, prev);
      return {
        ok: false,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
        remaining: 0,
        resetAt: new Date(oldest + windowMs).toISOString(),
      };
    }
    return {
      ok: true,
      retryAfterSeconds: 0,
      remaining: Math.max(0, limit - prev.length - 1),
      resetAt: new Date(nowMs + windowMs).toISOString(),
    };
  }

  private recordSlidingBucket(key: string, windowMs: number, nowMs: number): void {
    const cutoff = nowMs - windowMs;
    const prev = (this.requestBuckets.get(key) || []).filter((ts) => ts > cutoff);
    prev.push(nowMs);
    this.requestBuckets.set(key, prev);
  }

  consumeRateLimit(params: {
    endpoint: 'ocr' | 'voice';
    uid: string;
    businessId: string;
    pagesCount?: number;
    config: RateLimitConfig;
    nowMs?: number;
  }): QuotaCheckResult {
    const nowMs = params.nowMs ?? Date.now();
    const { endpoint, uid, businessId, config } = params;
    const userLimit =
      endpoint === 'ocr' ? config.ocrUserLimitPerWindow : config.voiceUserLimitPerWindow;
    const bizLimit =
      endpoint === 'ocr' ? config.ocrBusinessLimitPerWindow : config.voiceBusinessLimitPerWindow;

    const userBucketKey = `${endpoint}:u:${uid}`;
    const bizBucketKey = `${endpoint}:b:${businessId}`;

    const userCheck = this.checkSlidingBucket(userBucketKey, userLimit, config.windowMs, nowMs);
    if (!userCheck.ok) {
      return {
        allowed: false,
        code: 'RATE_LIMIT_USER',
        message: `Too many requests from your account (${userLimit}/min limit). Please retry in ${userCheck.retryAfterSeconds}s.`,
        retryAfterSeconds: userCheck.retryAfterSeconds,
        limit: userLimit,
        remaining: 0,
        resetAt: userCheck.resetAt,
      };
    }

    const bizCheck = this.checkSlidingBucket(bizBucketKey, bizLimit, config.windowMs, nowMs);
    if (!bizCheck.ok) {
      return {
        allowed: false,
        code: 'RATE_LIMIT_BUSINESS',
        message: `Business rate limit reached (${bizLimit}/min across counters). Please retry in ${bizCheck.retryAfterSeconds}s.`,
        retryAfterSeconds: bizCheck.retryAfterSeconds,
        limit: bizLimit,
        remaining: 0,
        resetAt: bizCheck.resetAt,
      };
    }

    // Daily page quota applies to OCR requests
    if (endpoint === 'ocr') {
      const pages = Math.max(1, params.pagesCount ?? 1);
      const dayKey = this.getUtcDateKey(nowMs);
      const userDayKey = `ocr-pages:u:${uid}:${dayKey}`;
      const bizDayKey = `ocr-pages:b:${businessId}:${dayKey}`;
      const userUsed = this.dailyPageUsage.get(userDayKey) ?? 0;
      const bizUsed = this.dailyPageUsage.get(bizDayKey) ?? 0;
      const { seconds, resetAt } = this.getSecondsUntilNextUtcDay(nowMs);

      if (userUsed + pages > config.ocrDailyUserPageQuota) {
        const remaining = Math.max(0, config.ocrDailyUserPageQuota - userUsed);
        return {
          allowed: false,
          code: 'DAILY_QUOTA_USER',
          message: `Daily OCR page limit reached for your account (${userUsed}/${config.ocrDailyUserPageQuota} pages used today; ${remaining} remaining). Switch to "Basic (offline)" OCR or try again after UTC midnight.`,
          retryAfterSeconds: seconds,
          limit: config.ocrDailyUserPageQuota,
          remaining,
          resetAt,
          dailyUsed: userUsed,
          dailyLimit: config.ocrDailyUserPageQuota,
        };
      }

      if (bizUsed + pages > config.ocrDailyBusinessPageQuota) {
        const remaining = Math.max(0, config.ocrDailyBusinessPageQuota - bizUsed);
        return {
          allowed: false,
          code: 'DAILY_QUOTA_BUSINESS',
          message: `Daily OCR page quota reached for this business (${bizUsed}/${config.ocrDailyBusinessPageQuota} pages used today; ${remaining} remaining). Use "Basic (offline)" OCR until quota resets.`,
          retryAfterSeconds: seconds,
          limit: config.ocrDailyBusinessPageQuota,
          remaining,
          resetAt,
          dailyUsed: bizUsed,
          dailyLimit: config.ocrDailyBusinessPageQuota,
        };
      }

      // Commit sliding-window hits and daily page counters atomically
      this.recordSlidingBucket(userBucketKey, config.windowMs, nowMs);
      this.recordSlidingBucket(bizBucketKey, config.windowMs, nowMs);
      this.dailyPageUsage.set(userDayKey, userUsed + pages);
      this.dailyPageUsage.set(bizDayKey, bizUsed + pages);

      return {
        allowed: true,
        remaining: Math.max(0, config.ocrDailyUserPageQuota - (userUsed + pages)),
        dailyUsed: userUsed + pages,
        dailyLimit: config.ocrDailyUserPageQuota,
        resetAt,
      };
    }

    this.recordSlidingBucket(userBucketKey, config.windowMs, nowMs);
    this.recordSlidingBucket(bizBucketKey, config.windowMs, nowMs);

    return {
      allowed: true,
      remaining: Math.min(userCheck.remaining, bizCheck.remaining),
      resetAt: userCheck.resetAt,
    };
  }
}

export interface GeminiGeneratorLike {
  generateContent(params: {
    model: string;
    contents: unknown;
    config?: Record<string, unknown>;
  }): Promise<{ text?: string }>;
}

export interface ApiHandlerDeps {
  verifyIdToken?: IdTokenVerifier;
  geminiClient?: GeminiGeneratorLike | null;
  quotaStore?: SlidingWindowQuotaStore;
  rateLimitConfig?: RateLimitConfig;
  now?: () => number;
}

const defaultQuotaStore = new SlidingWindowQuotaStore();

function readFirebaseProjectId(): string | undefined {
  if (process.env.FIREBASE_PROJECT_ID?.trim()) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  if (process.env.GCLOUD_PROJECT?.trim()) {
    return process.env.GCLOUD_PROJECT.trim();
  }
  try {
    const configPath = path.resolve(__dirname, '..', 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as { projectId?: string };
      if (parsed.projectId) return parsed.projectId;
    }
  } catch {
    // Ignore read errors and fall back to ADC project discovery
  }
  return undefined;
}

function getFirebaseAdminAuth() {
  const projectId = readFirebaseProjectId();
  const app = getApps().length
    ? getApp()
    : initializeApp(projectId ? { projectId } : undefined);
  return getAuth(app);
}

/**
 * Verifies a Firebase Auth ID token using firebase-admin.
 * Uses signature + expiry verification only (checkRevoked=false), requiring zero GCP IAM roles.
 */
export async function defaultVerifyFirebaseIdToken(idToken: string): Promise<VerifiedAuthUser> {
  const auth = getFirebaseAdminAuth();
  const decoded = await auth.verifyIdToken(idToken);
  return {
    uid: decoded.uid,
    email: decoded.email,
  };
}

function getDefaultGeminiClient(): GeminiGeneratorLike | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return {
    generateContent: (params) =>
      ai.models.generateContent(params as Parameters<typeof ai.models.generateContent>[0]),
  };
}

function getHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      return Array.isArray(v) ? v[0] : v;
    }
  }
  return undefined;
}

async function authenticateRequest(
  req: PlatformRequest,
  verifier: IdTokenVerifier,
): Promise<{ user: VerifiedAuthUser } | { response: PlatformResponse }> {
  const authHeader = getHeader(req.headers, 'authorization')?.trim() || '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return {
      response: {
        status: 401,
        body: {
          code: 'AUTH_REQUIRED',
          error:
            'Sign in with Google is required to use cloud AI OCR / Voice endpoints. Sign in above or switch to Basic (offline) mode.',
        },
      },
    };
  }

  const token = authHeader.slice(7).trim();
  if (!token || token.length < 20) {
    return {
      response: {
        status: 401,
        body: {
          code: 'AUTH_INVALID',
          error: 'Invalid Firebase Auth token. Please sign in again.',
        },
      },
    };
  }

  try {
    const user = await verifier(token);
    if (!user?.uid) {
      return {
        response: {
          status: 401,
          body: {
            code: 'AUTH_INVALID',
            error: 'Authentication token did not resolve to a valid user.',
          },
        },
      };
    }
    return { user };
  } catch {
    return {
      response: {
        status: 401,
        body: {
          code: 'AUTH_EXPIRED',
          error: 'Your Firebase sign-in session expired or is invalid. Please sign in again.',
        },
      },
    };
  }
}

function extractBusinessId(req: PlatformRequest): { businessId: string } | { error: string } {
  const fromHeader = getHeader(req.headers, 'x-business-id')?.trim();
  const fromBody =
    req.body && typeof req.body === 'object' && typeof (req.body as { businessId?: unknown }).businessId === 'string'
      ? (req.body as { businessId: string }).businessId.trim()
      : '';
  const businessId = fromHeader || fromBody;
  if (!businessId || !/^[a-zA-Z0-9._-]{2,80}$/.test(businessId)) {
    return { error: 'A valid businessId is required (X-Business-Id header or businessId field).' };
  }
  return { businessId };
}

function matchesMimeSignature(mimeType: string, bytes: Buffer): boolean {
  if (bytes.length < 4) return false;
  if (mimeType === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    );
  }
  if (mimeType === 'image/webp') {
    return (
      bytes.length >= 12 &&
      bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
      bytes.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'application/pdf') {
    return bytes.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  return false;
}

export function validateOcrPages(body: unknown): { pages: OcrPageInput[] } | { error: string } {
  if (!body || typeof body !== 'object') {
    return { error: 'Invalid request body.' };
  }
  const rawPages = (body as { pages?: unknown }).pages;
  if (!Array.isArray(rawPages) || rawPages.length === 0) {
    return { error: 'At least one invoice image or PDF page is required.' };
  }
  if (rawPages.length > MAX_OCR_PAGES) {
    return { error: `Maximum ${MAX_OCR_PAGES} pages allowed per OCR request.` };
  }

  let totalBytes = 0;
  const pages: OcrPageInput[] = [];

  for (let i = 0; i < rawPages.length; i++) {
    const p = rawPages[i] as Partial<OcrPageInput> | null;
    if (!p || typeof p !== 'object') {
      return { error: `Page ${i + 1} is invalid.` };
    }
    const mimeType = typeof p.mimeType === 'string' ? p.mimeType.trim().toLowerCase() : '';
    if (!ALLOWED_OCR_MIME_TYPES.has(mimeType)) {
      return {
        error: `Page ${i + 1} has unsupported MIME type "${mimeType}". Use JPEG, PNG, WebP, or PDF.`,
      };
    }
    const base64Data = typeof p.base64Data === 'string' ? p.base64Data.trim() : '';
    if (!base64Data || !/^[A-Za-z0-9+/=]+$/.test(base64Data)) {
      return { error: `Page ${i + 1} contains invalid base64 content.` };
    }

    const decoded = Buffer.from(base64Data, 'base64');
    if (decoded.length === 0) {
      return { error: `Page ${i + 1} is empty.` };
    }
    if (decoded.length > MAX_SINGLE_PAGE_BYTES) {
      return {
        error: `Page ${i + 1} exceeds the 5 MB per-page size limit. Please compress or lower resolution.`,
      };
    }
    if (!matchesMimeSignature(mimeType, decoded)) {
      return {
        error: `Page ${i + 1} file bytes do not match declared MIME type "${mimeType}".`,
      };
    }

    totalBytes += decoded.length;
    if (totalBytes > MAX_TOTAL_OCR_BYTES) {
      return {
        error:
          'Combined invoice files exceed the 12 MB total limit. Please compress or upload fewer pages.',
      };
    }

    pages.push({
      mimeType,
      base64Data,
      name: typeof p.name === 'string' ? p.name.slice(0, 120) : `page-${i + 1}`,
      decodedBytes: decoded.length,
    });
  }

  return { pages };
}

export const OCR_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    vendorName: { type: Type.STRING, description: 'Supplier / vendor business name on the invoice' },
    vendorNameConfidence: { type: Type.NUMBER, description: 'Confidence from 0 to 1' },
    vendorGstin: { type: Type.STRING, description: '15-character GSTIN if printed, else empty string' },
    vendorGstinConfidence: { type: Type.NUMBER, description: 'Confidence from 0 to 1' },
    vendorPhone: { type: Type.STRING, description: 'Vendor phone number if printed, else empty string' },
    billNumber: { type: Type.STRING, description: 'Supplier invoice or bill number' },
    billNumberConfidence: { type: Type.NUMBER, description: 'Confidence from 0 to 1' },
    billDate: { type: Type.STRING, description: 'Invoice date in YYYY-MM-DD format if visible' },
    billDateConfidence: { type: Type.NUMBER, description: 'Confidence from 0 to 1' },
    otherCharges: { type: Type.NUMBER, description: 'Freight, packing, or other extra charges in INR (0 if none)' },
    taxTotal: { type: Type.NUMBER, description: 'Printed total GST/tax amount in INR' },
    grandTotal: { type: Type.NUMBER, description: 'Printed final invoice grand total in INR' },
    grandTotalConfidence: { type: Type.NUMBER, description: 'Confidence from 0 to 1' },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: 'Item/product description' },
          nameConfidence: { type: Type.NUMBER, description: 'Confidence 0 to 1' },
          barcode: { type: Type.STRING, description: 'Printed barcode/EAN/SKU if present on invoice, else empty string' },
          hsnCode: { type: Type.STRING, description: 'HSN/SAC code if printed, else empty string' },
          qty: { type: Type.NUMBER, description: 'Quantity purchased' },
          qtyConfidence: { type: Type.NUMBER, description: 'Confidence 0 to 1' },
          unit: { type: Type.STRING, description: 'Unit such as Nos, kg, l, box, Pack, Set' },
          rate: { type: Type.NUMBER, description: 'Unit purchase rate in INR (preserve decimals)' },
          rateConfidence: { type: Type.NUMBER, description: 'Confidence 0 to 1' },
          discount: { type: Type.NUMBER, description: 'Discount value (amount in INR or 0)' },
          discountType: { type: Type.STRING, description: 'percent or amount' },
          gstRate: { type: Type.NUMBER, description: 'GST percentage e.g. 0, 5, 12, 18, 28' },
          gstRateConfidence: { type: Type.NUMBER, description: 'Confidence 0 to 1' },
          lineTotal: { type: Type.NUMBER, description: 'Printed line total in INR' },
          lineTotalConfidence: { type: Type.NUMBER, description: 'Confidence 0 to 1' },
        },
        required: ['name', 'qty', 'rate', 'gstRate', 'lineTotal'],
      },
    },
  },
  required: ['vendorName', 'billNumber', 'billDate', 'grandTotal', 'items'],
};

export const VOICE_FALLBACK_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          query: { type: Type.STRING, description: 'Product name/spec phrase spoken by the user' },
          quantity: { type: Type.NUMBER, description: 'Positive integer quantity, or 0 if not mentioned' },
        },
        required: ['query', 'quantity'],
      },
    },
  },
  required: ['items'],
};

/**
 * Platform-agnostic Health handler (usable directly in Cloud Functions, Cloud Run, or Express).
 */
export function handleHealth(deps?: ApiHandlerDeps): PlatformResponse {
  const ai = deps?.geminiClient !== undefined ? deps.geminiClient : getDefaultGeminiClient();
  return {
    status: 200,
    body: {
      ok: true,
      geminiConfigured: Boolean(ai),
      firebaseProjectId: readFirebaseProjectId() || null,
    },
  };
}

/**
 * Platform-agnostic POST /api/ocr/extract handler.
 * Deployable directly inside Firebase Cloud Functions v2 onRequest() or Cloud Run.
 */
export async function handleOcrExtract(
  req: PlatformRequest,
  deps?: ApiHandlerDeps,
): Promise<PlatformResponse> {
  const verifier = deps?.verifyIdToken ?? defaultVerifyFirebaseIdToken;
  const authResult = await authenticateRequest(req, verifier);
  if ('response' in authResult) {
    return authResult.response;
  }

  const bizResult = extractBusinessId(req);
  if ('error' in bizResult) {
    return { status: 400, body: { code: 'INVALID_BUSINESS', error: bizResult.error } };
  }

  const validated = validateOcrPages(req.body);
  if ('error' in validated) {
    return { status: 400, body: { code: 'INVALID_PAYLOAD', error: validated.error } };
  }

  const quotaStore = deps?.quotaStore ?? defaultQuotaStore;
  const rateLimitConfig = deps?.rateLimitConfig ?? DEFAULT_RATE_LIMIT_CONFIG;
  const nowMs = deps?.now ? deps.now() : Date.now();

  const quota = quotaStore.consumeRateLimit({
    endpoint: 'ocr',
    uid: authResult.user.uid,
    businessId: bizResult.businessId,
    pagesCount: validated.pages.length,
    config: rateLimitConfig,
    nowMs,
  });

  if (!quota.allowed) {
    return {
      status: 429,
      headers: {
        'Retry-After': String(quota.retryAfterSeconds ?? 60),
      },
      body: {
        code: quota.code,
        error: quota.message,
        retryAfterSeconds: quota.retryAfterSeconds,
        limit: quota.limit,
        remaining: quota.remaining,
        resetAt: quota.resetAt,
        dailyUsed: quota.dailyUsed,
        dailyLimit: quota.dailyLimit,
      },
    };
  }

  const ai = deps?.geminiClient !== undefined ? deps.geminiClient : getDefaultGeminiClient();
  if (!ai) {
    return {
      status: 503,
      body: {
        code: 'GEMINI_UNCONFIGURED',
        error:
          'Gemini OCR is not configured on the server (missing GEMINI_API_KEY). Switch OCR Provider to "Basic (offline)" in Admin Settings or configure GEMINI_API_KEY.',
      },
    };
  }

  try {
    const parts = [
      ...validated.pages.map((p) => ({
        inlineData: {
          mimeType: p.mimeType,
          data: p.base64Data,
        },
      })),
      {
        text: [
          'Extract all purchase invoice details from the attached Indian GST / supplier invoice image(s) or PDF.',
          'Handle English and Tamil text accurately. Preserve exact decimal rates (e.g., 100.10).',
          'Never invent barcodes or HSN codes if not visibly printed — return an empty string instead.',
          'Provide honest per-field confidence scores between 0.0 and 1.0 (use < 0.75 if smudged, blurry, cropped, or uncertain).',
        ].join(' '),
      },
    ];

    const response = await ai.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [{ role: 'user', parts }],
      config: {
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.LOW,
        },
        responseMimeType: 'application/json',
        responseSchema: OCR_RESPONSE_SCHEMA,
      },
    });

    const rawText = response.text;
    if (!rawText) {
      return {
        status: 502,
        body: { code: 'EMPTY_AI_RESPONSE', error: 'Gemini OCR returned an empty response. Please retry.' },
      };
    }

    const parsed = JSON.parse(rawText);
    return {
      status: 200,
      body: {
        provider: 'gemini',
        data: parsed,
        quota: {
          pagesUsedToday: quota.dailyUsed ?? validated.pages.length,
          dailyLimit: quota.dailyLimit ?? rateLimitConfig.ocrDailyUserPageQuota,
          remainingPages: quota.remaining ?? 0,
          resetAt: quota.resetAt,
        },
      },
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected Gemini OCR extraction failure.';
    return {
      status: 502,
      body: {
        code: 'AI_UPSTREAM_ERROR',
        error: `Gemini OCR extraction failed: ${message}`,
      },
    };
  }
}

/**
 * Platform-agnostic POST /api/voice/parse handler.
 * Deployable directly inside Firebase Cloud Functions v2 onRequest() or Cloud Run.
 */
export async function handleVoiceParse(
  req: PlatformRequest,
  deps?: ApiHandlerDeps,
): Promise<PlatformResponse> {
  const verifier = deps?.verifyIdToken ?? defaultVerifyFirebaseIdToken;
  const authResult = await authenticateRequest(req, verifier);
  if ('response' in authResult) {
    return authResult.response;
  }

  const bizResult = extractBusinessId(req);
  if ('error' in bizResult) {
    return { status: 400, body: { code: 'INVALID_BUSINESS', error: bizResult.error } };
  }

  const body = req.body as { transcript?: unknown } | null;
  const transcript = typeof body?.transcript === 'string' ? body.transcript.trim() : '';
  if (!transcript || transcript.length > MAX_VOICE_TRANSCRIPT_CHARS) {
    return {
      status: 400,
      body: {
        code: 'INVALID_PAYLOAD',
        error: `Transcript must be between 1 and ${MAX_VOICE_TRANSCRIPT_CHARS} characters.`,
      },
    };
  }

  const quotaStore = deps?.quotaStore ?? defaultQuotaStore;
  const rateLimitConfig = deps?.rateLimitConfig ?? DEFAULT_RATE_LIMIT_CONFIG;
  const nowMs = deps?.now ? deps.now() : Date.now();

  const quota = quotaStore.consumeRateLimit({
    endpoint: 'voice',
    uid: authResult.user.uid,
    businessId: bizResult.businessId,
    config: rateLimitConfig,
    nowMs,
  });

  if (!quota.allowed) {
    return {
      status: 429,
      headers: {
        'Retry-After': String(quota.retryAfterSeconds ?? 60),
      },
      body: {
        code: quota.code,
        error: quota.message,
        retryAfterSeconds: quota.retryAfterSeconds,
        limit: quota.limit,
        remaining: quota.remaining,
        resetAt: quota.resetAt,
      },
    };
  }

  const ai = deps?.geminiClient !== undefined ? deps.geminiClient : getDefaultGeminiClient();
  if (!ai) {
    return {
      status: 503,
      body: {
        code: 'GEMINI_UNCONFIGURED',
        error: 'Gemini voice fallback is unavailable (GEMINI_API_KEY not configured on server).',
      },
    };
  }

  try {
    const response = await ai.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Split this Indian shop billing voice utterance (English/Tamil/Tanglish) into separate product query + quantity items. Keep specs like 4GB, 1TB, i5, 4K inside the product query, NOT as quantity. Utterance: "${transcript}"`,
            },
          ],
        },
      ],
      config: {
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.LOW,
        },
        responseMimeType: 'application/json',
        responseSchema: VOICE_FALLBACK_SCHEMA,
      },
    });

    const rawText = response.text;
    if (!rawText) {
      return {
        status: 502,
        body: { code: 'EMPTY_AI_RESPONSE', error: 'Empty voice parser response.' },
      };
    }

    return {
      status: 200,
      body: JSON.parse(rawText) as Record<string, unknown>,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Voice fallback failed.';
    return {
      status: 502,
      body: { code: 'AI_UPSTREAM_ERROR', error: message },
    };
  }
}

/**
 * Generic adapter for Express, Firebase Cloud Functions onRequest, or any Node req/res server.
 */
export function adaptNodeHttpHandler(
  handler: (req: PlatformRequest) => Promise<PlatformResponse> | PlatformResponse,
) {
  return async (
    req: { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown },
    res: {
      setHeader: (name: string, value: string) => unknown;
      status: (code: number) => { json: (payload: unknown) => unknown };
    },
  ): Promise<void> => {
    const result = await handler({
      method: req.method,
      headers: req.headers,
      body: req.body,
    });
    if (result.headers) {
      for (const [k, v] of Object.entries(result.headers)) {
        res.setHeader(k, v);
      }
    }
    res.status(result.status).json(result.body);
  };
}
