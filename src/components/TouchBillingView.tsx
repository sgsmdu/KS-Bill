import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Search, Trash2, X } from 'lucide-react';
import { CartItem, Category, Product, QuantityInputMode } from '../types/billing';
import {
  computeKeypadQuantity,
  filterCategories,
  filterProducts,
  formatCompactPrice,
  paginateItems,
} from '../utils/billing';
import { TouchQuantityKeypad } from './TouchQuantityKeypad';
import { playTapCue } from '../utils/soundCues';
import { getVisibleCategories } from '../utils/inventoryCategories';
import { classifyTouchKeyboardEvent } from '../utils/touchKeyboardRouting';

interface TouchBillingViewProps {
  categories: Category[];
  products: Product[];
  cart: CartItem[];
  soundEnabled?: boolean;
  onSelectOrAddProduct: (product: Product) => { selectedProductId: string; currentQty: number };
  onSetProductQty: (productId: string, newQty: number) => void;
  onRemoveProductWithUndo: (productId: string) => void;
}

const PRODUCTS_PER_PAGE = 25;
const DRAG_REMOVE_THRESHOLD_PX = 42;

export const TouchBillingView: React.FC<TouchBillingViewProps> = ({
  categories,
  products,
  cart,
  soundEnabled = true,
  onSelectOrAddProduct,
  onSetProductQty,
  onRemoveProductWithUndo,
}) => {
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [categorySearch, setCategorySearch] = useState<string>('');
  const [productSearch, setProductSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  // Right-side Quantity Keypad state
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [qtyMode, setQtyMode] = useState<QuantityInputMode>('DIRECT');
  const [baseQty, setBaseQty] = useState<number>(0);
  const [digitBuffer, setDigitBuffer] = useState<string>('');

  // Pointer drag-downward-to-remove state
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragDeltaY, setDragDeltaY] = useState<number>(0);
  const dragOriginRef = useRef<{ id: string; startX: number; startY: number } | null>(null);
  const suppressClickIdRef = useRef<string | null>(null);
  const categoryScrollRef = useRef<HTMLDivElement>(null);
  const productSearchRef = useRef<HTMLInputElement>(null);

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const cartByProduct = useMemo(() => {
    const map = new Map<string, CartItem>();
    for (const item of cart) {
      map.set(item.productId, item);
    }
    return map;
  }, [cart]);

  // Keep selectedProductId valid if cart changes externally (e.g. removed via CartPanel or Cleared)
  const selectedItem = useMemo(
    () => (selectedProductId ? cartByProduct.get(selectedProductId) ?? null : null),
    [selectedProductId, cartByProduct],
  );

  useEffect(() => {
    if (selectedProductId && !cartByProduct.has(selectedProductId)) {
      const fallback = cart[cart.length - 1] ?? null;
      setSelectedProductId(fallback ? fallback.productId : null);
      setBaseQty(fallback ? fallback.qty : 0);
      setQtyMode('DIRECT');
      setDigitBuffer('');
    }
  }, [cart, cartByProduct, selectedProductId]);

  // Global pointer tracking for smooth downward drag-to-remove
  useEffect(() => {
    if (!draggingId) return;

    const handleMove = (e: PointerEvent) => {
      const origin = dragOriginRef.current;
      if (!origin) return;
      const dy = e.clientY - origin.startY;
      const dx = Math.abs(e.clientX - origin.startX);
      if (dy > 10 && dy > dx) {
        setDragDeltaY(Math.min(72, dy));
      } else {
        setDragDeltaY(0);
      }
    };

    const handleUp = (e: PointerEvent) => {
      const origin = dragOriginRef.current;
      if (origin) {
        const dy = e.clientY - origin.startY;
        const dx = Math.abs(e.clientX - origin.startX);
        if (dy >= DRAG_REMOVE_THRESHOLD_PX && dy > dx) {
          suppressClickIdRef.current = origin.id;
          onRemoveProductWithUndo(origin.id);
          if (selectedProductId === origin.id) {
            setQtyMode('DIRECT');
            setDigitBuffer('');
          }
          window.setTimeout(() => {
            if (suppressClickIdRef.current === origin.id) {
              suppressClickIdRef.current = null;
            }
          }, 250);
        }
      }
      dragOriginRef.current = null;
      setDraggingId(null);
      setDragDeltaY(0);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    // Main Keyboard (Search: letters & Digit0-9 location=0) vs Side Numpad (Quantity: Numpad0-9 location=3) + Enter confirm
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const modalOpen = Boolean(document.querySelector('[role="dialog"]'));
      const activeEl = document.activeElement as HTMLElement | null;
      const cmd = classifyTouchKeyboardEvent({
        key: e.key,
        code: e.code,
        location: e.location,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
        metaKey: e.metaKey,
        activeElementId: activeEl?.id ?? null,
        activeElementTag: activeEl?.tagName ?? null,
        modalOpen,
      });

      if (cmd.action === 'none') return;

      if (cmd.action === 'numpad_digit') {
        e.preventDefault();
        playTapCue(soundEnabled);
        handleKeypadDigit(cmd.digit);
      } else if (cmd.action === 'numpad_mode') {
        e.preventDefault();
        playTapCue(soundEnabled);
        handleKeypadMode(cmd.mode);
      } else if (cmd.action === 'numpad_confirm') {
        e.preventDefault();
        playTapCue(soundEnabled);
        if (selectedItem) {
          handleKeypadConfirm();
        } else if (filteredProducts.length > 0) {
          handleTileClick(filteredProducts[0]);
        }
      } else if (cmd.action === 'search_char') {
        e.preventDefault();
        setProductSearch((prev) => prev + cmd.char);
        setPage(1);
      } else if (cmd.action === 'search_backspace') {
        e.preventDefault();
        if (productSearch.length > 0) {
          setProductSearch((prev) => prev.slice(0, -1));
          setPage(1);
        } else {
          handleKeypadBackspace();
        }
      } else if (cmd.action === 'main_enter') {
        e.preventDefault();
        playTapCue(soundEnabled);
        if (digitBuffer !== '' || qtyMode !== 'DIRECT') {
          handleKeypadConfirm();
        } else if (productSearch.trim() !== '' && filteredProducts.length > 0) {
          handleTileClick(filteredProducts[0]);
          setProductSearch('');
          setPage(1);
        } else if (selectedItem) {
          handleKeypadConfirm();
        }
      } else if (cmd.action === 'escape') {
        e.preventDefault();
        if (digitBuffer !== '' || qtyMode !== 'DIRECT') {
          handleKeypadClear();
        } else if (productSearch) {
          setProductSearch('');
          setPage(1);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [draggingId, onRemoveProductWithUndo, selectedProductId]);

  const activeCategories = useMemo(
    () => getVisibleCategories(categories),
    [categories],
  );

  const visibleCategories = useMemo(
    () => filterCategories(activeCategories, categorySearch),
    [activeCategories, categorySearch],
  );

  useEffect(() => {
    if (
      selectedCategoryId !== 'all' &&
      !activeCategories.some((c) => c.id === selectedCategoryId)
    ) {
      setSelectedCategoryId('all');
      setPage(1);
    }
  }, [activeCategories, selectedCategoryId]);

  const filteredProducts = useMemo(
    () => filterProducts(products, selectedCategoryId, productSearch),
    [products, selectedCategoryId, productSearch],
  );

  const { pageItems, currentPage, totalPages } = useMemo(
    () => paginateItems(filteredProducts, page, PRODUCTS_PER_PAGE),
    [filteredProducts, page],
  );

  const previewQty = useMemo(() => {
    if (!selectedItem) return 0;
    return computeKeypadQuantity(baseQty, qtyMode, digitBuffer);
  }, [selectedItem, baseQty, qtyMode, digitBuffer]);

  const handleSelectCategory = (catId: string) => {
    playTapCue(soundEnabled);
    setSelectedCategoryId(catId);
    setPage(1);
  };

  const handleCategorySearchChange = (value: string) => {
    setCategorySearch(value);
    const matches = filterCategories(activeCategories, value);
    if (matches.length === 1) {
      setSelectedCategoryId(matches[0].id);
      setPage(1);
    }
  };

  const handleScrollCategories = (direction: 'left' | 'right') => {
    if (!categoryScrollRef.current) return;
    const delta = direction === 'right' ? 260 : -260;
    categoryScrollRef.current.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const handleTileClick = (product: Product) => {
    if (suppressClickIdRef.current === product.id) {
      suppressClickIdRef.current = null;
      return;
    }
    playTapCue(soundEnabled);
    const res = onSelectOrAddProduct(product);
    setSelectedProductId(res.selectedProductId);
    setBaseQty(res.currentQty);
    setQtyMode('DIRECT');
    setDigitBuffer('');
  };

  // Keypad handlers
  const handleKeypadMode = (nextMode: QuantityInputMode) => {
    if (!selectedItem) return;
    // Lock current quantity before switching into PLUS/MINUS
    const currentActual = selectedItem.qty;
    setBaseQty(currentActual);
    setQtyMode(nextMode);
    setDigitBuffer('');
  };

  const handleKeypadDigit = (digit: string) => {
    if (!selectedItem) return;
    const currentBase = digitBuffer === '' ? selectedItem.qty : baseQty;
    if (digitBuffer === '') {
      setBaseQty(currentBase);
    }

    const nextBuffer = (digitBuffer === '0' ? digit : digitBuffer + digit).slice(0, 4);
    setDigitBuffer(nextBuffer);

    const computed = computeKeypadQuantity(currentBase, qtyMode, nextBuffer);
    if (computed > 0) {
      onSetProductQty(selectedItem.productId, computed);
    }
  };

  const handleKeypadBackspace = () => {
    if (!selectedItem) return;
    const nextBuffer = digitBuffer.slice(0, -1);
    setDigitBuffer(nextBuffer);
    if (nextBuffer === '') {
      if (baseQty > 0) {
        onSetProductQty(selectedItem.productId, baseQty);
      }
    } else {
      const computed = computeKeypadQuantity(baseQty, qtyMode, nextBuffer);
      if (computed > 0) {
        onSetProductQty(selectedItem.productId, computed);
      }
    }
  };

  const handleKeypadClear = () => {
    if (!selectedItem) return;
    if (digitBuffer !== '' && baseQty > 0) {
      onSetProductQty(selectedItem.productId, baseQty);
    }
    setDigitBuffer('');
    setQtyMode('DIRECT');
    setBaseQty(selectedItem.qty);
  };

  const handleKeypadConfirm = () => {
    if (!selectedItem) return;
    const finalQty = computeKeypadQuantity(baseQty, qtyMode, digitBuffer);
    if (finalQty <= 0) {
      onRemoveProductWithUndo(selectedItem.productId);
    } else {
      onSetProductQty(selectedItem.productId, finalQty);
      setBaseQty(finalQty);
    }
    setDigitBuffer('');
    setQtyMode('DIRECT');
  };

  const handleDeleteSelected = () => {
    if (!selectedItem) return;
    onRemoveProductWithUndo(selectedItem.productId);
    setDigitBuffer('');
    setQtyMode('DIRECT');
  };

<<<<<<< HEAD
<<<<<<< Updated upstream
=======
  const latestKeyCtxRef = useRef<{
    soundEnabled: boolean;
    selectedItem: CartItem | null;
    filteredProducts: Product[];
    productSearch: string;
    digitBuffer: string;
    qtyMode: QuantityInputMode;
    handleKeypadDigit: (digit: string) => void;
    handleKeypadMode: (nextMode: QuantityInputMode) => void;
    handleKeypadBackspace: () => void;
    handleKeypadClear: () => void;
    handleKeypadConfirm: () => void;
    handleTileClick: (product: Product) => void;
  } | null>(null);

  latestKeyCtxRef.current = {
    soundEnabled,
    selectedItem,
    filteredProducts,
    productSearch,
    digitBuffer,
    qtyMode,
    handleKeypadDigit,
    handleKeypadMode,
    handleKeypadBackspace,
    handleKeypadClear,
    handleKeypadConfirm,
    handleTileClick,
  };

  // Main Keyboard (Search: letters & Digit0-9 location=0) vs Side Numpad (Quantity: Numpad0-9 location=3) + Enter confirm
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const ctx = latestKeyCtxRef.current;
      if (!ctx) return;
=======
  // Main Keyboard (Search: letters & Digit0-9 location=0) vs Side Numpad (Quantity: Numpad0-9 location=3) + Enter confirm
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
>>>>>>> e418bc9d40bc733d6176e4916d99b3ce2ab08524
      const modalOpen = Boolean(document.querySelector('[role="dialog"]'));
      const activeEl = document.activeElement as HTMLElement | null;
      const cmd = classifyTouchKeyboardEvent({
        key: e.key,
        code: e.code,
        location: e.location,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
        metaKey: e.metaKey,
        activeElementId: activeEl?.id ?? null,
        activeElementTag: activeEl?.tagName ?? null,
        modalOpen,
      });

      if (cmd.action === 'none') return;

      if (cmd.action === 'numpad_digit') {
        e.preventDefault();
<<<<<<< HEAD
        playTapCue(ctx.soundEnabled);
        ctx.handleKeypadDigit(cmd.digit);
      } else if (cmd.action === 'numpad_mode') {
        e.preventDefault();
        playTapCue(ctx.soundEnabled);
        ctx.handleKeypadMode(cmd.mode);
      } else if (cmd.action === 'numpad_confirm') {
        e.preventDefault();
        playTapCue(ctx.soundEnabled);
        if (ctx.selectedItem) {
          ctx.handleKeypadConfirm();
        } else if (ctx.filteredProducts.length > 0) {
          ctx.handleTileClick(ctx.filteredProducts[0]);
=======
        playTapCue(soundEnabled);
        handleKeypadDigit(cmd.digit);
      } else if (cmd.action === 'numpad_mode') {
        e.preventDefault();
        playTapCue(soundEnabled);
        handleKeypadMode(cmd.mode);
      } else if (cmd.action === 'numpad_confirm') {
        e.preventDefault();
        playTapCue(soundEnabled);
        if (selectedItem) {
          handleKeypadConfirm();
        } else if (filteredProducts.length > 0) {
          handleTileClick(filteredProducts[0]);
>>>>>>> e418bc9d40bc733d6176e4916d99b3ce2ab08524
        }
      } else if (cmd.action === 'search_char') {
        e.preventDefault();
        setProductSearch((prev) => prev + cmd.char);
        setPage(1);
      } else if (cmd.action === 'search_backspace') {
        e.preventDefault();
<<<<<<< HEAD
        if (ctx.productSearch.length > 0) {
          setProductSearch((prev) => prev.slice(0, -1));
          setPage(1);
        } else {
          ctx.handleKeypadBackspace();
        }
      } else if (cmd.action === 'main_enter') {
        e.preventDefault();
        playTapCue(ctx.soundEnabled);
        if (ctx.digitBuffer !== '' || ctx.qtyMode !== 'DIRECT') {
          ctx.handleKeypadConfirm();
        } else if (ctx.productSearch.trim() !== '' && ctx.filteredProducts.length > 0) {
          ctx.handleTileClick(ctx.filteredProducts[0]);
          setProductSearch('');
          setPage(1);
        } else if (ctx.selectedItem) {
          ctx.handleKeypadConfirm();
        }
      } else if (cmd.action === 'escape') {
        e.preventDefault();
        if (ctx.digitBuffer !== '' || ctx.qtyMode !== 'DIRECT') {
          ctx.handleKeypadClear();
        } else if (ctx.productSearch) {
=======
        if (productSearch.length > 0) {
          setProductSearch((prev) => prev.slice(0, -1));
          setPage(1);
        } else {
          handleKeypadBackspace();
        }
      } else if (cmd.action === 'main_enter') {
        e.preventDefault();
        playTapCue(soundEnabled);
        if (digitBuffer !== '' || qtyMode !== 'DIRECT') {
          handleKeypadConfirm();
        } else if (productSearch.trim() !== '' && filteredProducts.length > 0) {
          handleTileClick(filteredProducts[0]);
          setProductSearch('');
          setPage(1);
        } else if (selectedItem) {
          handleKeypadConfirm();
        }
      } else if (cmd.action === 'escape') {
        e.preventDefault();
        if (digitBuffer !== '' || qtyMode !== 'DIRECT') {
          handleKeypadClear();
        } else if (productSearch) {
>>>>>>> e418bc9d40bc733d6176e4916d99b3ce2ab08524
          setProductSearch('');
          setPage(1);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
<<<<<<< HEAD
  }, []);

>>>>>>> Stashed changes
=======
  });

>>>>>>> e418bc9d40bc733d6176e4916d99b3ce2ab08524
  return (
    <div
      data-testid="touch-billing-view"
      className="h-full min-h-0 flex flex-col gap-1.5 sm:gap-2 overflow-hidden"
    >
      {/* Compact Search Bar Row (Category Search + Product Search) & 2x5 Categories */}
      <div className="shrink-0 bg-white border border-slate-200 rounded-xl p-1.5 sm:p-2.5">
        <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 sm:gap-2">
          {/* Category Search (code & name) */}
          <div className="relative sm:w-64">
            <label htmlFor="touch-category-search" className="sr-only">
              Search category by code or name
            </label>
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="touch-category-search"
              type="text"
              value={categorySearch}
              onChange={(e) => handleCategorySearchChange(e.target.value)}
              placeholder="Cat. code / name..."
              className="w-full h-8 sm:h-9 pl-8 pr-7 rounded-lg border border-slate-200 bg-slate-50 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none transition-colors"
            />
            {categorySearch && (
              <button
                type="button"
                onClick={() => setCategorySearch('')}
                aria-label="Clear category search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Product Search (Shortcut no, Shortcut name, Product name, Tamil name, Barcode) */}
          <div className="relative sm:flex-1">
            <label htmlFor="touch-product-search" className="sr-only">
              Search product by shortcut, name, Tamil name, or barcode
            </label>
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={productSearchRef}
              id="touch-product-search"
              data-testid="touch-product-search"
              type="text"
              value={productSearch}
              onChange={(e) => {
                setProductSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Shortcut, Name, தமிழ், Barcode..."
              className="w-full h-8 sm:h-9 pl-8 pr-7 rounded-lg border border-slate-200 bg-slate-50 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none transition-colors"
            />
            {productSearch && (
              <button
                type="button"
                onClick={() => {
                  setProductSearch('');
                  setPage(1);
                }}
                aria-label="Clear product search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Category Section: 2 rows x 5 visible per row with horizontal scroll */}
        <div className="mt-1.5">
          <div className="flex items-center justify-between mb-1">
            <p className="text-[10.5px] font-medium text-slate-500">
              Categories · {visibleCategories.length}
            </p>
            <div className="hidden sm:flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleScrollCategories('left')}
                aria-label="Scroll categories left"
                className="w-6 h-6 rounded border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => handleScrollCategories('right')}
                aria-label="Scroll categories right"
                className="w-6 h-6 rounded border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {visibleCategories.length === 0 ? (
            <div className="py-3 text-center text-xs text-slate-500 bg-slate-50 rounded-lg border border-dashed border-slate-200">
              No category matches &ldquo;{categorySearch}&rdquo;.{' '}
              <button
                type="button"
                onClick={() => setCategorySearch('')}
                className="text-blue-700 font-semibold underline cursor-pointer"
              >
                Reset
              </button>
            </div>
          ) : (
            <div
              ref={categoryScrollRef}
              data-testid="touch-category-scroller"
              className="overflow-x-auto ks-scroll-x pb-1"
            >
              <div
                className="grid grid-rows-2 grid-flow-col gap-1.5"
                style={{
                  gridAutoColumns: 'calc((100% - 24px) / 5)',
                }}
              >
                {visibleCategories.map((cat) => {
                  const active = selectedCategoryId === cat.id;
                  // Main Keyboard (Search: letters & Digit0-9 location=0) vs Side Numpad (Quantity: Numpad0-9 location=3) + Enter confirm
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const modalOpen = Boolean(document.querySelector('[role="dialog"]'));
      const activeEl = document.activeElement as HTMLElement | null;
      const cmd = classifyTouchKeyboardEvent({
        key: e.key,
        code: e.code,
        location: e.location,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
        metaKey: e.metaKey,
        activeElementId: activeEl?.id ?? null,
        activeElementTag: activeEl?.tagName ?? null,
        modalOpen,
      });

      if (cmd.action === 'none') return;

      if (cmd.action === 'numpad_digit') {
        e.preventDefault();
        playTapCue(soundEnabled);
        handleKeypadDigit(cmd.digit);
      } else if (cmd.action === 'numpad_mode') {
        e.preventDefault();
        playTapCue(soundEnabled);
        handleKeypadMode(cmd.mode);
      } else if (cmd.action === 'numpad_confirm') {
        e.preventDefault();
        playTapCue(soundEnabled);
        if (selectedItem) {
          handleKeypadConfirm();
        } else if (filteredProducts.length > 0) {
          handleTileClick(filteredProducts[0]);
        }
      } else if (cmd.action === 'search_char') {
        e.preventDefault();
        setProductSearch((prev) => prev + cmd.char);
        setPage(1);
      } else if (cmd.action === 'search_backspace') {
        e.preventDefault();
        if (productSearch.length > 0) {
          setProductSearch((prev) => prev.slice(0, -1));
          setPage(1);
        } else {
          handleKeypadBackspace();
        }
      } else if (cmd.action === 'main_enter') {
        e.preventDefault();
        playTapCue(soundEnabled);
        if (digitBuffer !== '' || qtyMode !== 'DIRECT') {
          handleKeypadConfirm();
        } else if (productSearch.trim() !== '' && filteredProducts.length > 0) {
          handleTileClick(filteredProducts[0]);
          setProductSearch('');
          setPage(1);
        } else if (selectedItem) {
          handleKeypadConfirm();
        }
      } else if (cmd.action === 'escape') {
        e.preventDefault();
        if (digitBuffer !== '' || qtyMode !== 'DIRECT') {
          handleKeypadClear();
        } else if (productSearch) {
          setProductSearch('');
          setPage(1);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => handleSelectCategory(cat.id)}
                      aria-pressed={active}
                      className={`h-8 sm:h-10 px-1.5 sm:px-2 rounded-lg border text-left flex flex-col justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                        active
                          ? 'bg-blue-700 border-blue-700 text-white'
                          : 'bg-slate-50/80 border-slate-200 text-slate-800 hover:bg-slate-100 hover:border-slate-300'
                      }`}
                    >
                      <span
                        className={`font-mono text-[9px] sm:text-[10px] leading-none font-semibold ${
                          active ? 'text-blue-100' : 'text-slate-400'
                        }`}
                      >
                        {cat.code}
                      </span>
                      <span className="text-[10px] sm:text-xs font-semibold truncate mt-0.5 leading-tight">
                        {cat.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Product Grid + Right-Side Quantity Keypad */}
      <div className="flex-1 min-h-0 flex items-stretch gap-1.5 sm:gap-2.5 overflow-hidden">
        {/* Product Grid Card */}
        <div className="flex-1 min-w-0 h-full min-h-0 flex flex-col bg-white border border-slate-200 rounded-xl p-1.5 sm:p-2.5 overflow-hidden">
          <div className="shrink-0 flex items-center justify-between gap-2 mb-1.5">
            <div className="text-xs text-slate-600 flex items-center gap-1.5 min-w-0">
              <span className="font-semibold text-slate-900 truncate">
                {categoryMap.get(selectedCategoryId)?.name ?? 'All'}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                {filteredProducts.length} items
              </span>
            </div>

            {/* Pagination */}
            <div className="flex items-center gap-1 shrink-0">
              <span className="text-[10px] sm:text-[11px] text-slate-500 font-mono tabular-nums">
                {currentPage}/{totalPages}
              </span>
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous product page"
                className="w-6 h-6 sm:w-7 sm:h-7 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center text-slate-700 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Next product page"
                className="w-6 h-6 sm:w-7 sm:h-7 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center text-slate-700 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {pageItems.length === 0 ? (
            <div className="py-10 text-center bg-slate-50 rounded-lg border border-dashed border-slate-200">
              <p className="text-sm font-medium text-slate-700">No products found</p>
              <p className="text-xs text-slate-500 mt-1">
                Try another shortcut, Tamil name, or reset filters.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategoryId('all');
                  setProductSearch('');
                  setPage(1);
                }}
                className="mt-3 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
              >
                Show All Products
              </button>
            </div>
          ) : (
            <div
              data-testid="touch-product-grid"
              className="flex-1 min-h-0 overflow-y-auto ks-scroll-y pr-0.5 grid grid-cols-3 sm:grid-cols-5 gap-1.5 sm:gap-2 content-start"
            >
              {pageItems.map((product) => {
                const cartItem = cartByProduct.get(product.id);
                const qtyInCart = cartItem?.qty ?? 0;
                const isSelected = selectedProductId === product.id && qtyInCart > 0;
                const cat = categoryMap.get(product.categoryId);
                const showImage = Boolean(product.image) && !brokenImages[product.id];
                const isDraggingThis = draggingId === product.id && dragDeltaY > 0;
                const willRemoveOnDrop = isDraggingThis && dragDeltaY >= DRAG_REMOVE_THRESHOLD_PX;

                // Main Keyboard (Search: letters & Digit0-9 location=0) vs Side Numpad (Quantity: Numpad0-9 location=3) + Enter confirm
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const modalOpen = Boolean(document.querySelector('[role="dialog"]'));
      const activeEl = document.activeElement as HTMLElement | null;
      const cmd = classifyTouchKeyboardEvent({
        key: e.key,
        code: e.code,
        location: e.location,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
        metaKey: e.metaKey,
        activeElementId: activeEl?.id ?? null,
        activeElementTag: activeEl?.tagName ?? null,
        modalOpen,
      });

      if (cmd.action === 'none') return;

      if (cmd.action === 'numpad_digit') {
        e.preventDefault();
        playTapCue(soundEnabled);
        handleKeypadDigit(cmd.digit);
      } else if (cmd.action === 'numpad_mode') {
        e.preventDefault();
        playTapCue(soundEnabled);
        handleKeypadMode(cmd.mode);
      } else if (cmd.action === 'numpad_confirm') {
        e.preventDefault();
        playTapCue(soundEnabled);
        if (selectedItem) {
          handleKeypadConfirm();
        } else if (filteredProducts.length > 0) {
          handleTileClick(filteredProducts[0]);
        }
      } else if (cmd.action === 'search_char') {
        e.preventDefault();
        setProductSearch((prev) => prev + cmd.char);
        setPage(1);
      } else if (cmd.action === 'search_backspace') {
        e.preventDefault();
        if (productSearch.length > 0) {
          setProductSearch((prev) => prev.slice(0, -1));
          setPage(1);
        } else {
          handleKeypadBackspace();
        }
      } else if (cmd.action === 'main_enter') {
        e.preventDefault();
        playTapCue(soundEnabled);
        if (digitBuffer !== '' || qtyMode !== 'DIRECT') {
          handleKeypadConfirm();
        } else if (productSearch.trim() !== '' && filteredProducts.length > 0) {
          handleTileClick(filteredProducts[0]);
          setProductSearch('');
          setPage(1);
        } else if (selectedItem) {
          handleKeypadConfirm();
        }
      } else if (cmd.action === 'escape') {
        e.preventDefault();
        if (digitBuffer !== '' || qtyMode !== 'DIRECT') {
          handleKeypadClear();
        } else if (productSearch) {
          setProductSearch('');
          setPage(1);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  return (
                  <div
                    key={product.id}
                    style={
                      isDraggingThis
                        ? { transform: `translateY(${dragDeltaY * 0.45}px)` }
                        : undefined
                    }
                    className={`relative rounded-lg transition-transform duration-100 ${
                      isDraggingThis ? 'z-20' : ''
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`product-tile-${product.plu}`}
                      onClick={() => handleTileClick(product)}
                      onPointerDown={(e) => {
                        if (qtyInCart > 0) {
                          dragOriginRef.current = {
                            id: product.id,
                            startX: e.clientX,
                            startY: e.clientY,
                          };
                          setDraggingId(product.id);
                        }
                      }}
                      aria-pressed={isSelected}
                      aria-label={
                        qtyInCart > 0
                          ? `${product.shortName}, Qty: ${qtyInCart}, ${formatCompactPrice(product.price)}. Click to select or drag down to remove.`
                          : `Add ${product.shortName} (${formatCompactPrice(product.price)}) to bill`
                      }
                      className={`group relative w-full h-full flex flex-col justify-between rounded-lg border text-left overflow-hidden select-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                        willRemoveOnDrop
                          ? 'border-red-600 bg-red-50 ring-2 ring-red-500/40'
                          : isSelected
                            ? 'border-blue-700 bg-blue-50/40 ring-2 ring-blue-600/30'
                            : qtyInCart > 0
                              ? 'border-blue-400 bg-blue-50/20'
                              : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                      }`}
                    >
                      {/* Corner Quantity Badge on every in-cart product tile */}
                      {qtyInCart > 0 && (
                        <span
                          data-testid={`tile-qty-${product.plu}`}
                          className={`absolute top-1 right-1 z-10 px-1.5 py-0.5 rounded font-mono tabular-nums text-[9px] sm:text-[10px] font-bold leading-none shadow-xs ${
                            willRemoveOnDrop
                              ? 'bg-red-600 text-white'
                              : isSelected
                                ? 'bg-blue-700 text-white'
                                : 'bg-slate-900 text-white'
                          }`}
                        >
                          {willRemoveOnDrop ? 'Drop' : `Qty: ${qtyInCart}`}
                        </span>
                      )}

                      {/* Shortcut badge on top-left when image is shown */}
                      {showImage && (
                        <span
                          aria-hidden="true"
                          className="absolute top-1 left-1 z-10 px-1 py-0.5 rounded bg-slate-900/75 text-white font-mono text-[8px] sm:text-[9px] font-bold leading-none"
                        >
                          {product.shortcutCode}
                        </span>
                      )}

                      {/* Compact Image OR Shortcut Tile */}
                      {showImage ? (
                        <div className="w-full h-11 sm:h-14 bg-slate-100 overflow-hidden border-b border-slate-100">
                          <img
                            src={product.image}
                            alt={product.shortName}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            draggable={false}
                            onError={() =>
                              setBrokenImages((prev) => ({ ...prev, [product.id]: true }))
                            }
                            className="w-full h-full object-cover"
                          />
                        </div>
                      ) : (
                        <div
                          className={`w-full h-11 sm:h-14 px-1.5 py-1 flex flex-col items-center justify-center gap-0.5 border-b border-slate-100 ${
                            cat?.accentBg ?? 'bg-slate-100'
                          }`}
                        >
                          <span className="font-mono text-sm sm:text-base font-extrabold text-slate-900 leading-none tracking-tight">
                            {product.shortcutCode}
                          </span>
                          <span
                            className={`font-mono tabular-nums text-[8px] sm:text-[10px] font-semibold leading-none opacity-75 ${
                              cat?.accentText ?? 'text-slate-600'
                            }`}
                          >
                            #{product.plu}
                          </span>
                        </div>
                      )}

                      {/* Product Title & Price */}
                      <div className="p-1 sm:p-1.5 flex flex-col justify-between gap-0.5 flex-1 w-full">
                        <span className="text-[10px] sm:text-[11px] font-semibold text-slate-900 leading-[1.2] line-clamp-2 break-words">
                          {product.shortName}
                        </span>
                        <div className="flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5 mt-auto pt-0.5">
                          <span className="font-mono tabular-nums text-[10px] sm:text-xs font-bold text-blue-700 leading-tight">
                            {formatCompactPrice(product.price)}
                          </span>
                          {product.sellMode === 'recipe' &&
                            typeof product.canMakePortions === 'number' && (
                              <span
                                data-testid={`tile-can-make-${product.plu}`}
                                className={`font-mono text-[8px] sm:text-[9.5px] font-bold px-1 py-0.5 rounded leading-none whitespace-nowrap shrink-0 ${
                                  product.canMakePortions <= 0
                                    ? 'bg-rose-100 text-rose-700'
                                    : product.canMakePortions <= 5
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-emerald-50 text-emerald-700'
                                }`}
                              >
                                {product.canMakePortions} left
                              </span>
                            )}
                        </div>
                      </div>
                    </button>

                    {/* Visible Quick Delete action on actively selected tile (device-friendly alternative to drag) */}
                    {isSelected && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveProductWithUndo(product.id);
                          setQtyMode('DIRECT');
                          setDigitBuffer('');
                        }}
                        aria-label={`Delete ${product.shortName} from bill`}
                        title="Remove item (or drag tile down)"
                        className="absolute -bottom-1.5 -right-1.5 z-20 w-5 h-5 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-sm cursor-pointer"
                      >
                        <Trash2 className="w-2.5 h-2.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right-Side Quantity Keypad */}
        <TouchQuantityKeypad
          selectedItem={selectedItem}
          qtyMode={qtyMode}
          baseQty={baseQty}
          buffer={digitBuffer}
          previewQty={previewQty}
          soundEnabled={soundEnabled}
          onDigit={handleKeypadDigit}
          onSetMode={handleKeypadMode}
          onBackspace={handleKeypadBackspace}
          onClear={handleKeypadClear}
          onConfirm={handleKeypadConfirm}
          onDeleteSelected={handleDeleteSelected}
        />
      </div>
    </div>
  );
};
