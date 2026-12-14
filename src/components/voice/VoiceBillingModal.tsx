import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Mic,
  MicOff,
  Minus,
  Plus,
  Search,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { BillSummary, CartItem, Customer, Product } from '../../types/billing';
import { HybridOperatingCondition } from '../../types/hybrid';
import {
  VoiceLanguageMode,
  VoiceMatchedLine,
  VoiceParseResult,
  VoiceUiState,
} from '../../types/voice';
import { formatCurrency } from '../../utils/billing';
import {
  GeminiVoiceFallbackProvider,
  parseVoiceUtterance,
  parseVoiceWithOptionalFallback,
} from '../../utils/voiceParser';

interface VoiceBillingModalProps {
  isOpen: boolean;
  products: Product[];
  customers: Customer[];
  cart: CartItem[];
  summary: BillSummary;
  hybridCondition: HybridOperatingCondition;
  voiceGeminiFallbackEnabled?: boolean;
  confirmLabel?: string;
  onAddItemsToCart: (entries: { product: Product; qty: number }[]) => void;
  onSetCartItemQty: (productId: string, qty: number) => void;
  onRemoveCartItem: (productId: string) => void;
  onRemoveLastCartItem: () => void;
  onSelectCustomer: (customer: Customer) => void;
  onHoldBill: () => void;
  onOpenPaymentScreen: () => void;
  onClose: () => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionErrorEventLike {
  error: string;
}
interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

const SAMPLE_PHRASES: { label: string; langTag: string; phrase: string; testId: string }[] = [
  {
    label: 'Demo: No Commas',
    langTag: 'Tanglish',
    phrase: 'samsung 4gb ram 2 cctv 3',
    testId: 'voice-sample-no-commas',
  },
  {
    label: 'Demo: Tanglish',
    langTag: 'Tanglish',
    phrase: 'router rendu keyboard moonu',
    testId: 'voice-sample-tanglish',
  },
  {
    label: 'Demo: Prefix Qty',
    langTag: 'English',
    phrase: '2 laptop 3 cctv',
    testId: 'voice-sample-prefix-qty',
  },
  {
    label: 'Demo: Tamil',
    langTag: 'Tamil',
    phrase: 'oru printer',
    testId: 'voice-sample-oru-printer',
  },
  {
    label: 'Demo: Tamil Qty',
    langTag: 'Tamil',
    phrase: 'இந்த product quantity மூன்று',
    testId: 'voice-sample-tamil-qty',
  },
  {
    label: 'Demo: Unknown',
    langTag: 'Not Found',
    phrase: 'Apple Watch two',
    testId: 'voice-sample-unknown',
  },
  {
    label: 'Demo: Payment',
    langTag: 'Confirm Guard',
    phrase: 'Open payment',
    testId: 'voice-sample-payment',
  },
];

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstanceLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstanceLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstanceLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export const VoiceBillingModal: React.FC<VoiceBillingModalProps> = ({
  isOpen,
  products,
  customers,
  cart,
  summary,
  hybridCondition,
  voiceGeminiFallbackEnabled = false,
  confirmLabel,
  onAddItemsToCart,
  onSetCartItemQty,
  onRemoveCartItem,
  onRemoveLastCartItem,
  onSelectCustomer,
  onHoldBill,
  onOpenPaymentScreen,
  onClose,
}) => {
  const [uiState, setUiState] = useState<VoiceUiState>('Ready to Listen');
  const [langMode, setLangMode] = useState<VoiceLanguageMode>('en-IN');
  const [transcript, setTranscript] = useState('');
  const [parseResult, setParseResult] = useState<VoiceParseResult | null>(null);
  const [draftLines, setDraftLines] = useState<VoiceMatchedLine[]>([]);
  const [inlineSearchByLine, setInlineSearchByLine] = useState<Record<string, string>>({});
  const [commandQtyInput, setCommandQtyInput] = useState<string>('');
  const [selectedCommandProduct, setSelectedCommandProduct] = useState<Product | null>(null);
  const [manualSearch, setManualSearch] = useState('');
  const [errorDetail, setErrorDetail] = useState('');
  const [addedFeedback, setAddedFeedback] = useState('');
  const [fallbackBusy, setFallbackBusy] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const speechApiAvailable = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);

  const lastCartProduct = useMemo(() => {
    if (cart.length === 0) return null;
    const last = cart[cart.length - 1];
    return products.find((p) => p.id === last.productId) ?? null;
  }, [cart, products]);

  const manualResults = useMemo(() => {
    const q = manualSearch.trim().toLowerCase();
    if (!q) return products.slice(0, 6);
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.shortName.toLowerCase().includes(q) ||
          p.tamilName.toLowerCase().includes(q) ||
          p.plu.includes(q) ||
          p.barcode.includes(q),
      )
      .slice(0, 8);
  }, [manualSearch, products]);

  useEffect(() => {
    if (!isOpen) {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      return;
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('keydown', handleEsc);
      recognitionRef.current?.abort();
      recognitionRef.current = null;
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isOfflineEnv =
    hybridCondition === 'OFFLINE_INDEPENDENT' ||
    (typeof navigator !== 'undefined' && !navigator.onLine);

  const resetVoiceSession = () => {
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    setTranscript('');
    setParseResult(null);
    setDraftLines([]);
    setInlineSearchByLine({});
    setCommandQtyInput('');
    setSelectedCommandProduct(null);
    setErrorDetail('');
    setAddedFeedback('');
    setUiState('Ready to Listen');
  };

  const applyParsedResult = (result: VoiceParseResult) => {
    setParseResult(result);

    if (result.commandType === 'CLEAR_VOICE_INPUT') {
      resetVoiceSession();
      return;
    }

    if (result.commandType === 'SHOW_BILL_TOTAL') {
      setUiState('Speech Recognized');
      return;
    }

    if (result.commandType === 'ADD_ITEMS') {
      setDraftLines(result.items);
      const initSearch: Record<string, string> = {};
      for (const item of result.items) {
        if (item.status === 'unknown') {
          initSearch[item.id] = item.extractedProductText;
        }
      }
      setInlineSearchByLine(initSearch);

      const hasAmbiguous = result.items.some((i) => i.status === 'ambiguous');
      const allUnknown =
        result.items.length > 0 && result.items.every((i) => i.status === 'unknown');

      if (allUnknown) {
        setUiState('Unknown Product');
      } else if (hasAmbiguous) {
        setUiState('Ambiguous Product');
      } else {
        setUiState('Product Preview');
      }
      return;
    }

    if (
      result.commandType === 'SET_ITEM_QTY' ||
      result.commandType === 'INCREASE_QTY' ||
      result.commandType === 'DECREASE_QTY' ||
      result.commandType === 'REMOVE_SELECTED_ITEM'
    ) {
      setSelectedCommandProduct(result.targetProduct ?? null);
      setCommandQtyInput(
        result.quantityDeltaOrValue !== undefined && result.quantityDeltaOrValue !== null
          ? String(result.quantityDeltaOrValue)
          : '',
      );
      if (!result.targetProduct && (result.targetCandidates?.length ?? 0) > 1) {
        setUiState('Ambiguous Product');
      } else if (!result.targetProduct && result.targetQuery) {
        setUiState('Unknown Product');
      } else {
        setUiState('Confirmation Required');
      }
      return;
    }

    if (result.requiresConfirmation) {
      setUiState('Confirmation Required');
      return;
    }

    setUiState('Recognition Failed');
    setErrorDetail('Could not understand that command. Cart was not modified.');
  };

  const evaluateTranscript = (spokenText: string) => {
    const clean = spokenText.trim();
    if (!clean) {
      setUiState('Recognition Failed');
      setErrorDetail('No speech words were captured. Cart was not modified.');
      return;
    }

    setTranscript(clean);
    setErrorDetail('');
    setAddedFeedback('');
    setUiState('Matching Products');

    const localResult = parseVoiceUtterance({
      transcript: clean,
      products,
      customers,
      selectedProduct: lastCartProduct,
    });
    applyParsedResult(localResult);

    // Optional Gemini fallback ONLY when explicitly enabled in Admin Settings (OFF by default)
    if (
      voiceGeminiFallbackEnabled &&
      !isOfflineEnv &&
      localResult.commandType === 'ADD_ITEMS' &&
      localResult.items.some((i) => i.status === 'unknown')
    ) {
      setFallbackBusy(true);
      void parseVoiceWithOptionalFallback({
        transcript: clean,
        products,
        customers,
        selectedProduct: lastCartProduct,
        fallbackEnabled: true,
        fallbackProvider: new GeminiVoiceFallbackProvider(),
      })
        .then((enhanced) => {
          applyParsedResult(enhanced);
        })
        .finally(() => setFallbackBusy(false));
    }
  };

  const handleStartMicrophone = () => {
    setErrorDetail('');
    setAddedFeedback('');

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setUiState('Recognition Failed');
      setErrorDetail(
        'This browser does not support Web Speech API voice capture. Type or dictate into the text box below instead.',
      );
      return;
    }

    try {
      recognitionRef.current?.abort();
      const rec = new Ctor();
      rec.lang = langMode;
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        setUiState('Listening');
      };
      rec.onresult = (event) => {
        const text = event.results?.[0]?.[0]?.transcript || '';
        if (text.trim()) {
          evaluateTranscript(text);
        } else {
          setUiState('Recognition Failed');
          setErrorDetail('Speech was unclear. Please try again or type into the box below.');
        }
      };
      rec.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setUiState('Microphone Permission Denied');
          setErrorDetail(
            'Microphone access was denied by the browser. Allow microphone permission in browser settings or use the text box below.',
          );
        } else {
          setUiState('Recognition Failed');
          setErrorDetail(
            event.error === 'network'
              ? 'Speech recognition service unavailable offline. Type items into the text box or use manual search below.'
              : `Speech recognition stopped (${event.error}). Cart was not modified.`,
          );
        }
      };
      rec.onend = () => {
        setUiState((prev) => (prev === 'Listening' ? 'Ready to Listen' : prev));
      };

      recognitionRef.current = rec;
      rec.start();
      setUiState('Listening');
    } catch {
      setUiState('Recognition Failed');
      setErrorDetail('Unable to start microphone capture. Cart was not modified.');
    }
  };

  const handleStopMicrophone = () => {
    recognitionRef.current?.stop();
    if (uiState === 'Listening') {
      setUiState('Ready to Listen');
    }
  };

  const handleSelectCandidateForLine = (lineId: string, product: Product) => {
    setDraftLines((prev) => {
      const next = prev.map((line) =>
        line.id === lineId
          ? {
              ...line,
              matchedProduct: product,
              quantity: line.quantity && line.quantity > 0 ? line.quantity : 1,
              status: 'matched' as const,
            }
          : line,
      );
      const stillAmbiguous = next.some((l) => l.status === 'ambiguous');
      const allUnknown = next.length > 0 && next.every((l) => l.status === 'unknown');
      if (!stillAmbiguous && !allUnknown) {
        setUiState('Product Preview');
      }
      return next;
    });
  };

  const handleUpdateLineQty = (lineId: string, nextQty: number | null) => {
    setDraftLines((prev) =>
      prev.map((line) => {
        if (line.id !== lineId) return line;
        const validQty = nextQty !== null && nextQty > 0 ? nextQty : null;
        return {
          ...line,
          quantity: validQty,
          status:
            line.matchedProduct && validQty !== null
              ? 'matched'
              : line.matchedProduct
                ? 'needs_qty'
                : line.status,
        };
      }),
    );
  };

  const handleRemoveDraftLine = (lineId: string) => {
    setDraftLines((prev) => prev.filter((l) => l.id !== lineId));
  };

  const handleManualAddToPreview = (product: Product) => {
    setDraftLines((prev) => [
      ...prev.filter((l) => l.status !== 'unknown'),
      {
        id: `vmanual-${Date.now()}`,
        rawPhrase: `Quick search: ${product.shortName}`,
        extractedProductText: product.shortName,
        quantity: 1,
        status: 'matched',
        matchedProduct: product,
        candidateProducts: [product],
      },
    ]);
    setParseResult((prev) =>
      prev && prev.commandType === 'ADD_ITEMS'
        ? prev
        : {
            rawTranscript: transcript || product.shortName,
            commandType: 'ADD_ITEMS',
            requiresConfirmation: true,
            items: [],
            summaryMessage: 'Selected via quick search. Confirm quantity to add.',
          },
    );
    setUiState('Product Preview');
  };

  const confirmableLines = draftLines.filter(
    (l) => l.status === 'matched' && l.matchedProduct && l.quantity && l.quantity > 0,
  );
  const unresolvedLineCount = draftLines.length - confirmableLines.length;

  const handleConfirmAddToCart = () => {
    if (confirmableLines.length === 0) return;
    onAddItemsToCart(
      confirmableLines.map((l) => ({
        product: l.matchedProduct!,
        qty: l.quantity!,
      })),
    );
    const labelList = confirmableLines
      .map((l) => `${l.matchedProduct!.shortName} × ${l.quantity}`)
      .join(', ');
    setAddedFeedback(`Added: ${labelList}`);
    setDraftLines([]);
    setUiState('Added to Cart');
  };

  const handleConfirmCommand = () => {
    if (!parseResult) return;

    switch (parseResult.commandType) {
      case 'OPEN_PAYMENT':
        if (cart.length === 0) {
          setErrorDetail('Add at least one item before opening the Payment screen.');
          setUiState('Recognition Failed');
          return;
        }
        onClose();
        onOpenPaymentScreen();
        return;

      case 'HOLD_BILL':
        onHoldBill();
        setAddedFeedback('Current bill placed on Hold.');
        setUiState('Added to Cart');
        return;

      case 'REMOVE_LAST_ITEM':
        if (cart.length === 0) {
          setErrorDetail('Cart is already empty.');
          setUiState('Recognition Failed');
          return;
        }
        onRemoveLastCartItem();
        setAddedFeedback('Removed last added item from the bill.');
        setUiState('Added to Cart');
        return;

      case 'REMOVE_SELECTED_ITEM':
        if (!selectedCommandProduct) return;
        onRemoveCartItem(selectedCommandProduct.id);
        setAddedFeedback(`Removed ${selectedCommandProduct.shortName} from the bill.`);
        setUiState('Added to Cart');
        return;

      case 'SET_ITEM_QTY': {
        const qtyVal = parseInt(commandQtyInput, 10);
        if (!selectedCommandProduct || !Number.isFinite(qtyVal) || qtyVal <= 0) {
          setErrorDetail('Please select a product and enter a valid positive quantity.');
          return;
        }
        const inCart = cart.find((c) => c.productId === selectedCommandProduct.id);
        if (inCart) {
          onSetCartItemQty(selectedCommandProduct.id, qtyVal);
        } else {
          onAddItemsToCart([{ product: selectedCommandProduct, qty: qtyVal }]);
        }
        setAddedFeedback(`Updated ${selectedCommandProduct.shortName} quantity to ${qtyVal}.`);
        setUiState('Added to Cart');
        return;
      }

      case 'INCREASE_QTY': {
        const delta = parseInt(commandQtyInput, 10) || 1;
        if (!selectedCommandProduct) return;
        const existing = cart.find((c) => c.productId === selectedCommandProduct.id);
        if (existing) {
          onSetCartItemQty(selectedCommandProduct.id, existing.qty + delta);
        } else {
          onAddItemsToCart([{ product: selectedCommandProduct, qty: delta }]);
        }
        setAddedFeedback(`Increased ${selectedCommandProduct.shortName} by ${delta}.`);
        setUiState('Added to Cart');
        return;
      }

      case 'DECREASE_QTY': {
        const delta = parseInt(commandQtyInput, 10) || 1;
        if (!selectedCommandProduct) return;
        const existing = cart.find((c) => c.productId === selectedCommandProduct.id);
        if (existing) {
          onSetCartItemQty(selectedCommandProduct.id, Math.max(0, existing.qty - delta));
          setAddedFeedback(`Decreased ${selectedCommandProduct.shortName} by ${delta}.`);
          setUiState('Added to Cart');
        }
        return;
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="voice-billing-title"
      data-testid="voice-billing-modal"
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-3xl max-h-[92vh] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="voice-billing-title" className="text-sm sm:text-base font-bold text-slate-900">
                Voice Billing / குரல் பில்லிங் (Tamil · English · Tanglish)
              </h2>
              <span
                data-testid="voice-ui-state"
                className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-bold ${
                  uiState === 'Listening'
                    ? 'bg-blue-100 text-blue-800'
                    : uiState === 'Added to Cart'
                      ? 'bg-emerald-100 text-emerald-800'
                      : uiState === 'Unknown Product' ||
                          uiState === 'Recognition Failed' ||
                          uiState === 'Microphone Permission Denied'
                        ? 'bg-red-100 text-red-800'
                        : uiState === 'Ambiguous Product' || uiState === 'Confirmation Required'
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-slate-100 text-slate-700'
                }`}
              >
                {uiState}
              </span>
              {voiceGeminiFallbackEnabled && (
                <span className="inline-flex items-center gap-1 rounded-md bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-800">
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  AI Fallback On
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Speak multiple items naturally without commas (e.g. &ldquo;samsung 4gb ram 2 cctv 3&rdquo;
              or &ldquo;router rendu keyboard moonu&rdquo;). Always confirms before adding.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice billing"
            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 overflow-y-auto ks-scroll-y space-y-4 flex-1">
          {/* Browser Speech Support Fallback Notice */}
          {!speechApiAvailable && (
            <div
              data-testid="voice-unsupported-browser-notice"
              className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <span className="font-bold">Browser Speech Recognition Unavailable: </span>
                This browser does not expose the Web Speech API. Type or paste spoken items directly
                in the text box below (supports Tamil, Tanglish, and English without commas).
              </div>
            </div>
          )}

          {/* Offline Notice */}
          {isOfflineEnv && (
            <div
              data-testid="voice-offline-notice"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2"
            >
              <WifiOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <span className="font-bold">Offline Mode: </span>
                On-device matching works offline. Live browser mic speech may require internet or
                installed speech packs — text input below always works offline.
              </div>
            </div>
          )}

          {/* Primary Microphone Capture Bar + Language Selector */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="voice-mic-toggle-btn"
                  onClick={uiState === 'Listening' ? handleStopMicrophone : handleStartMicrophone}
                  className={`h-10 px-4 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
                    uiState === 'Listening'
                      ? 'bg-red-600 hover:bg-red-700 text-white'
                      : 'bg-blue-700 hover:bg-blue-800 text-white'
                  }`}
                >
                  {uiState === 'Listening' ? (
                    <>
                      <MicOff className="w-4 h-4" aria-hidden="true" />
                      <span>Stop Listening</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-4 h-4" aria-hidden="true" />
                      <span>Start Voice Capture</span>
                    </>
                  )}
                </button>

                <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg">
                  <button
                    type="button"
                    data-testid="voice-lang-en"
                    onClick={() => setLangMode('en-IN')}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                      langMode === 'en-IN'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    en-IN (English / Tanglish)
                  </button>
                  <button
                    type="button"
                    data-testid="voice-lang-ta"
                    onClick={() => setLangMode('ta-IN')}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                      langMode === 'ta-IN'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    ta-IN (தமிழ்)
                  </button>
                </div>
              </div>

              <button
                type="button"
                data-testid="voice-clear-btn"
                onClick={resetVoiceSession}
                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Clear
              </button>
            </div>

            {/* Recognized Text / Text-box Fallback Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                evaluateTranscript(transcript);
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <label htmlFor="voice-transcript-input" className="sr-only">
                Recognized speech or typed phrase
              </label>
              <input
                id="voice-transcript-input"
                data-testid="voice-transcript-input"
                type="text"
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                placeholder='Speak or type e.g. "samsung 4gb ram 2 cctv 3" or "router rendu keyboard moonu"'
                className="w-full sm:flex-1 min-h-[40px] py-2 px-3 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                data-testid="voice-parse-btn"
                className="h-10 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                {fallbackBusy ? 'Matching...' : 'Match Speech'}
              </button>
            </form>

            {/* Recognized Text Highlight Banner */}
            {parseResult?.rawTranscript && (
              <div
                data-testid="voice-recognized-text-box"
                className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-950"
              >
                <span className="font-bold text-blue-800">Recognized Text: </span>
                <span className="font-mono">&ldquo;{parseResult.rawTranscript}&rdquo;</span>
              </div>
            )}

            {/* Demo Sample Phrases (Clearly labelled Demo) */}
            <div>
              <div className="text-[11px] text-slate-500 mb-1.5">
                Demo Voice Phrases (click to test multi-item, Tanglish, Tamil &amp; disambiguation):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SAMPLE_PHRASES.map((sp) => (
                  <button
                    key={sp.testId}
                    type="button"
                    data-testid={sp.testId}
                    onClick={() => evaluateTranscript(sp.phrase)}
                    className="min-h-[28px] py-1 px-2.5 rounded-lg border border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50 text-[11px] font-medium text-slate-700 text-left cursor-pointer"
                  >
                    <span className="font-semibold text-slate-900">{sp.label}:</span>{' '}
                    <span className="text-slate-500">{sp.phrase}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Error Panel */}
          {(uiState === 'Microphone Permission Denied' || uiState === 'Recognition Failed') && (
            <div
              data-testid="voice-error-panel"
              className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-900 space-y-1.5"
            >
              <div className="flex items-center gap-2 font-bold">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
                <span>{uiState}</span>
              </div>
              <p className="text-red-800">{errorDetail}</p>
            </div>
          )}

          {/* Added Feedback */}
          {uiState === 'Added to Cart' && addedFeedback && (
            <div
              data-testid="voice-added-panel"
              className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                <span>{addedFeedback}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetVoiceSession}
                  className="h-8 px-3 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-900 font-semibold cursor-pointer"
                >
                  Speak Next
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          )}

          {/* Bill Total Query */}
          {parseResult?.commandType === 'SHOW_BILL_TOTAL' && (
            <div
              data-testid="voice-bill-total-card"
              className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <div className="text-xs font-semibold text-blue-800">Current Bill Total</div>
                <div className="font-mono tabular-nums text-2xl font-extrabold text-slate-900 mt-0.5">
                  {formatCurrency(summary.grandTotal)}
                </div>
                <div className="text-xs text-slate-600 mt-0.5">
                  {summary.itemCount} line item(s) · {summary.totalQty} total qty
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
              >
                Back to Cart
              </button>
            </div>
          )}

          {/* ADD_ITEMS Preview with Status Chips (Matched / Pick one / Not found) + Inline Quick-Search */}
          {parseResult?.commandType === 'ADD_ITEMS' && draftLines.length > 0 && (
            <div
              data-testid="voice-product-preview"
              className="rounded-xl border border-slate-200 bg-white overflow-hidden"
            >
              <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-900">
                    Parsed Items — Review &amp; Confirm / உறுதிப்படுத்தவும்
                  </h3>
                  <p className="text-[11px] text-slate-500">{parseResult.summaryMessage}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                  <span className="rounded bg-emerald-100 text-emerald-800 px-2 py-0.5">
                    {confirmableLines.length} matched
                  </span>
                  {unresolvedLineCount > 0 && (
                    <span className="rounded bg-amber-100 text-amber-900 px-2 py-0.5">
                      {unresolvedLineCount} pending
                    </span>
                  )}
                </div>
              </div>

              <div className="divide-y divide-slate-100">
                {draftLines.map((line) => {
                  const chipLabel =
                    line.status === 'matched'
                      ? 'Matched'
                      : line.status === 'ambiguous'
                        ? 'Pick one'
                        : line.status === 'needs_qty'
                          ? 'Set qty'
                          : 'Not found';
                  const chipClass =
                    line.status === 'matched'
                      ? 'bg-emerald-100 text-emerald-800'
                      : line.status === 'ambiguous' || line.status === 'needs_qty'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-rose-100 text-rose-800';

                  const rowQuery = (inlineSearchByLine[line.id] ?? '').trim().toLowerCase();
                  const inlineMatches =
                    line.status === 'unknown'
                      ? products
                          .filter((p) => {
                            if (!rowQuery) return true;
                            return (
                              p.name.toLowerCase().includes(rowQuery) ||
                              p.shortName.toLowerCase().includes(rowQuery) ||
                              p.tamilName.toLowerCase().includes(rowQuery) ||
                              p.shortcutCode.toLowerCase().includes(rowQuery) ||
                              p.barcode.toLowerCase().includes(rowQuery)
                            );
                          })
                          .slice(0, 4)
                      : [];

                  return (
                    <div
                      key={line.id}
                      data-testid={`voice-preview-row-${line.status}`}
                      className="p-3.5 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              data-testid={`voice-chip-${line.status}`}
                              className={`rounded-md px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide ${chipClass}`}
                            >
                              {chipLabel}
                            </span>
                            {line.matchedProduct ? (
                              <span className="text-xs font-bold text-slate-900">
                                {line.matchedProduct.shortName}{' '}
                                <span className="font-normal text-slate-500">
                                  ({line.matchedProduct.name})
                                </span>
                              </span>
                            ) : (
                              <span className="text-xs font-bold text-slate-900">
                                &ldquo;{line.extractedProductText}&rdquo;
                              </span>
                            )}
                          </div>

                          <div className="text-[11px] text-slate-500 font-mono mt-1">
                            Spoken: &ldquo;{line.rawPhrase}&rdquo;
                            {line.matchedProduct && (
                              <>
                                {' '}
                                · {formatCurrency(line.matchedProduct.price)} /{' '}
                                {line.matchedProduct.unit} · Stock: {line.matchedProduct.stock}
                              </>
                            )}
                          </div>
                        </div>

                        {/* Editable Quantity + Remove */}
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              aria-label="Decrease quantity"
                              onClick={() =>
                                handleUpdateLineQty(line.id, Math.max(1, (line.quantity ?? 1) - 1))
                              }
                              className="w-7 h-7 rounded-md border border-slate-300 bg-white hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                            >
                              <Minus className="w-3 h-3" aria-hidden="true" />
                            </button>
                            <input
                              type="number"
                              min={1}
                              aria-label={`Quantity for ${line.extractedProductText}`}
                              value={line.quantity ?? ''}
                              placeholder="?"
                              onChange={(e) => {
                                const parsed = parseInt(e.target.value, 10);
                                handleUpdateLineQty(line.id, Number.isFinite(parsed) ? parsed : null);
                              }}
                              className={`w-12 h-7 text-center font-mono text-xs font-bold rounded-md border ${
                                line.quantity === null
                                  ? 'border-amber-500 bg-amber-50 text-amber-900'
                                  : 'border-slate-300 bg-white text-slate-900'
                              }`}
                            />
                            <button
                              type="button"
                              aria-label="Increase quantity"
                              onClick={() =>
                                handleUpdateLineQty(line.id, (line.quantity ?? 0) + 1)
                              }
                              className="w-7 h-7 rounded-md border border-slate-300 bg-white hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                            >
                              <Plus className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </div>

                          <button
                            type="button"
                            aria-label={`Remove ${line.extractedProductText}`}
                            onClick={() => handleRemoveDraftLine(line.id)}
                            className="w-7 h-7 rounded-md hover:bg-red-50 text-slate-400 hover:text-red-600 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {/* Ambiguous Disambiguation Picker (Top 5 candidates, never auto-picked) */}
                      {line.status === 'ambiguous' && line.candidateProducts && (
                        <div
                          data-testid="voice-ambiguous-options"
                          className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1"
                        >
                          {line.candidateProducts.slice(0, 5).map((cand) => (
                            <button
                              key={cand.id}
                              type="button"
                              data-testid={`voice-pick-candidate-${cand.id}`}
                              onClick={() => handleSelectCandidateForLine(line.id, cand)}
                              className="p-2 rounded-lg border border-amber-300 bg-amber-50/70 hover:bg-blue-50 hover:border-blue-500 text-left transition-colors cursor-pointer"
                            >
                              <div className="text-xs font-bold text-slate-900 truncate">
                                {cand.shortName} — {cand.name}
                              </div>
                              <div className="text-[11px] font-mono text-slate-600">
                                {formatCurrency(cand.price)} · Stock: {cand.stock} {cand.unit}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Not Found Row -> Inline Quick-Search (Never auto-creates product) */}
                      {line.status === 'unknown' && (
                        <div
                          data-testid="voice-not-found-quick-search"
                          className="rounded-lg border border-rose-200 bg-rose-50/50 p-2.5 space-y-2"
                        >
                          <div className="relative">
                            <Search
                              className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                              aria-hidden="true"
                            />
                            <input
                              type="text"
                              value={inlineSearchByLine[line.id] ?? ''}
                              onChange={(e) =>
                                setInlineSearchByLine((prev) => ({
                                  ...prev,
                                  [line.id]: e.target.value,
                                }))
                              }
                              placeholder="Quick-search catalog to match this item..."
                              className="w-full h-8 pl-8 pr-2.5 rounded-md border border-slate-300 bg-white text-xs text-slate-900"
                            />
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {inlineMatches.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => handleSelectCandidateForLine(line.id, p)}
                                className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:border-blue-500 hover:bg-blue-50 text-[11px] font-semibold text-slate-800 cursor-pointer"
                              >
                                {p.shortName} · {formatCurrency(p.price)}
                              </button>
                            ))}
                            {inlineMatches.length === 0 && (
                              <span className="text-[11px] text-slate-500">
                                No catalog items match &ldquo;{inlineSearchByLine[line.id]}&rdquo;.
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="px-3.5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-600">
                  Only matched items with valid quantity will be added.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={resetVoiceSession}
                    className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="voice-confirm-add-btn"
                    disabled={confirmableLines.length === 0}
                    onClick={handleConfirmAddToCart}
                    className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {confirmLabel
                        ? `${confirmLabel} (${confirmableLines.length})`
                        : `Add all confirmed (${confirmableLines.length})`}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Confirmation Card for Billing Commands */}
          {parseResult &&
            parseResult.commandType !== 'ADD_ITEMS' &&
            parseResult.commandType !== 'SHOW_BILL_TOTAL' &&
            parseResult.commandType !== 'CLEAR_VOICE_INPUT' &&
            uiState !== 'Added to Cart' && (
              <div
                data-testid="voice-command-confirm-card"
                className="rounded-xl border border-amber-300 bg-amber-50/60 p-4 space-y-3"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle
                    className="w-4 h-4 text-amber-700 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Confirmation Required — {parseResult.commandType.replace(/_/g, ' ')}
                    </div>
                    <p className="text-xs text-slate-700 mt-0.5">{parseResult.summaryMessage}</p>
                  </div>
                </div>

                {parseResult.commandType === 'SEARCH_CUSTOMER' && (
                  <div className="space-y-1.5">
                    {(parseResult.matchedCustomers ?? []).map((cust) => (
                      <button
                        key={cust.id}
                        type="button"
                        onClick={() => {
                          onSelectCustomer(cust);
                          setAddedFeedback(`Customer switched to ${cust.name} (cart preserved).`);
                          setUiState('Added to Cart');
                        }}
                        className="w-full p-2.5 rounded-lg border border-slate-200 bg-white hover:border-blue-500 text-left flex items-center justify-between text-xs cursor-pointer"
                      >
                        <div>
                          <div className="font-bold text-slate-900">{cust.name}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {cust.phone || 'No mobile'} {cust.gstin ? `· ${cust.gstin}` : ''}
                          </div>
                        </div>
                        <span className="text-blue-700 font-semibold">Select Customer</span>
                      </button>
                    ))}
                  </div>
                )}

                {(parseResult.commandType === 'SET_ITEM_QTY' ||
                  parseResult.commandType === 'INCREASE_QTY' ||
                  parseResult.commandType === 'DECREASE_QTY' ||
                  parseResult.commandType === 'REMOVE_SELECTED_ITEM') && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-white p-3 rounded-lg border border-amber-200">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Target Product
                      </label>
                      <select
                        value={selectedCommandProduct?.id ?? ''}
                        onChange={(e) => {
                          const p = products.find((x) => x.id === e.target.value) ?? null;
                          setSelectedCommandProduct(p);
                        }}
                        className="w-full h-8 px-2 rounded-md border border-slate-300 text-xs bg-white"
                      >
                        <option value="">-- Select Product --</option>
                        {products.slice(0, 20).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.shortName} ({formatCurrency(p.price)})
                          </option>
                        ))}
                      </select>
                    </div>
                    {parseResult.commandType !== 'REMOVE_SELECTED_ITEM' && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Confirmed Quantity
                        </label>
                        <input
                          type="number"
                          min={1}
                          data-testid="voice-command-qty-input"
                          value={commandQtyInput}
                          onChange={(e) => setCommandQtyInput(e.target.value)}
                          className="w-full h-8 px-2.5 rounded-md border border-slate-300 font-mono text-xs font-bold"
                        />
                      </div>
                    )}
                  </div>
                )}

                {parseResult.commandType !== 'SEARCH_CUSTOMER' && (
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={resetVoiceSession}
                      className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      data-testid="voice-confirm-command-btn"
                      onClick={handleConfirmCommand}
                      className="h-8 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer"
                    >
                      Confirm Action
                    </button>
                  </div>
                )}
              </div>
            )}

          {/* Always-Ready Manual Product Search Fallback */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-slate-800">
                Manual Product Search / தேடல் (Same Cart)
              </h3>
              <span className="text-[11px] text-slate-500">Never auto-creates unknown items</span>
            </div>
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                data-testid="voice-manual-search-input"
                value={manualSearch}
                onChange={(e) => setManualSearch(e.target.value)}
                placeholder="Search by product name, Tamil name, PLU, or barcode..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {manualResults.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleManualAddToPreview(p)}
                  className="p-2 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/50 text-left flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {p.shortName}
                    </div>
                    <div className="text-[10.5px] text-slate-500 truncate">
                      {p.tamilName} · #{p.plu}
                    </div>
                  </div>
                  <span className="font-mono text-xs font-bold text-blue-700 shrink-0">
                    {formatCurrency(p.price)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
