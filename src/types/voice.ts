import { Customer, Product } from './billing';

/**
 * All 11 confirmed Voice Billing UI states.
 */
export type VoiceUiState =
  | 'Ready to Listen'
  | 'Listening'
  | 'Speech Recognized'
  | 'Matching Products'
  | 'Product Preview'
  | 'Confirmation Required'
  | 'Added to Cart'
  | 'Unknown Product'
  | 'Ambiguous Product'
  | 'Recognition Failed'
  | 'Microphone Permission Denied';

export type VoiceLanguageMode = 'en-IN' | 'ta-IN';

export type VoiceMatchStatus = 'matched' | 'ambiguous' | 'unknown' | 'needs_qty';

export interface VoiceMatchedLine {
  id: string;
  rawPhrase: string;
  extractedProductText: string;
  quantity: number | null; // null when quantity was unclear — never silently guessed
  status: VoiceMatchStatus;
  matchedProduct?: Product;
  candidateProducts?: Product[];
}

export type VoiceCommandType =
  | 'ADD_ITEMS'
  | 'SET_ITEM_QTY'
  | 'INCREASE_QTY'
  | 'DECREASE_QTY'
  | 'REMOVE_LAST_ITEM'
  | 'REMOVE_SELECTED_ITEM'
  | 'CLEAR_VOICE_INPUT'
  | 'HOLD_BILL'
  | 'SEARCH_CUSTOMER'
  | 'SHOW_BILL_TOTAL'
  | 'OPEN_PAYMENT'
  | 'UNKNOWN_COMMAND';

export interface VoiceParseResult {
  rawTranscript: string;
  commandType: VoiceCommandType;
  requiresConfirmation: boolean;
  items: VoiceMatchedLine[];
  targetProduct?: Product;
  targetCandidates?: Product[];
  targetQuery?: string;
  quantityDeltaOrValue?: number | null;
  matchedCustomers?: Customer[];
  customerQuery?: string;
  summaryMessage: string;
}
