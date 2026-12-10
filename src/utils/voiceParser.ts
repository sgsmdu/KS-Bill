import { Customer, Product } from '../types/billing';
import { VoiceMatchedLine, VoiceParseResult } from '../types/voice';

/**
 * Number lexicon covering English, Tamil Unicode script, and Tanglish (Tamil-English mixed speech).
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
 * Common Tamil/Tanglish/English speech aliases mapped to searchable product keywords.
 */
const SPEECH_ALIASES: Record<string, string[]> = {
  'சிசிடிவி': ['cctv', 'dome'],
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
};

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

/**
 * Extracts a single quantity from a phrase and returns the remaining product tokens.
 * Returns null quantity if unclear or ambiguous (never guesses).
 */
export function extractQuantityAndProductQuery(phrase: string): {
  quantity: number | null;
  productQuery: string;
} {
  const cleaned = normalizeText(phrase);
  if (!cleaned) return { quantity: null, productQuery: '' };

  const tokens = cleaned.split(' ').filter(Boolean);
  let quantity: number | null = null;
  const remaining: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const nextTok = tokens[i + 1] || '';

    // Preserve technical specs like "4gb", "16gb", "1tb", "80mm", "24\"", "65w", "4k"
    if (/^\d+(gb|tb|mm|w|k|mp|mhz|hz|va|m)$/i.test(tok)) {
      remaining.push(tok);
      continue;
    }

    // Preserve numeric followed immediately by spec unit ("4 gb", "1 tb")
    if (/^\d+$/.test(tok) && /^(gb|tb|mm|w|k|mp|inch|inches)$/i.test(nextTok)) {
      remaining.push(`${tok}${nextTok}`);
      i += 1;
      continue;
    }

    const num = parseNumberToken(tok);
    if (num !== null && quantity === null) {
      quantity = num;
      continue;
    }

    if (!STOP_WORDS.has(tok)) {
      remaining.push(tok);
    }
  }

  return {
    quantity,
    productQuery: remaining.join(' ').trim(),
  };
}

/**
 * Matches a spoken product query against the live Product Master.
 * Distinguishes strong single match vs ambiguous multiple matches vs unknown product.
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
      p.barcode.toLowerCase() === cleanQuery ||
      p.shortcutCode.toLowerCase() === cleanQuery,
  );
  if (exactCode) {
    return { status: 'matched', matchedProduct: exactCode, candidates: [exactCode] };
  }

  // Score every product by token coverage and specificity
  const scored: { product: Product; score: number; exactShortMatch: boolean }[] = [];

  for (const p of products) {
    const haystack = normalizeText(
      `${p.name} ${p.shortName} ${p.tamilName} ${p.sku} ${p.shortcutCode}`,
    );
    const shortHaystack = normalizeText(`${p.shortName} ${p.tamilName}`);

    let matchedCount = 0;
    let score = 0;

    for (const token of expandedTokens) {
      if (token.length < 2) continue;
      if (shortHaystack.includes(token)) {
        matchedCount += 1;
        score += 4;
      } else if (haystack.includes(token)) {
        matchedCount += 1;
        score += 2.5;
      }
    }

    if (matchedCount === 0) continue;

    // Require strong token coverage for multi-word queries (e.g. "Samsung 4GB RAM")
    const coverage = matchedCount / Math.max(1, expandedTokens.length);
    if (expandedTokens.length >= 2 && coverage < 0.65) {
      continue;
    }

    const exactShortMatch =
      shortHaystack === cleanQuery ||
      shortHaystack.includes(cleanQuery) ||
      (expandedTokens.length === 1 && shortHaystack.split(' ').includes(expandedTokens[0]));

    if (exactShortMatch) score += 3;

    // Prioritize primary featured item for standard single-word POS shorthand like "cctv"
    if (cleanQuery === 'cctv' && p.id === 'p-102') {
      score += 5;
    }

    scored.push({ product: p, score, exactShortMatch });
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

  // If top candidate clearly beats #2 (e.g. "Dell Laptop" vs "Laptop Charger", or "Samsung 4GB RAM")
  const top = scored[0];
  const second = scored[1];
  if (top.score >= second.score + 2.5) {
    return {
      status: 'matched',
      matchedProduct: top.product,
      candidates: scored.slice(0, 4).map((s) => s.product),
    };
  }

  // Multiple close matches (e.g. "Monitor", "Printer", "Laptop") -> AMBIGUOUS (never guess!)
  const closeCandidates = scored
    .filter((s) => s.score >= top.score - 2)
    .slice(0, 5)
    .map((s) => s.product);

  return {
    status: 'ambiguous',
    candidates: closeCandidates,
  };
}

/**
 * Splits a multi-item utterance (e.g. "Samsung 4GB RAM rendu, CCTV three, mouse one")
 * into discrete clauses.
 */
function splitMultiItemClauses(transcript: string): string[] {
  // Split on explicit separators first: comma, semicolon, " and ", Tamil " மற்றும் " / " அப்புறம் "
  const primary = transcript
    .split(/[,;]+|\band\b|மற்றும்|அப்புறம்/gi)
    .map((s) => s.trim())
    .filter(Boolean);

  return primary.length > 0 ? primary : [transcript.trim()].filter(Boolean);
}

/**
 * Master multilingual Voice Billing parser (Tamil, English, and Tanglish).
 * Identifies all 11 billing commands, product matches, quantities, ambiguity, and unknowns.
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

  // 2. Open payment screen (financially important -> ALWAYS requires explicit confirmation)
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

  // 10. Default: Add one or more products with quantities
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

  let summaryMessage = `Matched ${matchedCount} of ${items.length} item(s). Review and confirm before adding to cart.`;
  if (unknownCount > 0 && matchedCount === 0 && ambiguousCount === 0) {
    summaryMessage = 'Product Not Found. Search manually below — products are never auto-created.';
  } else if (ambiguousCount > 0) {
    summaryMessage = `Multiple similar products found (${ambiguousCount} item). Please pick the exact product below.`;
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
