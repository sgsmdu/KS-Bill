export type PostPayDispatchAction =
  | 'done_no_print'
  | 'print'
  | 'kitchen'
  | 'kitchen_and_print';

export interface PostPayDispatchPlan {
  action: PostPayDispatchAction;
  recordPaymentOnly: boolean;
  counterPrint: boolean;
  kitchenSend: boolean;
  kitchenPrint: boolean;
}

/**
 * Deterministic matrix for Step 2 Post-Pay Dispatch after payment succeeds:
 * - done_no_print: payment recorded only (no counter print, no kitchen send, no kitchen print)
 * - print: payment + counter printer only
 * - kitchen: payment + counter printer + send to Kitchen Display (no kitchen print)
 * - kitchen_and_print: payment + counter printer + send to Kitchen Display + kitchen printer
 *
 * When KOT add-on is OFF, Kitchen flags stay strictly false.
 */
export function resolvePostPayDispatchPlan(
  action: PostPayDispatchAction,
  options: { kotEnabled: boolean },
): PostPayDispatchPlan {
  const kotOn = Boolean(options.kotEnabled);
  if (action === 'done_no_print') {
    return {
      action,
      recordPaymentOnly: true,
      counterPrint: false,
      kitchenSend: false,
      kitchenPrint: false,
    };
  }
  if (action === 'print' || !kotOn) {
    return {
      action: action === 'print' || !kotOn ? 'print' : action,
      recordPaymentOnly: false,
      counterPrint: true,
      kitchenSend: false,
      kitchenPrint: false,
    };
  }
  if (action === 'kitchen') {
    return {
      action,
      recordPaymentOnly: false,
      counterPrint: true,
      kitchenSend: true,
      kitchenPrint: false,
    };
  }
  return {
    action: 'kitchen_and_print',
    recordPaymentOnly: false,
    counterPrint: true,
    kitchenSend: true,
    kitchenPrint: true,
  };
}
