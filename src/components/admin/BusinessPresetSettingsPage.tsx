import React from 'react';
import {
  AlertTriangle,
  ChefHat,
  CheckCircle2,
  Monitor,
  ShieldCheck,
  Store,
} from 'lucide-react';
import {
  BusinessFeatureFlags,
  BusinessInvoiceConfig,
  BusinessPresetType,
  StockDeductionTrigger,
} from '../../types/adminSettings';
import { createFeatureFlagsForPreset } from '../../utils/adminSettings';

interface BusinessPresetSettingsPageProps {
  business: BusinessInvoiceConfig;
  onUpdateFeatureFlags: (patch: Partial<BusinessFeatureFlags>) => void;
}

const PRESET_CARDS: {
  id: BusinessPresetType;
  title: string;
  tamilTitle: string;
  description: string;
  highlights: string[];
  icon: React.FC<{ className?: string }>;
}[] = [
  {
    id: 'computer_shop',
    title: 'Computer Shop / Electronics',
    tamilTitle: 'கணினி & எலக்ட்ரானிக்ஸ் கடை',
    description:
      'Direct stock items + services only. Recipe & raw material UI stays hidden. Negative stock OFF by default.',
    highlights: ['Single Item form + "Sell this item" toggle', 'Recipe UI hidden', 'Negative stock blocked'],
    icon: Monitor,
  },
  {
    id: 'retail',
    title: 'Retail / Supermart',
    tamilTitle: 'ரீடெயில் & சூப்பர்மார்ட்',
    description:
      'Fast direct barcode & SKU billing with unit conversions (box↔nos, kg↔g). Recipe UI hidden.',
    highlights: ['Direct stock items only', 'Multi-unit conversions', 'Negative stock blocked'],
    icon: Store,
  },
  {
    id: 'restaurant',
    title: 'Restaurant / Hotel',
    tamilTitle: 'உணவகம் / ஹோட்டல்',
    description:
      'Enables Raw Materials, Recipe Menu Items, Half/Full portion variants, auto ingredient deduction & wastage.',
    highlights: ['Raw materials + Recipe builder', 'Can-make portion count', 'Negative stock allowed with warning'],
    icon: ChefHat,
  },
];

export const BusinessPresetSettingsPage: React.FC<BusinessPresetSettingsPageProps> = ({
  business,
  onUpdateFeatureFlags,
}) => {
  const flags = business.featureFlags;

  const handleSelectPreset = (preset: BusinessPresetType) => {
    const presetDefaults = createFeatureFlagsForPreset(preset);
    onUpdateFeatureFlags(presetDefaults);
  };

  return (
    <div data-testid="business-presets-page" className="space-y-4">
      {/* Non-destructive guarantee notice */}
      <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 flex items-start gap-2.5 text-xs text-blue-950">
        <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
        <div>
          <div className="font-bold">
            Presets are safe Feature Flags / அம்ச அமைப்புகள் — Zero Data Deletion
          </div>
          <p className="text-blue-900/90 mt-0.5">
            Switching business presets or turning off Raw Materials / Recipes only hides those UI
            sections for <strong>{business.businessName}</strong>. Existing items, recipes, stock
            movements, and bills are never deleted.
          </p>
        </div>
      </div>

      {/* Business Type Preset Cards */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Business Type Preset / வணிக வகை அமைப்பு
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Choose the default workflow for <strong>{business.businessName}</strong>.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {PRESET_CARDS.map((card) => {
            const Icon = card.icon;
            const active = flags.presetType === card.id;
            return (
              <button
                key={card.id}
                type="button"
                data-testid={`preset-card-${card.id}`}
                onClick={() => handleSelectPreset(card.id)}
                className={`text-left rounded-xl border p-3.5 transition cursor-pointer flex flex-col justify-between ${
                  active
                    ? 'border-blue-600 bg-blue-50/60 ring-2 ring-blue-600/20'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                        active ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    {active && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Active</span>
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-bold text-slate-900">{card.title}</div>
                  <div className="text-[11px] text-slate-500">{card.tamilTitle}</div>
                  <p className="text-[11px] text-slate-600 mt-2 leading-relaxed">
                    {card.description}
                  </p>
                </div>
                <ul className="mt-3 pt-2.5 border-t border-slate-200/70 space-y-1 text-[11px] text-slate-700">
                  {card.highlights.map((h) => (
                    <li key={h} className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </button>
            );
          })}
        </div>
      </div>

      {/* Granular Feature Flags & Stock Behavior */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <h3 className="text-sm font-bold text-slate-900">
          Feature Flags &amp; Stock Deduction Rules / இருப்பு &amp; சமையல் விதிகள்
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <label className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3 cursor-pointer hover:bg-slate-50">
            <div>
              <div className="font-bold text-slate-900">
                Enable Raw Materials / மூலப்பொருட்கள்
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Show stock-only items (hidden from billing) and purchase/stock/usage unit conversions.
              </div>
            </div>
            <input
              type="checkbox"
              data-testid="flag-enable-raw-materials"
              checked={flags.enableRawMaterials}
              onChange={(e) => onUpdateFeatureFlags({ enableRawMaterials: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
            />
          </label>

          <label className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3 cursor-pointer hover:bg-slate-50">
            <div>
              <div className="font-bold text-slate-900">
                Enable Recipes &amp; Dish Costing / சமையல் செய்முறை
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Show recipe builder, wastage %, auto ingredient deduction, and dish profit reports.
              </div>
            </div>
            <input
              type="checkbox"
              data-testid="flag-enable-recipes"
              checked={flags.enableRecipes}
              onChange={(e) => onUpdateFeatureFlags({ enableRecipes: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
            />
          </label>

          <label className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3 cursor-pointer hover:bg-slate-50">
            <div>
              <div className="font-bold text-slate-900">
                Enable Portion Variants (Half / Full) / பகுதி அளவுகள்
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Allow quick creation of Half / Full variants as separate sale items with own recipe quantities.
              </div>
            </div>
            <input
              type="checkbox"
              data-testid="flag-enable-portion-variants"
              checked={flags.enablePortionVariants}
              onChange={(e) => onUpdateFeatureFlags({ enablePortionVariants: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
            />
          </label>

          <label className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/40 p-3 cursor-pointer hover:bg-amber-50">
            <div>
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                <span>Allow Negative Stock / எதிர்மறை இருப்பு அனுமதி</span>
              </div>
              <div className="text-[11px] text-slate-600 mt-0.5">
                Default ON for Restaurants (shows visible warning), OFF for Retail / Computer Shops
                (blocks checkout atomically).
              </div>
            </div>
            <input
              type="checkbox"
              data-testid="flag-allow-negative-stock"
              checked={flags.allowNegativeStock}
              onChange={(e) => onUpdateFeatureFlags({ allowNegativeStock: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-amber-600"
            />
          </label>
        </div>

        {/* Stock Deduction Timing & Default Recipe Markup */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-100 text-xs">
          <div>
            <label className="block font-bold text-slate-800 mb-1">
              Stock Deduction Timing / இருப்பு கழிப்பு நேரம்
            </label>
            <select
              data-testid="select-stock-deduction-trigger"
              value={flags.stockDeductionTrigger}
              onChange={(e) =>
                onUpdateFeatureFlags({
                  stockDeductionTrigger: e.target.value as StockDeductionTrigger,
                })
              }
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
            >
              <option value="bill_save">
                Deduct on Bill Save / பில் சேமிக்கும்போது கழி (Immediate)
              </option>
              <option value="kot_confirm">
                Deduct on KOT Confirm / KOT உறுதிப்படுத்தும்போது (Future KOT Ready)
              </option>
            </select>
            <p className="text-[11px] text-slate-500 mt-1">
              When set to KOT Confirm, bill checkout saves frozen cost snapshots without deducting
              kitchen stock twice.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-bold text-slate-800 mb-1">
                Recipe Margin Type
              </label>
              <select
                value={flags.defaultRecipeMarginType}
                onChange={(e) =>
                  onUpdateFeatureFlags({
                    defaultRecipeMarginType: e.target.value as 'percent' | 'flat',
                  })
                }
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
              >
                <option value="percent">Percent (%)</option>
                <option value="flat">Flat Markup (₹)</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-800 mb-1">
                Default Markup / லாபம்
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={flags.defaultRecipeMarginValue}
                onChange={(e) =>
                  onUpdateFeatureFlags({
                    defaultRecipeMarginValue: Math.max(0, parseFloat(e.target.value) || 0),
                  })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-xs text-slate-900"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Purchase Pricing Mode, Invoice OCR Provider & Voice Fallback Settings */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Purchase Pricing, Invoice OCR &amp; Voice Options / கொள்முதல் விலை, OCR &amp; குரல் அமைப்புகள்
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure how selling prices are calculated during Purchase Bill entry, choose your OCR
            engine, and optionally enable server-side AI fallback for voice parsing.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {/* Margin vs Markup Setting */}
          <div className="rounded-xl border border-slate-200 p-3 space-y-2">
            <label
              htmlFor="select-purchase-pricing-mode"
              className="block font-bold text-slate-900"
            >
              Purchase Pricing Mode / லாப கணக்கீட்டு முறை
            </label>
            <select
              id="select-purchase-pricing-mode"
              data-testid="select-purchase-pricing-mode"
              value={flags.purchasePricingMode}
              onChange={(e) =>
                onUpdateFeatureFlags({
                  purchasePricingMode: e.target.value as 'margin' | 'markup',
                })
              }
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
            >
              <option value="margin">
                Margin % — (Sale − Cost) ÷ Sale (Default)
              </option>
              <option value="markup">
                Markup % — (Sale − Cost) ÷ Cost
              </option>
            </select>
            <p className="text-[11px] text-slate-500">
              {flags.purchasePricingMode === 'margin'
                ? 'Example: Cost ₹100 with 20% Margin → Sale ₹125.00 (Profit ₹25.00).'
                : 'Example: Cost ₹100 with 20% Markup → Sale ₹120.00 (Profit ₹20.00).'}
            </p>
          </div>

          {/* OCR Provider Selection */}
          <div className="rounded-xl border border-slate-200 p-3 space-y-2">
            <label
              htmlFor="select-ocr-provider"
              className="block font-bold text-slate-900"
            >
              Purchase Invoice OCR Engine / ரசீது OCR இயந்திரம்
            </label>
            <select
              id="select-ocr-provider"
              data-testid="select-ocr-provider"
              value={flags.ocrProvider}
              onChange={(e) =>
                onUpdateFeatureFlags({
                  ocrProvider: e.target.value as 'gemini' | 'tesseract',
                })
              }
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
            >
              <option value="gemini">
                Gemini AI OCR (Server-side — Photos &amp; PDFs, High Accuracy)
              </option>
              <option value="tesseract">
                Basic (offline) — On-device Tesseract (English + Tamil)
              </option>
            </select>
            <p className="text-[11px] text-slate-500">
              Gemini AI OCR runs securely through the server API (no API keys in browser). Switch to
              Basic (offline) for completely offline image scanning.
            </p>
          </div>
        </div>

        {/* Normal Billing Out-of-Stock Behavior & Instant Exact Add */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-100 text-xs">
          <div className="rounded-xl border border-slate-200 p-3 space-y-2">
            <label
              htmlFor="select-out-of-stock-behavior"
              className="block font-bold text-slate-900"
            >
              Out-of-Stock Billing Rule / இருப்பில்லாத பொருள் விதி
            </label>
            <select
              id="select-out-of-stock-behavior"
              data-testid="select-out-of-stock-behavior"
              value={flags.outOfStockBehavior ?? (flags.allowNegativeStock ? 'warn' : 'block')}
              onChange={(e) => {
                const behavior = e.target.value as 'warn' | 'allow' | 'block';
                onUpdateFeatureFlags({
                  outOfStockBehavior: behavior,
                  allowNegativeStock: behavior !== 'block',
                });
              }}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
            >
              <option value="block">Block adding when stock is insufficient (Retail default)</option>
              <option value="warn">Allow with visible warning (Restaurant default)</option>
              <option value="allow">Allow silently without warning</option>
            </select>
          </div>

          <label className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3 cursor-pointer hover:bg-slate-50">
            <div>
              <div className="font-bold text-slate-900">
                Instant Add on Exact Barcode / Shortcut # / உடனடி சேர்ப்பு
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                In Normal Billing, pressing Enter on an exact barcode or shortcut number adds qty 1
                immediately without stopping at the Qty input.
              </div>
            </div>
            <input
              type="checkbox"
              data-testid="flag-normal-instant-exact-add"
              checked={Boolean(flags.normalBillingInstantExactAdd)}
              onChange={(e) =>
                onUpdateFeatureFlags({ normalBillingInstantExactAdd: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
            />
          </label>
        </div>

        {/* Voice Options (Gemini Fallback + Optional In-App Web Speech Mic — both OFF by default) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <label className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3 cursor-pointer hover:bg-slate-50">
            <div>
              <div className="font-bold text-slate-900">
                In-App Browser Mic (Web Speech API) / உலாவி மைக் (OFF by default)
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Voice panel uses your phone/tablet keyboard mic dictation by default (Gboard / iOS
                Tamil &amp; English). Turn ON only if you also want the optional in-app browser mic
                button (loaded on demand).
              </div>
            </div>
            <input
              type="checkbox"
              data-testid="flag-web-speech-mic"
              checked={Boolean(flags.webSpeechMicEnabled)}
              onChange={(e) =>
                onUpdateFeatureFlags({ webSpeechMicEnabled: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
            />
          </label>

          <label className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3 cursor-pointer hover:bg-slate-50">
            <div>
              <div className="font-bold text-slate-900">
                Voice AI Fallback for Unclear Utterances / குரல் AI உதவி (OFF by default)
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Voice billing always runs locally first (instant Tamil, English &amp; Tanglish
                parsing with confirmation). Turn ON only to send unresolved items to server AI.
              </div>
            </div>
            <input
              type="checkbox"
              data-testid="flag-voice-gemini-fallback"
              checked={Boolean(flags.voiceGeminiFallbackEnabled)}
              onChange={(e) =>
                onUpdateFeatureFlags({ voiceGeminiFallbackEnabled: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
            />
          </label>
        </div>
      </div>
    </div>
  );
};
