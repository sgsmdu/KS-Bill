import { SplitPaymentBreakdown } from '../types/billing';

const round2 = (n: number): number =>
  Math.round((Number.isFinite(n) ? n + Number.EPSILON : 0) * 100) / 100;

export interface SplitPaymentCalculation {
  total: number;
  cash: number;
  upi: number;
  extra: number;
  totalEntered: number;
  remainingBalance: number;
  changeDue: number;
  canFinalize: boolean;
  breakdown: SplitPaymentBreakdown;
}

export function computeSplitPaymentState(params: {
  total: number;
  cashInput: string | number;
  upiInput: string | number;
  extraInput: string | number;
}): SplitPaymentCalculation {
  const total = Math.max(0, round2(Number(params.total) || 0));
  const parseAmt = (v: string | number): number => {
    const n = typeof v === 'number' ? v : parseFloat(v);
    return Number.isFinite(n) && n > 0 ? round2(n) : 0;
  };

  const cash = parseAmt(params.cashInput);
  const upi = parseAmt(params.upiInput);
  const extra = parseAmt(params.extraInput);
  const totalEntered = round2(cash + upi + extra);
  const diff = round2(total - totalEntered);
  const remainingBalance = diff > 0 ? diff : 0;
  const changeDue = totalEntered > total ? round2(totalEntered - total) : 0;

  return {
    total,
    cash,
    upi,
    extra,
    totalEntered,
    remainingBalance,
    changeDue,
    canFinalize: remainingBalance <= 0.009,
    breakdown: { cash, upi, extra },
  };
}

export function applySplitQuickAmount(params: {
  total: number;
  cash: number;
  upi: number;
  extra: number;
  field: 'cash' | 'upi' | 'extra';
  mode: 'half' | 'fill';
}): SplitPaymentBreakdown {
  const total = Math.max(0, round2(params.total));
  const current: SplitPaymentBreakdown = {
    cash: Math.max(0, round2(params.cash)),
    upi: Math.max(0, round2(params.upi)),
    extra: Math.max(0, round2(params.extra)),
  };

  if (params.mode === 'half') {
    current[params.field] = round2(total / 2);
    return current;
  }

  const othersSum = round2(
    (params.field === 'cash' ? 0 : current.cash) +
      (params.field === 'upi' ? 0 : current.upi) +
      (params.field === 'extra' ? 0 : current.extra),
  );
  current[params.field] = Math.max(0, round2(total - othersSum));
  return current;
}
