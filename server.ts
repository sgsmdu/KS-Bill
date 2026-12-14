import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);
const MAX_PAGES = 10;
const MAX_TOTAL_BASE64_CHARS = 16 * 1024 * 1024; // ~12MB decoded payload ceiling

interface OcrPageInput {
  mimeType: string;
  base64Data: string;
  name?: string;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function validateOcrPages(body: unknown): { pages: OcrPageInput[] } | { error: string } {
  if (!body || typeof body !== 'object') {
    return { error: 'Invalid request body.' };
  }
  const rawPages = (body as { pages?: unknown }).pages;
  if (!Array.isArray(rawPages) || rawPages.length === 0) {
    return { error: 'At least one invoice image or PDF page is required.' };
  }
  if (rawPages.length > MAX_PAGES) {
    return { error: `Maximum ${MAX_PAGES} pages allowed per OCR request.` };
  }

  let totalChars = 0;
  const pages: OcrPageInput[] = [];
  for (let i = 0; i < rawPages.length; i++) {
    const p = rawPages[i] as Partial<OcrPageInput> | null;
    if (!p || typeof p !== 'object') {
      return { error: `Page ${i + 1} is invalid.` };
    }
    const mimeType = typeof p.mimeType === 'string' ? p.mimeType.trim().toLowerCase() : '';
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return {
        error: `Page ${i + 1} has unsupported MIME type "${mimeType}". Use JPEG, PNG, WebP, or PDF.`,
      };
    }
    const base64Data = typeof p.base64Data === 'string' ? p.base64Data.trim() : '';
    if (!base64Data || !/^[A-Za-z0-9+/=]+$/.test(base64Data)) {
      return { error: `Page ${i + 1} contains invalid base64 content.` };
    }
    totalChars += base64Data.length;
    if (totalChars > MAX_TOTAL_BASE64_CHARS) {
      return { error: 'Combined invoice files exceed the 12MB size limit. Please compress or upload fewer pages.' };
    }
    pages.push({
      mimeType,
      base64Data,
      name: typeof p.name === 'string' ? p.name.slice(0, 120) : `page-${i + 1}`,
    });
  }
  return { pages };
}

const OCR_RESPONSE_SCHEMA = {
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

const VOICE_FALLBACK_SCHEMA = {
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

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(getGeminiClient()),
    });
  });

  app.post('/api/ocr/extract', async (req: Request, res: Response) => {
    const validated = validateOcrPages(req.body);
    if ('error' in validated) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Gemini OCR is not configured on the server (missing GEMINI_API_KEY). Switch OCR Provider to "Basic (offline)" in Admin Settings or configure GEMINI_API_KEY.',
      });
      return;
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

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [{ role: 'user', parts }],
        config: {
          responseMimeType: 'application/json',
          responseSchema: OCR_RESPONSE_SCHEMA,
        },
      });

      const rawText = response.text;
      if (!rawText) {
        res.status(502).json({ error: 'Gemini OCR returned an empty response. Please retry.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({
        provider: 'gemini',
        data: parsed,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unexpected Gemini OCR extraction failure.';
      console.error('[API /api/ocr/extract] Error:', message);
      res.status(502).json({
        error: `Gemini OCR extraction failed: ${message}`,
      });
    }
  });

  app.post('/api/voice/parse', async (req: Request, res: Response) => {
    const body = req.body as { transcript?: unknown } | null;
    const transcript = typeof body?.transcript === 'string' ? body.transcript.trim() : '';
    if (!transcript || transcript.length > 500) {
      res.status(400).json({ error: 'Transcript must be between 1 and 500 characters.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini voice fallback is unavailable (GEMINI_API_KEY not configured on server).',
      });
      return;
    }

    try {
      const response = await ai.models.generateContent({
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
          responseMimeType: 'application/json',
          responseSchema: VOICE_FALLBACK_SCHEMA,
        },
      });

      const rawText = response.text;
      if (!rawText) {
        res.status(502).json({ error: 'Empty voice parser response.' });
        return;
      }
      res.json(JSON.parse(rawText));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Voice fallback failed.';
      console.error('[API /api/voice/parse] Error:', message);
      res.status(502).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KS Billing server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start KS Billing server:', err);
  process.exit(1);
});
