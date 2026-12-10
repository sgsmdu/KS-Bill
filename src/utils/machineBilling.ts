import { CartItem, Product, QuantityInputMode } from '../types/billing';

export type MachineStage = 'PRODUCT_CODE' | 'QUANTITY';

export interface MachineState {
  stage: MachineStage;
  codeInput: string;
  selectedProduct: Product | null;
  qtyOp: QuantityInputMode;
  qtyInput: string;
  error: string | null;
  lastActionMessage: string | null;
}

export type MachineCartEffect =
  | { type: 'NONE' }
  | { type: 'ADD'; product: Product; qty: number }
  | { type: 'SET_QTY'; product: Product; qty: number }
  | { type: 'REMOVE'; product: Product };

export interface MachineTransitionResult {
  state: MachineState;
  effect: MachineCartEffect;
}

export const INITIAL_MACHINE_STATE: MachineState = {
  stage: 'PRODUCT_CODE',
  codeInput: '',
  selectedProduct: null,
  qtyOp: 'DIRECT',
  qtyInput: '',
  error: null,
  lastActionMessage: null,
};

/**
 * Exact lookup for Machine Mode product shortcut number (PLU),
 * with exact barcode / shortcutCode fallback.
 */
export function findProductByShortcut(products: Product[], rawCode: string): Product | null {
  const code = rawCode.trim();
  if (!code) return null;
  const lower = code.toLowerCase();

  return (
    products.find((p) => p.plu.toLowerCase() === lower) ??
    products.find((p) => p.shortcutCode.toLowerCase() === lower) ??
    products.find((p) => p.barcode.toLowerCase() === lower) ??
    null
  );
}

/**
 * Computes the resulting quantity for Machine Mode Stage 2 (QUANTITY).
 * - If no digits were typed (`qtyInput === ''`), default entered quantity is 1.
 * - DIRECT replaces existing quantity with entered quantity.
 * - PLUS adds entered quantity to existing quantity.
 * - MINUS subtracts entered quantity from existing quantity, clamped at 0 (never negative).
 */
export function computeMachineFinalQuantity(
  existingQty: number,
  qtyOp: QuantityInputMode,
  qtyInput: string,
): { enteredQty: number; finalQty: number } {
  const safeExisting = Math.max(0, Math.floor(existingQty));
  const trimmed = qtyInput.trim();
  const parsed = trimmed === '' ? 1 : parseInt(trimmed, 10);
  const enteredQty = Number.isFinite(parsed) && parsed >= 0 ? Math.min(9999, parsed) : 1;

  if (qtyOp === 'DIRECT') {
    return { enteredQty, finalQty: Math.min(9999, Math.max(0, enteredQty)) };
  }
  if (qtyOp === 'PLUS') {
    return { enteredQty, finalQty: Math.min(9999, safeExisting + enteredQty) };
  }
  // MINUS — never allow negative quantity
  return { enteredQty, finalQty: Math.max(0, safeExisting - enteredQty) };
}

export function machineInputDigit(state: MachineState, digit: string): MachineState {
  if (!/^\d$/.test(digit)) return state;

  if (state.stage === 'PRODUCT_CODE') {
    return {
      ...state,
      codeInput: (state.codeInput + digit).slice(0, 12),
      error: null,
      lastActionMessage: null,
    };
  }

  // QUANTITY stage: clean multi-digit input without redundant leading zeros
  const nextQty =
    state.qtyInput === '0' ? digit : (state.qtyInput + digit).slice(0, 4);

  return {
    ...state,
    qtyInput: nextQty,
    error: null,
  };
}

export function machineBackspace(state: MachineState): MachineState {
  if (state.stage === 'PRODUCT_CODE') {
    return {
      ...state,
      codeInput: state.codeInput.slice(0, -1),
      error: null,
    };
  }

  return {
    ...state,
    qtyInput: state.qtyInput.slice(0, -1),
    error: null,
  };
}

export function machineClear(): MachineState {
  return { ...INITIAL_MACHINE_STATE };
}

export function machineSetQtyOp(state: MachineState, op: QuantityInputMode): MachineState {
  if (state.stage !== 'QUANTITY') {
    return state;
  }
  return {
    ...state,
    qtyOp: op,
    error: null,
  };
}

export function machineSelectProduct(product: Product): MachineState {
  return {
    stage: 'QUANTITY',
    codeInput: product.plu,
    selectedProduct: product,
    qtyOp: 'DIRECT',
    qtyInput: '',
    error: null,
    lastActionMessage: null,
  };
}

/**
 * Executes exactly ONE stage per ENTER press:
 * - Stage 1 (PRODUCT_CODE): searches exact product shortcut -> switches to QUANTITY (default 1) or shows "Product Not Found".
 * - Stage 2 (QUANTITY): applies DIRECT / PLUS / MINUS quantity operation, emits cart effect, resets to PRODUCT_CODE & DIRECT.
 */
export function machinePressEnter(
  state: MachineState,
  products: Product[],
  cart: CartItem[],
): MachineTransitionResult {
  if (state.stage === 'PRODUCT_CODE') {
    const trimmed = state.codeInput.trim();
    if (!trimmed) {
      return {
        state: {
          ...state,
          error: 'Enter a product shortcut number',
        },
        effect: { type: 'NONE' },
      };
    }

    const found = findProductByShortcut(products, trimmed);
    if (!found) {
      return {
        state: {
          ...state,
          error: 'Product Not Found',
        },
        effect: { type: 'NONE' },
      };
    }

    return {
      state: {
        stage: 'QUANTITY',
        codeInput: found.plu,
        selectedProduct: found,
        qtyOp: 'DIRECT',
        qtyInput: '',
        error: null,
        lastActionMessage: null,
      },
      effect: { type: 'NONE' },
    };
  }

  // Stage 2: QUANTITY confirmation
  const product = state.selectedProduct;
  if (!product) {
    return {
      state: { ...INITIAL_MACHINE_STATE },
      effect: { type: 'NONE' },
    };
  }

  const existingItem = cart.find((item) => item.productId === product.id);
  const existingQty = existingItem ? existingItem.qty : 0;
  const { finalQty } = computeMachineFinalQuantity(existingQty, state.qtyOp, state.qtyInput);

  if (finalQty <= 0) {
    if (existingItem) {
      return {
        state: {
          ...INITIAL_MACHINE_STATE,
          lastActionMessage: `Removed ${product.shortName} from bill`,
        },
        effect: { type: 'REMOVE', product },
      };
    }
    return {
      state: {
        ...INITIAL_MACHINE_STATE,
        lastActionMessage: `${product.shortName} not added (Qty 0)`,
      },
      effect: { type: 'NONE' },
    };
  }

  if (existingItem) {
    return {
      state: {
        ...INITIAL_MACHINE_STATE,
        lastActionMessage: `Updated ${product.shortName} → Qty ${finalQty}`,
      },
      effect: { type: 'SET_QTY', product, qty: finalQty },
    };
  }

  return {
    state: {
      ...INITIAL_MACHINE_STATE,
      lastActionMessage: `Added ${product.shortName} · Qty ${finalQty}`,
    },
    effect: { type: 'ADD', product, qty: finalQty },
  };
}
