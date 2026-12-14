import test from 'node:test';
import assert from 'node:assert/strict';
import { ThinkingLevel } from '@google/genai';
import {
  DEFAULT_RATE_LIMIT_CONFIG,
  SlidingWindowQuotaStore,
  handleOcrExtract,
  handleVoiceParse,
  type GeminiGeneratorLike,
} from './apiHandlers.ts';

// Minimal valid magic-byte buffers for MIME signature validation
const VALID_PNG_BASE64 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]).toString('base64');

const VALID_JPEG_BASE64 = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46,
]).toString('base64');

const VALID_PDF_BASE64 = Buffer.from('%PDF-1.4\n%fake-pdf-body\n', 'ascii').toString('base64');

const SAMPLE_OCR_JSON = JSON.stringify({
  vendorName: 'Sri Murugan Distributors',
  billNumber: 'INV-9001',
  billDate: '2026-12-13',
  grandTotal: 1180,
  items: [
    {
      name: 'Samsung 4GB DDR4 RAM',
      qty: 1,
      rate: 1000,
      gstRate: 18,
      lineTotal: 1180,
    },
  ],
});

const VALID_TOKEN = 'valid.firebase.id.token.1234567890';

test('Rejects missing, malformed, and invalid Firebase Auth ID tokens with 401 on OCR and Voice endpoints', async () => {
  const failingVerifier = async () => {
    throw new Error('Firebase ID token expired');
  };

  // Missing Authorization header
  const ocrNoAuth = await handleOcrExtract(
    {
      headers: { 'x-business-id': 'biz-1' },
      body: { pages: [{ mimeType: 'image/png', base64Data: VALID_PNG_BASE64 }] },
    },
    { verifyIdToken: failingVerifier },
  );
  assert.equal(ocrNoAuth.status, 401);
  assert.equal(ocrNoAuth.body.code, 'AUTH_REQUIRED');

  // Invalid / expired Bearer token on OCR
  const ocrBadAuth = await handleOcrExtract(
    {
      headers: {
        authorization: `Bearer ${VALID_TOKEN}`,
        'x-business-id': 'biz-1',
      },
      body: { pages: [{ mimeType: 'image/png', base64Data: VALID_PNG_BASE64 }] },
    },
    { verifyIdToken: failingVerifier },
  );
  assert.equal(ocrBadAuth.status, 401);
  assert.equal(ocrBadAuth.body.code, 'AUTH_EXPIRED');

  // Missing Authorization header on Voice
  const voiceNoAuth = await handleVoiceParse(
    {
      headers: { 'x-business-id': 'biz-1' },
      body: { transcript: 'laptop 2 cctv 3' },
    },
    { verifyIdToken: failingVerifier },
  );
  assert.equal(voiceNoAuth.status, 401);
  assert.equal(voiceNoAuth.body.code, 'AUTH_REQUIRED');
});

test('Validates MIME types, magic bytes, page count, payload size, and businessId with 400', async () => {
  const verifyIdToken = async () => ({ uid: 'user-1', email: 'owner@shop.in' });
  const stubAi: GeminiGeneratorLike = {
    async generateContent() {
      return { text: SAMPLE_OCR_JSON };
    },
  };

  // Unsupported MIME type
  const badMime = await handleOcrExtract(
    {
      headers: { authorization: `Bearer ${VALID_TOKEN}`, 'x-business-id': 'biz-1' },
      body: { pages: [{ mimeType: 'text/html', base64Data: VALID_PNG_BASE64 }] },
    },
    { verifyIdToken, geminiClient: stubAi, quotaStore: new SlidingWindowQuotaStore() },
  );
  assert.equal(badMime.status, 400);
  assert.match(String(badMime.body.error), /unsupported MIME type/i);

  // Spoofed MIME signature (claims application/pdf but sends PNG bytes)
  const spoofedPdf = await handleOcrExtract(
    {
      headers: { authorization: `Bearer ${VALID_TOKEN}`, 'x-business-id': 'biz-1' },
      body: { pages: [{ mimeType: 'application/pdf', base64Data: VALID_PNG_BASE64 }] },
    },
    { verifyIdToken, geminiClient: stubAi, quotaStore: new SlidingWindowQuotaStore() },
  );
  assert.equal(spoofedPdf.status, 400);
  assert.match(String(spoofedPdf.body.error), /do not match declared MIME type/i);

  // Too many pages (> 10)
  const elevenPages = Array.from({ length: 11 }, () => ({
    mimeType: 'image/jpeg',
    base64Data: VALID_JPEG_BASE64,
  }));
  const tooMany = await handleOcrExtract(
    {
      headers: { authorization: `Bearer ${VALID_TOKEN}`, 'x-business-id': 'biz-1' },
      body: { pages: elevenPages },
    },
    { verifyIdToken, geminiClient: stubAi, quotaStore: new SlidingWindowQuotaStore() },
  );
  assert.equal(tooMany.status, 400);
  assert.match(String(tooMany.body.error), /Maximum 10 pages/i);

  // Missing businessId
  const noBiz = await handleOcrExtract(
    {
      headers: { authorization: `Bearer ${VALID_TOKEN}` },
      body: { pages: [{ mimeType: 'application/pdf', base64Data: VALID_PDF_BASE64 }] },
    },
    { verifyIdToken, geminiClient: stubAi, quotaStore: new SlidingWindowQuotaStore() },
  );
  assert.equal(noBiz.status, 400);
  assert.equal(noBiz.body.code, 'INVALID_BUSINESS');

  // Voice transcript too long (> 500 chars)
  const longVoice = await handleVoiceParse(
    {
      headers: { authorization: `Bearer ${VALID_TOKEN}`, 'x-business-id': 'biz-1' },
      body: { transcript: 'a'.repeat(501) },
    },
    { verifyIdToken, geminiClient: stubAi, quotaStore: new SlidingWindowQuotaStore() },
  );
  assert.equal(longVoice.status, 400);
});

test('Uses ThinkingLevel.LOW for Gemini OCR and returns daily quota metadata', async () => {
  let capturedConfig: Record<string, unknown> | undefined;
  const stubAi: GeminiGeneratorLike = {
    async generateContent(params) {
      capturedConfig = params.config;
      return { text: SAMPLE_OCR_JSON };
    },
  };

  const res = await handleOcrExtract(
    {
      headers: { authorization: `Bearer ${VALID_TOKEN}`, 'x-business-id': 'biz-ks' },
      body: {
        pages: [
          { mimeType: 'image/jpeg', base64Data: VALID_JPEG_BASE64, name: 'bill-p1.jpg' },
          { mimeType: 'application/pdf', base64Data: VALID_PDF_BASE64, name: 'bill-p2.pdf' },
        ],
      },
    },
    {
      verifyIdToken: async () => ({ uid: 'user-owner' }),
      geminiClient: stubAi,
      quotaStore: new SlidingWindowQuotaStore(),
      rateLimitConfig: { ...DEFAULT_RATE_LIMIT_CONFIG, ocrDailyUserPageQuota: 20 },
    },
  );

  assert.equal(res.status, 200);
  assert.equal(res.body.provider, 'gemini');
  assert.deepEqual(capturedConfig?.thinkingConfig, {
    thinkingLevel: ThinkingLevel.LOW,
  });
  const quota = res.body.quota as { pagesUsedToday: number; dailyLimit: number; remainingPages: number };
  assert.equal(quota.pagesUsedToday, 2);
  assert.equal(quota.dailyLimit, 20);
  assert.equal(quota.remainingPages, 18);
});

test('Enforces per-user rate limit, per-business rate limit, and daily OCR page quota with 429', async () => {
  const quotaStore = new SlidingWindowQuotaStore();
  const stubAi: GeminiGeneratorLike = {
    async generateContent() {
      return { text: JSON.stringify({ items: [{ query: 'dell mouse', quantity: 2 }] }) };
    },
  };

  const tightConfig = {
    ...DEFAULT_RATE_LIMIT_CONFIG,
    windowMs: 60_000,
    voiceUserLimitPerWindow: 2,
    voiceBusinessLimitPerWindow: 3,
    ocrUserLimitPerWindow: 10,
    ocrBusinessLimitPerWindow: 20,
    ocrDailyUserPageQuota: 3,
    ocrDailyBusinessPageQuota: 5,
  };

  // 1) Per-user rate limit on /api/voice/parse (limit = 2/min)
  for (let i = 0; i < 2; i++) {
    const ok = await handleVoiceParse(
      {
        headers: { authorization: `Bearer ${VALID_TOKEN}`, 'x-business-id': 'biz-rate' },
        body: { transcript: 'mouse 2' },
      },
      {
        verifyIdToken: async () => ({ uid: 'user-A' }),
        geminiClient: stubAi,
        quotaStore,
        rateLimitConfig: tightConfig,
        now: () => 1_700_000_000_000,
      },
    );
    assert.equal(ok.status, 200);
  }

  const userLimited = await handleVoiceParse(
    {
      headers: { authorization: `Bearer ${VALID_TOKEN}`, 'x-business-id': 'biz-rate' },
      body: { transcript: 'mouse 2' },
    },
    {
      verifyIdToken: async () => ({ uid: 'user-A' }),
      geminiClient: stubAi,
      quotaStore,
      rateLimitConfig: tightConfig,
      now: () => 1_700_000_001_000,
    },
  );
  assert.equal(userLimited.status, 429);
  assert.equal(userLimited.body.code, 'RATE_LIMIT_USER');
  assert.ok(Number(userLimited.headers?.['Retry-After']) > 0);

  // 2) Per-business rate limit across a second user in the same business (limit = 3/min; 2 already used by user-A)
  const userBFirst = await handleVoiceParse(
    {
      headers: { authorization: `Bearer ${VALID_TOKEN}`, 'x-business-id': 'biz-rate' },
      body: { transcript: 'keyboard 1' },
    },
    {
      verifyIdToken: async () => ({ uid: 'user-B' }),
      geminiClient: stubAi,
      quotaStore,
      rateLimitConfig: tightConfig,
      now: () => 1_700_000_002_000,
    },
  );
  assert.equal(userBFirst.status, 200);

  const bizLimited = await handleVoiceParse(
    {
      headers: { authorization: `Bearer ${VALID_TOKEN}`, 'x-business-id': 'biz-rate' },
      body: { transcript: 'keyboard 1' },
    },
    {
      verifyIdToken: async () => ({ uid: 'user-B' }),
      geminiClient: stubAi,
      quotaStore,
      rateLimitConfig: tightConfig,
      now: () => 1_700_000_003_000,
    },
  );
  assert.equal(bizLimited.status, 429);
  assert.equal(bizLimited.body.code, 'RATE_LIMIT_BUSINESS');

  // 3) Daily OCR page quota (user quota = 3 pages/day)
  const ocrAi: GeminiGeneratorLike = {
    async generateContent() {
      return { text: SAMPLE_OCR_JSON };
    },
  };

  const firstOcr = await handleOcrExtract(
    {
      headers: { authorization: `Bearer ${VALID_TOKEN}`, 'x-business-id': 'biz-quota' },
      body: {
        pages: [
          { mimeType: 'image/png', base64Data: VALID_PNG_BASE64 },
          { mimeType: 'image/png', base64Data: VALID_PNG_BASE64 },
        ],
      },
    },
    {
      verifyIdToken: async () => ({ uid: 'user-ocr' }),
      geminiClient: ocrAi,
      quotaStore,
      rateLimitConfig: tightConfig,
      now: () => 1_700_000_000_000,
    },
  );
  assert.equal(firstOcr.status, 200);

  // Requesting 2 more pages exceeds daily quota of 3 (2 + 2 > 3)
  const dailyBlocked = await handleOcrExtract(
    {
      headers: { authorization: `Bearer ${VALID_TOKEN}`, 'x-business-id': 'biz-quota' },
      body: {
        pages: [
          { mimeType: 'image/png', base64Data: VALID_PNG_BASE64 },
          { mimeType: 'image/png', base64Data: VALID_PNG_BASE64 },
        ],
      },
    },
    {
      verifyIdToken: async () => ({ uid: 'user-ocr' }),
      geminiClient: ocrAi,
      quotaStore,
      rateLimitConfig: tightConfig,
      now: () => 1_700_000_010_000,
    },
  );
  assert.equal(dailyBlocked.status, 429);
  assert.equal(dailyBlocked.body.code, 'DAILY_QUOTA_USER');
  assert.equal(dailyBlocked.body.remaining, 1);
  assert.match(String(dailyBlocked.body.error), /Daily OCR page limit reached/i);
});
