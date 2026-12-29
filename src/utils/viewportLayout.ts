/**
 * Layout constants for zero-scroll 100dvh billing shells and responsive headers.
 */
export const BILLING_ZERO_SCROLL_SHELL_CLASS =
  'h-[100dvh] h-dvh overflow-hidden flex flex-col bg-[#F6F7F9] text-slate-900';

export const BILLING_ZERO_SCROLL_MAIN_CLASS =
  'flex-1 min-h-0 max-w-[1600px] w-full mx-auto px-2 sm:px-4 py-1.5 sm:py-2.5 flex flex-col overflow-hidden pb-[54px] lg:pb-2.5';

export const BILLING_ZERO_SCROLL_GRID_CLASS =
  'flex-1 min-h-0 grid grid-cols-1 grid-rows-[minmax(0,1fr)] lg:grid-rows-1 lg:grid-cols-12 gap-2 sm:gap-3 items-stretch overflow-hidden';

export const BILLING_ZERO_SCROLL_SECTION_CLASS =
  'lg:col-span-8 xl:col-span-8 min-w-0 h-full min-h-0 flex flex-col overflow-hidden';

export const BILLING_ZERO_SCROLL_CART_RAIL_CLASS =
  'hidden lg:flex lg:flex-col lg:col-span-4 xl:col-span-4 min-h-0 h-full overflow-hidden';

export const BILLING_VIEW_FRAME_CLASS =
  'h-full min-h-0 flex flex-col overflow-hidden';

export const COMPACT_SIGNOUT_BUTTON_CLASS =
  'shrink-0 h-8 sm:h-9 px-2 sm:px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap';
