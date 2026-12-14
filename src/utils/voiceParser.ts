import { Customer, Product } from '../types/billing';
import { VoiceMatchedLine, VoiceParseResult } from '../types/voice';

/**
 * Optional Gemini voice fallback interface — strictly OFF by default.
 */
import { getFirebaseIdToken } from '../lib/firebaseClient';

export interface IVoiceFallbackProvider {
  readonly id: string;
  parseToItemPhrases(
    transcript: string,
    signal?: AbortSignal,
  ): Promise<{ query: string; quantity: number | null }[]>;
}

export class GeminiVoiceFallbackProvider implements IVoiceFallbackProvider {
  readonly id = 'gemini-voice-fallback';
  private readonly businessId: string;
  private readonly tokenProvider: () => Promise<string | null>;

  constructor(options?: { businessId?: string; getIdToken?: () => Promise<string | null> }) {
    this.businessId = options?.businessId || 'biz-ks-electronics';
    this.tokenProvider = options?.getIdToken ?? (() => getFirebaseIdToken());
  }

  async parseToItemPhrases(
    transcript: string,
    signal?: AbortSignal,
  ): Promise<{ query: string; quantity: number | null }[]> {
    const idToken = await this.tokenProvider();
    if (!idToken) {
      throw new Error(
        'Sign in with Google to use AI Voice Fallback (or keep using instant offline parsing).',
      );
    }

    const res = await fetch('/api/voice/parse', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
        'X-Business-Id': this.businessId,
      },
      signal,
      body: JSON.stringify({ transcript, businessId: this.businessId }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as {
        error?: string;
        retryAfterSeconds?: number;
      };
      if (res.status === 429) {
        const retryMsg = err.retryAfterSeconds
          ? ` Please retry in ${err.retryAfterSeconds}s.`
          : '';
        throw new Error(
          err.error || `Rate limit reached for AI Voice Fallback (HTTP 429).${retryMsg}`,
        );
      }
      throw new Error(err.error || `Voice fallback HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      items?: { query?: string; quantity?: number }[];
    };
    return (json.items || [])
      .filter((i) => typeof i.query === 'string' && i.query.trim().length > 0)
      .map((i) => ({
        query: i.query!.trim(),
        quantity: typeof i.quantity === 'number' && i.quantity > 0 ? Math.round(i.quantity) : null,
      }));
  }
}

/**
 * Number lexicon covering English, Tamil Unicode script, and Tanglish (Romanized Tamil).
 */
const NUMBER_WORDS: Record<string, number> = {
  // English
  a: 1,
  an: 1,
  one: 1,
  single: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  // Tanglish (spoken Tamil in Latin script)
  onnu: 1,
  onru: 1,
  oru: 1,
  rendu: 2,
  irandu: 2,
  moonu: 3,
  moondru: 3,
  munu: 3,
  naalu: 4,
  nalu: 4,
  naangu: 4,
  anju: 5,
  ainthu: 5,
  aindhu: 5,
  aaru: 6,
  aru: 6,
  ezhu: 7,
  elu: 7,
  ettu: 8,
  onbadhu: 9,
  onbathu: 9,
  onpathu: 9,
  pathu: 10,
  patthu: 10,
  // Tamil Unicode
  'ஒன்று': 1,
  'ஒன்னு': 1,
  'ஒரு': 1,
  'இரண்டு': 2,
  'ரெண்டு': 2,
  'மூன்று': 3,
  'மூணு': 3,
  'நான்கு': 4,
  'நாலு': 4,
  'ஐந்து': 5,
  'அஞ்சு': 5,
  'ஆறு': 6,
  'ஏழு': 7,
  'எட்டு': 8,
  'ஒன்பது': 9,
  'பத்து': 10,
};

const STOP_WORDS = new Set([
  'add',
  'bill',
  'put',
  'give',
  'please',
  'qty',
  'quantity',
  'pcs',
  'pieces',
  'piece',
  'nos',
  'no',
  'number',
  'numbers',
  'item',
  'items',
  'product',
  'products',
  'change',
  'set',
  'make',
  'update',
  'to',
  'of',
  'for',
  'by',
  'in',
  'the',
  'this',
  'that',
  'podu',
  'poda',
  'kudu',
  'venum',
  'போடு',
  'கொடு',
  'வேண்டும்',
  'இந்த',
  'அந்த',
  'எண்ணிக்கை',
]);

/**
 * Common Tamil / Tanglish / English speech aliases mapped to searchable product keywords.
 */
const SPEECH_ALIASES: Record<string, string[]> = {
  'சிசிடிவி': ['cctv'],
  'கேமரா': ['camera', 'cctv'],
  'மவுஸ்': ['mouse'],
  'மௌஸ்': ['mouse'],
  'கீபோர்டு': ['keyboard'],
  'லேப்டாப்': ['laptop'],
  'டெல்': ['dell'],
  'ஹெச்பி': ['hp'],
  'ரேம்': ['ram'],
  'சாம்சங்': ['samsung'],
  'பிரிண்டர்': ['printer'],
  'ரூட்டர்': ['router'],
  'மானிட்டர்': ['monitor'],
  'ஹெட்செட்': ['headset'],
  'கேபிள்': ['cable'],
  keyboards: ['keyboard'],
  laptops: ['laptop'],
  mice: ['mouse'],
  mouses: ['mouse'],
  monitors: ['monitor'],
  printers: ['printer'],
  cameras: ['camera'],
  routers: ['router'],
  chargers: ['charger'],
  cables: ['cable'],
  pendrive: ['pendrive', 'flash'],
  wifi: ['wi-fi', 'wifi', 'router'],
  smps: ['smps', 'psu'],
};

const SPEC_TOKEN_REGEX =
  /^(?:\d+(?:\.\d+)?(?:gb|tb|mb|mm|w|k|mp|mhz|ghz|hz|va|v|a|m|g|kg|ml|l|ppm|ch|"|in|inch)|i[3579]|ddr[345]|cat[5678]|ip\d{2}|usb-?c|rj\d{2}|2\.4ghz|80\+|4k|2k|1080p|75%)$/i;

const SPEC_UNIT_NEXT_REGEX =
  /^(gb|tb|mb|mm|w|k|mp|mhz|ghz|hz|va|inch|inches|meter|meters|mtr|kg|ml)$/i;

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[.,;!?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumberToken(token: string): number | null {
  const clean = token.trim().toLowerCase();
  if (/^\d+$/.test(clean)) {
    const val = parseInt(clean, 10);
    return val > 0 && val <= 999 ? val : null;
  }
  if (clean in NUMBER_WORDS) {
    return NUMBER_WORDS[clean];
  }
  return null;
}

interface ClassifiedToken {
  raw: string;
  kind: 'SPEC' | 'QTY' | 'STOP' | 'WORD';
  qtyValue?: number;
}

function tokenizeAndClassify(text: string): ClassifiedToken[] {
  const cleaned = normalizeText(text);
  if (!cleaned) return [];
  const rawTokens = cleaned.split(' ').filter(Boolean);
  const out: ClassifiedToken[] = [];

  for (let i = 0; i < rawTokens.length; i++) {
    const tok = rawTokens[i];
    const nextTok = rawTokens[i + 1] || '';

    // Merge split specs like "4 gb" -> "4gb", "1 tb" -> "1tb"
    if (/^\d+$/.test(tok) && SPEC_UNIT_NEXT_REGEX.test(nextTok)) {
      out.push({ raw: `${tok}${nextTok}`, kind: 'SPEC' });
      i += 1;
      continue;
    }

    // Keep model/spec tokens like "4gb", "i5", "1tb", "4k", "80mm", "65w" inside product name
    if (SPEC_TOKEN_REGEX.test(tok)) {
      out.push({ raw: tok, kind: 'SPEC' });
      continue;
    }

    const num = parseNumberToken(tok);
    if (num !== null) {
      out.push({ raw: tok, kind: 'QTY', qtyValue: num });
      continue;
    }

    if (STOP_WORDS.has(tok)) {
      out.push({ raw: tok, kind: 'STOP' });
      continue;
    }

    out.push({ raw: tok, kind: 'WORD' });
  }

  return out;
}

/**
 * Splits a multi-item utterance into discrete item clauses — WITH or WITHOUT commas.
 * Supports:
 * - Explicit separators: ",", ";", "and", "pinne", "matrum", "மற்றும்", "அப்புறம்"
 * - Quantity-boundary splitting without commas:
 *   - Suffix qty: "samsung 4gb ram 2 cctv 3", "laptop 2 cctv 3", "router rendu keyboard moonu"
 *   - Prefix qty: "2 laptop 3 cctv", "oru printer"
 */
export function splitMultiItemClauses(transcript: string): string[] {
  const primaryChunks = transcript
    .split(/[,;]+|\b(?:and|pinne|matrum)\b|மற்றும்|அப்புறம்|பின்னே/gi)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks = primaryChunks.length > 0 ? primaryChunks : [transcript.trim()].filter(Boolean);
  const finalClauses: string[] = [];

  for (const chunk of chunks) {
    const tokens = tokenizeAndClassify(chunk).filter((t) => t.kind !== 'STOP');
    if (tokens.length === 0) continue;

    const qtyIndices = tokens
      .map((t, idx) => (t.kind === 'QTY' ? idx : -1))
      .filter((idx) => idx >= 0);

    // 0 or 1 quantity token -> single clause
    if (qtyIndices.length <= 1) {
      finalClauses.push(chunk.trim());
      continue;
    }

    const startsWithQty = tokens[0].kind === 'QTY';

    if (startsWithQty) {
      // Prefix-quantity style: "2 laptop 3 cctv" -> split BEFORE each QTY token
      let start = 0;
      for (let q = 1; q < qtyIndices.length; q++) {
        const splitAt = qtyIndices[q];
        const slice = tokens.slice(start, splitAt);
        if (slice.length > 0) {
          finalClauses.push(slice.map((t) => t.raw).join(' '));
        }
        start = splitAt;
      }
      const tail = tokens.slice(start);
      if (tail.length > 0) {
        finalClauses.push(tail.map((t) => t.raw).join(' '));
      }
    } else {
      // Suffix-quantity style: "samsung 4gb ram 2 cctv 3", "router rendu keyboard moonu" -> split AFTER each QTY token
      let start = 0;
      for (const qIdx of qtyIndices) {
        const slice = tokens.slice(start, qIdx + 1);
        if (slice.length > 0) {
          finalClauses.push(slice.map((t) => t.raw).join(' '));
        }
        start = qIdx + 1;
      }
      if (start < tokens.length) {
        const tail = tokens.slice(start);
        if (tail.length > 0) {
          finalClauses.push(tail.map((t) => t.raw).join(' '));
        }
      }
    }
  }

  return finalClauses.length > 0 ? finalClauses : [transcript.trim()].filter(Boolean);
}

/**
 * Extracts a single quantity from a phrase and returns the remaining product tokens.
 * Preserves model numbers like "4gb", "i5", "1tb" as product text, never quantity.
 */
export function extractQuantityAndProductQuery(phrase: string): {
  quantity: number | null;
  productQuery: string;
} {
  const tokens = tokenizeAndClassify(phrase);
  if (tokens.length === 0) return { quantity: null, productQuery: '' };

  let quantity: number | null = null;
  const remaining: string[] = [];

  for (const tok of tokens) {
    if (tok.kind === 'QTY' && quantity === null && tok.qtyValue !== undefined) {
      quantity = tok.qtyValue;
      continue;
    }
    if (tok.kind === 'SPEC' || tok.kind === 'WORD') {
      remaining.push(tok.raw);
    }
  }

  return {
    quantity,
    productQuery: remaining.join(' ').trim(),
  };
}

/**
 * Fast Levenshtein distance for speech-recognition typo tolerance (e.g. "samsng" -> "samsung", "keybord" -> "keyboard").
 */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

function tokenMatchesWordList(token: string, words: string[], rawHaystack: string): {
  hit: boolean;
  exact: boolean;
  fuzzy: boolean;
} {
  if (words.includes(token)) {
    return { hit: true, exact: true, fuzzy: false };
  }
  if (token.length >= 3 && rawHaystack.includes(token)) {
    return { hit: true, exact: false, fuzzy: false };
  }
  // Fuzzy edit-distance match for speech errors on words >= 4 chars (never fuzzy-match specs like 4gb vs 8gb)
  if (token.length >= 4 && !/\d/.test(token)) {
    const maxDist = token.length >= 7 ? 2 : 1;
    for (const w of words) {
      if (w.length < 4 || /\d/.test(w)) continue;
      if (Math.abs(w.length - token.length) > maxDist) continue;
      if (levenshtein(token, w) <= maxDist) {
        return { hit: true, exact: false, fuzzy: true };
      }
    }
  }
  return { hit: false, exact: false, fuzzy: false };
}

/**
 * Matches a spoken product query against the live Product Master.
 * - Uses product name, shortName, tamilName, brand, shortcutCode, PLU, barcode, and custom aliases
 * - Supports fuzzy tolerance for speech recognition errors
 * - NEVER auto-picks when a generic word ("cctv", "laptop", "printer", "monitor") matches multiple products
 *   — returns status: 'ambiguous' with up to 5 top candidates
 */
export function matchVoiceProduct(
  query: string,
  products: Product[],
): {
  status: 'matched' | 'ambiguous' | 'unknown';
  matchedProduct?: Product;
  candidates: Product[];
} {
  const cleanQuery = normalizeText(query);
  if (!cleanQuery) {
    return { status: 'unknown', candidates: [] };
  }

  const rawTokens = cleanQuery.split(' ').filter(Boolean);
  const expandedTokens: string[] = [];
  for (const t of rawTokens) {
    if (SPEECH_ALIASES[t]) {
      expandedTokens.push(...SPEECH_ALIASES[t]);
    } else {
      expandedTokens.push(t);
    }
  }

  // Exact PLU, barcode, or shortcut code match
  const exactCode = products.find(
    (p) =>
      p.plu.toLowerCase() === cleanQuery ||
      (p.barcode && p.barcode.toLowerCase() === cleanQuery) ||
      p.shortcutCode.toLowerCase() === cleanQuery,
  );
  if (exactCode) {
    return { status: 'matched', matchedProduct: exactCode, candidates: [exactCode] };
  }

  // Score every product by token coverage, alias match, and specificity
  const scored: { product: Product; score: number; exactShortMatch: boolean; aliasExact: boolean }[] =
    [];

  for (const p of products) {
    const aliasesText = (p.aliases || []).join(' ');
    const brandText = (p as { brand?: string }).brand || '';
    const fullHaystack = normalizeText(
      `${p.name} ${p.shortName} ${p.tamilName} ${brandText} ${aliasesText} ${p.sku} ${p.shortcutCode}`,
    );
    const shortHaystack = normalizeText(`${p.shortName} ${p.tamilName} ${aliasesText}`);
    const fullWords = fullHaystack.split(' ').filter(Boolean);
    const shortWords = shortHaystack.split(' ').filter(Boolean);

    let matchedCount = 0;
    let score = 0;

    for (const token of expandedTokens) {
      if (token.length < 2) continue;
      const inShort = tokenMatchesWordList(token, shortWords, shortHaystack);
      if (inShort.hit) {
        matchedCount += 1;
        score += inShort.exact ? 4.5 : inShort.fuzzy ? 3.2 : 3.8;
        continue;
      }
      const inFull = tokenMatchesWordList(token, fullWords, fullHaystack);
      if (inFull.hit) {
        matchedCount += 1;
        score += inFull.exact ? 3.0 : inFull.fuzzy ? 2.0 : 2.5;
      }
    }

    if (matchedCount === 0) continue;

    // Require strong token coverage for multi-word queries (e.g. "Samsung 4GB RAM")
    const coverage = matchedCount / Math.max(1, expandedTokens.length);
    if (expandedTokens.length >= 2 && coverage < 0.65) {
      continue;
    }

    const aliasExact = (p.aliases || []).some((a) => normalizeText(a) === cleanQuery);
    const exactShortMatch =
      normalizeText(p.shortName) === cleanQuery ||
      normalizeText(p.tamilName) === cleanQuery ||
      aliasExact;

    if (exactShortMatch) score += 4;
    else if (shortHaystack.includes(cleanQuery)) score += 2;

    scored.push({ product: p, score, exactShortMatch, aliasExact });
  }

  if (scored.length === 0) {
    return { status: 'unknown', candidates: [] };
  }

  scored.sort((a, b) => b.score - a.score);

  if (scored.length === 1) {
    return {
      status: 'matched',
      matchedProduct: scored[0].product,
      candidates: [scored[0].product],
    };
  }

  const top = scored[0];
  const second = scored[1];

  // Auto-match ONLY if one product clearly wins:
  // - Either exact shortName/alias match AND #2 is not an exact match
  // - Or multi-word specific query where top beats #2 by a clear margin (>= 2.5)
  // For single generic words (e.g. "cctv", "laptop", "printer", "monitor") with multiple matches,
  // ALWAYS return 'ambiguous' with up to 5 candidates so we never auto-pick!
  const isSingleGenericWord = expandedTokens.length === 1 && !top.exactShortMatch;
  if (!isSingleGenericWord && (top.exactShortMatch && !second.exactShortMatch || top.score >= second.score + 2.5)) {
    return {
      status: 'matched',
      matchedProduct: top.product,
      candidates: scored.slice(0, 5).map((s) => s.product),
    };
  }

  const closeCandidates = scored.slice(0, 5).map((s) => s.product);
  return {
    status: 'ambiguous',
    candidates: closeCandidates,
  };
}

/**
 * Master multilingual Voice Billing parser (Tamil, English, and Tanglish).
 * Identifies all billing commands, multi-item lists (with or without commas), quantities, ambiguity, and unknowns.
 */
export function parseVoiceUtterance(params: {
  transcript: string;
  products: Product[];
  customers: Customer[];
  selectedProduct?: Product | null;
}): VoiceParseResult {
  const { transcript, products, customers, selectedProduct } = params;
  const raw = transcript.trim();
  const lower = normalizeText(raw);

  if (!lower) {
    return {
      rawTranscript: raw,
      commandType: 'UNKNOWN_COMMAND',
      requiresConfirmation: false,
      items: [],
      summaryMessage: 'No speech detected. Please speak again or use manual search.',
    };
  }

  // 1. Clear current voice input
  if (/^(clear|clear voice|reset voice|cancel voice|அழி|ரத்து)$/i.test(lower)) {
    return {
      rawTranscript: raw,
      commandType: 'CLEAR_VOICE_INPUT',
      requiresConfirmation: false,
      items: [],
      summaryMessage: 'Cleared current voice input.',
    };
  }

  // 2. Open payment screen (ALWAYS requires explicit confirmation)
  if (
    /(open payment|go to payment|pay bill|checkout|make payment|பேமெண்ட்|பணம் செலுத்து)/i.test(
      lower,
    )
  ) {
    return {
      rawTranscript: raw,
      commandType: 'OPEN_PAYMENT',
      requiresConfirmation: true,
      items: [],
      summaryMessage:
        'Confirm to open the Payment screen. Voice commands never auto-finalize invoices or payments.',
    };
  }

  // 3. Hold current bill (requires confirmation)
  if (/(hold bill|hold current bill|park bill|பில் ஹோல்ட்|ஹோல்ட் பண்ணு)/i.test(lower)) {
    return {
      rawTranscript: raw,
      commandType: 'HOLD_BILL',
      requiresConfirmation: true,
      items: [],
      summaryMessage: 'Confirm to hold the current bill and start a fresh bill.',
    };
  }

  // 4. Show current bill total
  if (/(show total|bill total|current total|how much|மொத்த தொகை|டோட்டல் எவ்வளவு)/i.test(lower)) {
    return {
      rawTranscript: raw,
      commandType: 'SHOW_BILL_TOTAL',
      requiresConfirmation: false,
      items: [],
      summaryMessage: 'Displaying current bill summary total.',
    };
  }

  // 5. Search or select customer
  if (/^(customer|select customer|search customer|find customer|கஸ்டமர்)\b/i.test(lower)) {
    const query = raw
      .replace(/^(select\s+|search\s+|find\s+)?(customer|கஸ்டமர்)\s*/i, '')
      .trim();
    const qLower = query.toLowerCase();
    const matchedCustomers = customers.filter(
      (c) =>
        c.name.toLowerCase().includes(qLower) ||
        c.phone.replace(/[^\d]/g, '').includes(qLower.replace(/[^\d]/g, '') || '__nomatch__'),
    );
    return {
      rawTranscript: raw,
      commandType: 'SEARCH_CUSTOMER',
      requiresConfirmation: true,
      items: [],
      customerQuery: query,
      matchedCustomers,
      summaryMessage:
        matchedCustomers.length > 0
          ? `Found ${matchedCustomers.length} matching customer(s) for "${query}". Select to apply without clearing cart.`
          : `No saved customer matched "${query}". You can search manually in Customer Entry.`,
    };
  }

  // 6. Remove last added item (destructive -> requires confirmation)
  if (
    /(remove last|delete last|undo last|கடைசி item நீக்கு|கடைசி பொருள் நீக்கு)/i.test(lower)
  ) {
    return {
      rawTranscript: raw,
      commandType: 'REMOVE_LAST_ITEM',
      requiresConfirmation: true,
      items: [],
      summaryMessage: 'Confirm removal of the last added item from the bill.',
    };
  }

  // 7. Remove specific item (destructive -> requires confirmation)
  if (/^(remove|delete|நீக்கு)\s+/i.test(lower)) {
    const targetText = raw.replace(/^(remove|delete|நீக்கு)\s+/i, '').trim();
    const match = matchVoiceProduct(targetText, products);
    return {
      rawTranscript: raw,
      commandType: 'REMOVE_SELECTED_ITEM',
      requiresConfirmation: true,
      items: [],
      targetQuery: targetText,
      targetProduct: match.matchedProduct,
      targetCandidates: match.candidates,
      summaryMessage: match.matchedProduct
        ? `Confirm removing "${match.matchedProduct.shortName}" from the cart.`
        : `Could not uniquely identify "${targetText}" to remove.`,
    };
  }

  // 8. Increase / Decrease quantity
  if (/(increase|plus|add more|அதிகரி|கூட்டு)/i.test(lower) && !lower.startsWith('add ')) {
    const { quantity, productQuery } = extractQuantityAndProductQuery(
      lower.replace(/increase|plus|add more|அதிகரி|கூட்டு/gi, ' '),
    );
    const match = productQuery
      ? matchVoiceProduct(productQuery, products)
      : selectedProduct
        ? { status: 'matched' as const, matchedProduct: selectedProduct, candidates: [selectedProduct] }
        : { status: 'unknown' as const, candidates: [] };
    return {
      rawTranscript: raw,
      commandType: 'INCREASE_QTY',
      requiresConfirmation: true,
      items: [],
      targetQuery: productQuery,
      targetProduct: match.matchedProduct,
      targetCandidates: match.candidates,
      quantityDeltaOrValue: quantity,
      summaryMessage: match.matchedProduct
        ? `Confirm increasing ${match.matchedProduct.shortName} quantity by ${quantity ?? '?'}.`
        : 'Select which product quantity to increase.',
    };
  }

  if (/(decrease|minus|reduce|குறை)/i.test(lower)) {
    const { quantity, productQuery } = extractQuantityAndProductQuery(
      lower.replace(/decrease|minus|reduce|குறை/gi, ' '),
    );
    const match = productQuery
      ? matchVoiceProduct(productQuery, products)
      : selectedProduct
        ? { status: 'matched' as const, matchedProduct: selectedProduct, candidates: [selectedProduct] }
        : { status: 'unknown' as const, candidates: [] };
    return {
      rawTranscript: raw,
      commandType: 'DECREASE_QTY',
      requiresConfirmation: true,
      items: [],
      targetQuery: productQuery,
      targetProduct: match.matchedProduct,
      targetCandidates: match.candidates,
      quantityDeltaOrValue: quantity,
      summaryMessage: match.matchedProduct
        ? `Confirm decreasing ${match.matchedProduct.shortName} quantity by ${quantity ?? '?'}.`
        : 'Select which product quantity to decrease.',
    };
  }

  // 9. Change product quantity (including Tamil/Tanglish: "இந்த product quantity மூன்று")
  if (/(change.*qty|change.*quantity|set.*quantity|இந்த product quantity|quantity\s+)/i.test(lower)) {
    const { quantity, productQuery } = extractQuantityAndProductQuery(raw);
    const match = productQuery
      ? matchVoiceProduct(productQuery, products)
      : selectedProduct
        ? { status: 'matched' as const, matchedProduct: selectedProduct, candidates: [selectedProduct] }
        : { status: 'unknown' as const, candidates: [] };

    return {
      rawTranscript: raw,
      commandType: 'SET_ITEM_QTY',
      requiresConfirmation: true,
      items: [],
      targetQuery: productQuery || selectedProduct?.shortName || 'Selected Product',
      targetProduct: match.matchedProduct,
      targetCandidates: match.candidates,
      quantityDeltaOrValue: quantity,
      summaryMessage: match.matchedProduct
        ? `Confirm setting ${match.matchedProduct.shortName} quantity to ${quantity ?? '?'}.`
        : `Specify which product should be set to quantity ${quantity ?? '?'}.`,
    };
  }

  // 10. Default: Add one or more products with quantities (supports utterances WITH or WITHOUT commas)
  const clauses = splitMultiItemClauses(raw);
  const items: VoiceMatchedLine[] = clauses.map((clause, idx) => {
    const { quantity, productQuery } = extractQuantityAndProductQuery(clause);
    const match = matchVoiceProduct(productQuery, products);

    let status: VoiceMatchedLine['status'] = match.status;
    if (status === 'matched' && quantity === null) {
      status = 'needs_qty';
    }

    return {
      id: `vitem-${idx}-${Date.now()}`,
      rawPhrase: clause,
      extractedProductText: productQuery || clause,
      quantity,
      status,
      matchedProduct: match.matchedProduct,
      candidateProducts: match.candidates,
    };
  });

  const matchedCount = items.filter((i) => i.status === 'matched').length;
  const ambiguousCount = items.filter((i) => i.status === 'ambiguous').length;
  const unknownCount = items.filter((i) => i.status === 'unknown').length;
  const needsQtyCount = items.filter((i) => i.status === 'needs_qty').length;

  let summaryMessage = `Matched ${matchedCount} of ${items.length} item(s). Review and confirm before adding.`;
  if (unknownCount > 0 && matchedCount === 0 && ambiguousCount === 0) {
    summaryMessage = 'Product Not Found. Use inline quick-search below — products are never auto-created.';
  } else if (ambiguousCount > 0) {
    summaryMessage = `Multiple matching products found (${ambiguousCount} item${ambiguousCount > 1 ? 's' : ''}). Pick the exact product below.`;
  } else if (needsQtyCount > 0) {
    summaryMessage = 'Quantity unclear on one or more items. Please confirm quantity before adding.';
  }

  return {
    rawTranscript: raw,
    commandType: 'ADD_ITEMS',
    requiresConfirmation: true,
    items,
    summaryMessage,
  };
}

/**
 * Optional async helper that invokes an injected IVoiceFallbackProvider ONLY when enabled
 * and local deterministic parsing returned unknown items.
 */
export async function parseVoiceWithOptionalFallback(params: {
  transcript: string;
  products: Product[];
  customers: Customer[];
  selectedProduct?: Product | null;
  fallbackEnabled: boolean;
  fallbackProvider?: IVoiceFallbackProvider;
  signal?: AbortSignal;
  onFallbackError?: (err: Error) => void;
}): Promise<VoiceParseResult> {
  const local = parseVoiceUtterance(params);
  if (
    !params.fallbackEnabled ||
    !params.fallbackProvider ||
    local.commandType !== 'ADD_ITEMS'
  ) {
    return local;
  }

  const hasUnknown = local.items.some((i) => i.status === 'unknown');
  if (!hasUnknown) return local;

  try {
    const parsedPhrases = await params.fallbackProvider.parseToItemPhrases(
      params.transcript,
      params.signal,
    );
    if (parsedPhrases.length === 0) return local;

    const items: VoiceMatchedLine[] = parsedPhrases.map((entry, idx) => {
      const match = matchVoiceProduct(entry.query, params.products);
      let status: VoiceMatchedLine['status'] = match.status;
      if (status === 'matched' && entry.quantity === null) {
        status = 'needs_qty';
      }
      return {
        id: `vfb-${idx}-${Date.now()}`,
        rawPhrase: `${entry.query}${entry.quantity ? ` ${entry.quantity}` : ''}`,
        extractedProductText: entry.query,
        quantity: entry.quantity,
        status,
        matchedProduct: match.matchedProduct,
        candidateProducts: match.candidates,
      };
    });

    return {
      ...local,
      items,
      summaryMessage: `AI Fallback parsed ${items.length} item(s). Review and confirm before adding.`,
    };
  } catch (err) {
    if (params.onFallbackError) {
      params.onFallbackError(
        err instanceof Error ? err : new Error('AI Voice Fallback failed.'),
      );
    }
    return local;
  }
}
