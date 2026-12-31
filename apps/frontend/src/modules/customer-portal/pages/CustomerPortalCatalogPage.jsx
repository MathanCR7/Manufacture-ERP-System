import { useState, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  Star,
  Flame,
  TrendingDown,
  Layers,
  Plus,
  ShoppingCart,
  Package,
  LayoutGrid,
  List,
  PanelRightOpen,
  ChevronRight,
  SlidersHorizontal,
  Heart,
  Sparkles,
  X,
  RotateCcw,
  History,
  ChevronDown,
  ChevronUp,
  Check
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import SearchableSelect from '@/components/ui/SearchableSelect';
import Pagination from '@/components/ui/Pagination';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import EmeraldPillStepper from '../components/EmeraldPillStepper';
import CustomerPortalCartPanel from '../components/CustomerPortalCartPanel';
import {
  ORDER_STATUS_META,
  fmtINR,
  fmtCompactINR,
  getCategoryTheme,
  getMinOrderQty,
  getMoqPill
} from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

const PRODUCTS_PER_PAGE = 15;

/**
 * Unified Products Catalog & Add Order Page.
 * Reused on /customer-portal/products (Grid default) and /customer-portal/add-order (List + Cart open).
 * Strictly hides confidential stock counts; enforces MOQ per item.
 */
export default function CustomerPortalCatalogPage() {
  const {
    products,
    categories,
    subcategories,
    catalogLoading,
    categoryCounts,
    subcategoryCounts,
    wishlistIdSet,
    liveCart,
    cartByProductId,
    belowMoqItems,
    cartTotals,
    viewMode,
    setViewMode,
    searchTerm,
    setSearchTerm,
    categoryId,
    setCategoryId,
    subcategoryId,
    setSubcategoryId,
    quickFilter,
    setQuickFilter,
    sortBy,
    setSortBy,
    minPrice,
    setMinPrice,
    maxPrice,
    setMaxPrice,
    clearAllFilters,
    cartCollapsed,
    setCartCollapsed,
    mobileCartOpen,
    setMobileCartOpen,
    setCartPopupVisible,
    recentAddedFlashId,
    addToCart,
    updateCartQty,
    removeFromCart,
    handleQuickAdd,
    handleStepDecrement,
    toggleWishlistMut,
    rateProductMut,
    submitCartMut,
    openOrderConfirm,
    myOrders = [],
    handleSelectOrder,
    navigateToView
  } = useCustomerPortal();

  const [showPriceFilter, setShowPriceFilter] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [reorderedMap, setReorderedMap] = useState({});
  const catalogTopRef = useRef(null);

  const productById = useMemo(() => {
    const map = new Map();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const orderedBeforeCount = useMemo(
    () => products.filter((p) => Number(p.myOrderCount || 0) > 0).length,
    [products]
  );

  // Latest 5 orders strictly scoped to THIS logged-in customer
  const latestOrderHistory = useMemo(() => (myOrders || []).slice(0, 5), [myOrders]);

  const handleReorder = (order, e) => {
    e?.stopPropagation?.();
    const items = Array.isArray(order?.items) ? order.items : [];
    let addedLines = 0;
    for (const it of items) {
      const liveProd = productById.get(it.productId);
      if (!liveProd) continue;
      const moq = getMinOrderQty(liveProd);
      const rawQty = Math.max(1, Math.round(Number(it.quantity || 1)));
      const qtyToAdd = cartByProductId.has(liveProd.id) ? rawQty : Math.max(moq, rawQty);
      addToCart(liveProd, qtyToAdd);
      addedLines += 1;
    }
    if (addedLines > 0) {
      setReorderedMap((prev) => ({ ...prev, [order.id]: addedLines }));
      setTimeout(() => {
        setReorderedMap((prev) => {
          if (!prev[order.id]) return prev;
          const next = { ...prev };
          delete next[order.id];
          return next;
        });
      }, 2400);
    }
  };

  const availableSubcategories = useMemo(() => {
    if (categoryId === 'ALL') return [];
    return subcategories.filter((s) => s.categoryId === categoryId);
  }, [subcategories, categoryId]);

  const activeCategoryName = useMemo(() => {
    if (categoryId === 'ALL') return 'All Products';
    return categories.find((c) => c.id === categoryId)?.name || 'Category';
  }, [categories, categoryId]);

  const filteredProducts = useMemo(() => {
    let list = [...products];
    if (searchTerm.trim()) {
      list = fuzzyFilterAndSort(list, searchTerm, (p) => [
        p.name,
        p.code,
        p.sku,
        p.categoryName,
        p.subcategoryName,
        p.brand
      ]);
    }
    if (categoryId !== 'ALL') {
      list = list.filter((p) => p.categoryId === categoryId);
    }
    if (subcategoryId !== 'ALL') {
      list = list.filter((p) => p.subcategoryId === subcategoryId);
    }
    if (minPrice !== '' && !Number.isNaN(Number(minPrice))) {
      list = list.filter((p) => Number(p.salePrice) >= Number(minPrice));
    }
    if (maxPrice !== '' && !Number.isNaN(Number(maxPrice))) {
      list = list.filter((p) => Number(p.salePrice) <= Number(maxPrice));
    }

    if (quickFilter === 'ordered_before') list = list.filter((p) => Number(p.myOrderCount || 0) > 0);
    else if (quickFilter === 'top_selling') list = list.filter((p) => p.unitsSold > 0);
    else if (quickFilter === 'top_rated') list = list.filter((p) => p.avgRating > 0);
    else if (quickFilter === 'low_cost') list = list.filter((p) => Number(p.salePrice) > 0);

    const effectiveSort = quickFilter === 'low_cost' && sortBy === 'popular' ? 'price_asc' : sortBy;

    const byCustomerHistoryThenPop = (a, b) => {
      const countDiff = Number(b.myOrderCount || 0) - Number(a.myOrderCount || 0);
      if (countDiff !== 0) return countDiff;
      const qtyDiff = Number(b.myTotalQty || 0) - Number(a.myTotalQty || 0);
      if (qtyDiff !== 0) return qtyDiff;
      const dateDiff =
        new Date(b.myLastOrderedAt || 0).getTime() - new Date(a.myLastOrderedAt || 0).getTime();
      if (dateDiff !== 0) return dateDiff;
      return (Number(b.unitsSold || 0) - Number(a.unitsSold || 0)) || (Number(b.avgRating || 0) - Number(a.avgRating || 0));
    };

    if (effectiveSort === 'price_asc') list.sort((a, b) => a.salePrice - b.salePrice);
    else if (effectiveSort === 'price_desc') list.sort((a, b) => b.salePrice - a.salePrice);
    else if (effectiveSort === 'rating') {
      list.sort(
        (a, b) =>
          b.avgRating - a.avgRating || b.ratingCount - a.ratingCount || b.unitsSold - a.unitsSold
      );
    } else if (effectiveSort === 'popular') {
      list.sort(byCustomerHistoryThenPop);
    } else if (effectiveSort === 'name_asc') list.sort((a, b) => a.name.localeCompare(b.name));
    else if (effectiveSort === 'newest') {
      list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }
    return list;
  }, [products, searchTerm, categoryId, subcategoryId, minPrice, maxPrice, quickFilter, sortBy]);

  const hasFilters =
    categoryId !== 'ALL' ||
    subcategoryId !== 'ALL' ||
    quickFilter !== 'all' ||
    searchTerm ||
    minPrice ||
    maxPrice;

  const filterKey = `${searchTerm}|${categoryId}|${subcategoryId}|${minPrice}|${maxPrice}|${quickFilter}|${sortBy}`;
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 });
  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PRODUCTS_PER_PAGE));
  const currentPage = Math.min(
    Math.max(1, pageState.key === filterKey ? pageState.page : 1),
    totalPages
  );

  const paginatedProducts = useMemo(() => {
    const start = (currentPage - 1) * PRODUCTS_PER_PAGE;
    return filteredProducts.slice(start, start + PRODUCTS_PER_PAGE);
  }, [filteredProducts, currentPage]);

  const handlePageChange = (nextPage) => {
    const clamped = Math.min(Math.max(1, Number(nextPage) || 1), totalPages);
    setPageState({ key: filterKey, page: clamped });
    catalogTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div ref={catalogTopRef} className="flex-1 flex w-full min-h-0 relative lg:gap-2.5 items-start">
      <div className="flex-1 min-w-0 flex flex-col space-y-2.5">
        {/* Compact Latest Order History Strip (Strictly this customer's latest 5 orders) */}
        {latestOrderHistory.length > 0 && (
          <div className="bg-gradient-to-r from-emerald-50/90 via-teal-50/50 to-indigo-50/70 dark:from-emerald-950/35 dark:via-slate-900 dark:to-indigo-950/30 border border-emerald-200/80 dark:border-emerald-900/60 rounded-xl p-2 sm:p-2.5 shadow-2xs space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setHistoryOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 text-left cursor-pointer min-w-0"
              >
                <span className="w-5.5 h-5.5 rounded-md bg-[#064635] dark:bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <History className="w-3 h-3" />
                </span>
                <span className="text-[11px] font-extrabold text-slate-900 dark:text-white truncate">
                  Your Latest Order History ({latestOrderHistory.length} of {myOrders.length})
                </span>
                {historyOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                )}
              </button>
              <div className="flex items-center gap-2 shrink-0">
                {orderedBeforeCount > 0 && (
                  <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/90 dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-[9px] font-bold text-emerald-700 dark:text-emerald-300">
                    <RotateCcw className="w-2.5 h-2.5" /> {orderedBeforeCount} previously ordered pinned first
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => navigateToView('orders')}
                  className="text-[10px] font-bold text-[#064635] dark:text-emerald-300 hover:underline cursor-pointer"
                >
                  View all
                </button>
              </div>
            </div>

            <AnimatePresence initial={false}>
              {historyOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="overflow-hidden"
                >
                  <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1.5">
                    {latestOrderHistory.map((ord) => {
                      const meta = ORDER_STATUS_META[ord.status];
                      const pillCls = meta?.pillCls || 'bg-slate-100 text-slate-700';
                      const addedCount = reorderedMap[ord.id];
                      const itemCount = Array.isArray(ord.items) ? ord.items.length : 0;
                      const reorderableCount = (ord.items || []).filter((it) => productById.has(it.productId)).length;
                      return (
                        <div
                          key={ord.id}
                          onClick={() => handleSelectOrder(ord)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') handleSelectOrder(ord);
                          }}
                          className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-400 dark:hover:border-emerald-600 rounded-lg px-2 py-1.5 flex flex-col justify-between gap-1 cursor-pointer transition-all hover:shadow-xs"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono text-[9.5px] font-black text-indigo-700 dark:text-indigo-300 truncate">
                              {ord.orderNumber}
                            </span>
                            <span className={`px-1.5 py-0.2 rounded-full text-[8px] font-bold shrink-0 ${pillCls}`}>
                              {meta?.shortLabel || ord.status}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-1 text-[9px] text-slate-500 dark:text-slate-400">
                            <span>
                              {new Date(ord.createdAt).toLocaleDateString('en-IN', {
                                day: '2-digit',
                                month: 'short'
                              })}{' '}
                              · {itemCount} item{itemCount === 1 ? '' : 's'}
                            </span>
                            <strong className="font-mono text-[9.5px] text-slate-900 dark:text-white">
                              {fmtCompactINR(ord.grandTotal)}
                            </strong>
                          </div>
                          {reorderableCount > 0 && (
                            <button
                              type="button"
                              onClick={(e) => handleReorder(ord, e)}
                              className={`mt-0.5 h-5.5 w-full rounded-md text-[9px] font-bold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                                addedCount
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-emerald-50 hover:bg-[#064635] text-[#064635] hover:text-white dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-600 dark:hover:text-white'
                              }`}
                            >
                              {addedCount ? (
                                <>
                                  <Check className="w-2.5 h-2.5" /> Added {addedCount} to cart
                                </>
                              ) : (
                                <>
                                  <RotateCcw className="w-2.5 h-2.5" /> Reorder ({reorderableCount})
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* Filter & Wrapped Categories Panel (uses Universal Search in Header) */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-2.5 sm:p-3 shadow-2xs space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {searchTerm.trim() ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-[10.5px] font-bold text-[#2F588C] dark:text-sky-300">
                <Search className="w-3 h-3" />
                Search: &ldquo;{searchTerm}&rdquo;
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="hover:text-rose-600 cursor-pointer"
                  aria-label="Clear search filter"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ) : (
              <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
                {filteredProducts.length} / {products.length} products • Min. order qty applies
              </span>
            )}

            <div className="flex items-center gap-1.5 ml-auto flex-wrap">
              <SearchableSelect
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="h-7 px-2 text-[10.5px] font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="popular">Sort: Ordered Before &amp; Top</option>
                <option value="rating">Sort: Top Rated</option>
                <option value="price_asc">Price: Low → High</option>
                <option value="price_desc">Price: High → Low</option>
                <option value="name_asc">Name: A → Z</option>
                <option value="newest">Newest First</option>
              </SearchableSelect>

              <button
                type="button"
                onClick={() => setShowPriceFilter((v) => !v)}
                className={`h-7 px-2 rounded-lg border text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  showPriceFilter || minPrice || maxPrice
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span className="hidden sm:inline">Price</span>
              </button>

              {/* Grid / List View Switcher */}
              <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`h-6 px-2 rounded-md text-[10px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                    viewMode === 'grid'
                      ? 'bg-[#064635] text-white shadow-2xs dark:bg-emerald-600'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                  title="Grid Card View"
                >
                  <LayoutGrid className="w-3 h-3" />
                  <span className="hidden sm:inline">Grid</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`h-6 px-2 rounded-md text-[10px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                    viewMode === 'list'
                      ? 'bg-[#064635] text-white shadow-2xs dark:bg-emerald-600'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                  title="Wholesale Order Sheet (List View)"
                >
                  <List className="w-3 h-3" />
                  <span className="hidden sm:inline">List</span>
                </button>
              </div>

              {cartCollapsed && (
                <button
                  type="button"
                  onClick={() => {
                    setCartPopupVisible(false);
                    setCartCollapsed(false);
                  }}
                  className="hidden lg:inline-flex h-7 px-2.5 rounded-lg bg-[#064635] hover:bg-[#0B5D47] text-white text-[10.5px] font-bold items-center gap-1 cursor-pointer shadow-xs"
                >
                  <PanelRightOpen className="w-3 h-3" />
                  <span>Show Cart ({cartTotals.count})</span>
                </button>
              )}
            </div>
          </div>

          <AnimatePresence>
            {showPriceFilter && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden"
              >
                <div className="flex items-center gap-1.5 pt-0.5">
                  <span className="text-[10px] font-bold text-slate-500">Price Range:</span>
                  <Input
                    type="number"
                    value={minPrice}
                    onChange={(e) => setMinPrice(e.target.value)}
                    placeholder="Min ₹"
                    className="w-20 h-7 text-[11px] font-mono rounded-lg"
                  />
                  <span className="text-slate-400 text-xs">–</span>
                  <Input
                    type="number"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                    placeholder="Max ₹"
                    className="w-20 h-7 text-[11px] font-mono rounded-lg"
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Smart Quick Filters */}
          <div className="flex items-center flex-wrap gap-1">
            {[
              { id: 'all', label: 'All Products', icon: Layers },
              ...(orderedBeforeCount > 0
                ? [{ id: 'ordered_before', label: `Ordered Before (${orderedBeforeCount})`, icon: RotateCcw }]
                : []),
              { id: 'top_selling', label: 'Top Selling', icon: Flame },
              { id: 'top_rated', label: 'Top Rated', icon: Star },
              { id: 'low_cost', label: 'Low Cost', icon: TrendingDown }
            ].map((pill) => {
              const Icon = pill.icon;
              const active = quickFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => {
                    setQuickFilter(pill.id);
                    if (pill.id === 'low_cost') setSortBy('price_asc');
                    else if (pill.id === 'top_rated') setSortBy('rating');
                    else if (pill.id === 'top_selling') setSortBy('popular');
                    else if (pill.id === 'all' && sortBy === 'price_asc') setSortBy('popular');
                  }}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border inline-flex items-center gap-1 transition-all cursor-pointer ${
                    active
                      ? 'bg-[#064635] text-white border-[#064635] dark:bg-emerald-600 dark:border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{pill.label}</span>
                </button>
              );
            })}

            {hasFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-2 py-1 text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
              >
                Clear all
              </button>
            )}

            <span className="ml-auto text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
              Showing <strong className="text-slate-800 dark:text-white">{filteredProducts.length}</strong> / {products.length}
            </span>
          </div>

          {/* Non-Overflowing Wrapped Categories + Subcategories */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[9.5px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mr-1 inline-flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> Categories
              </span>
              <button
                type="button"
                onClick={() => {
                  setCategoryId('ALL');
                  setSubcategoryId('ALL');
                }}
                className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border transition-all cursor-pointer inline-flex items-center gap-1 ${
                  categoryId === 'ALL'
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-emerald-600 dark:border-emerald-500 shadow-xs'
                    : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                }`}
              >
                <span>All</span>
                <span
                  className={`text-[9px] font-mono px-1 rounded-full ${
                    categoryId === 'ALL'
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  {products.length}
                </span>
              </button>
              {categories.map((cat) => {
                const active = categoryId === cat.id;
                const count = categoryCounts.get(cat.id) || 0;
                const catTheme = getCategoryTheme(cat.name);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setCategoryId(active ? 'ALL' : cat.id);
                      setSubcategoryId('ALL');
                    }}
                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border transition-all cursor-pointer inline-flex items-center gap-1 ${
                      active
                        ? `${catTheme.activeBg} shadow-xs`
                        : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full shrink-0 ${active ? 'bg-white' : catTheme.dot}`} />
                    <span>{cat.name}</span>
                    <span className={`text-[9px] font-mono ${active ? 'text-white/90' : 'text-slate-400'}`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <AnimatePresence initial={false}>
              {categoryId !== 'ALL' && availableSubcategories.length > 0 && (
                <motion.div
                  key={categoryId}
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="overflow-hidden"
                >
                  <div className="p-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900 flex items-center flex-wrap gap-1.5">
                    <span className="text-[9.5px] font-black uppercase tracking-wide text-emerald-800 dark:text-emerald-300 mr-0.5 inline-flex items-center gap-0.5">
                      <ChevronRight className="w-3 h-3" /> {activeCategoryName} Subcategories:
                    </span>
                    <button
                      type="button"
                      onClick={() => setSubcategoryId('ALL')}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-all cursor-pointer ${
                        subcategoryId === 'ALL'
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-800 hover:bg-teal-50'
                      }`}
                    >
                      All {activeCategoryName} ({categoryCounts.get(categoryId) || 0})
                    </button>
                    {availableSubcategories.map((sub) => {
                      const active = subcategoryId === sub.id;
                      const count = subcategoryCounts.get(sub.id) || 0;
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => setSubcategoryId(active ? 'ALL' : sub.id)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-all cursor-pointer inline-flex items-center gap-1 ${
                            active
                              ? 'bg-emerald-700 text-white border-emerald-700 shadow-2xs'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-emerald-200 dark:border-emerald-800 hover:border-emerald-500'
                          }`}
                        >
                          <span>{sub.name}</span>
                          <span className={`text-[9px] font-mono ${active ? 'text-emerald-100' : 'text-slate-400'}`}>
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Ordering Legend Strip (zero stock leak) */}
        {!catalogLoading && filteredProducts.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[10.5px]">
            <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
              <span className="font-semibold">Ordering:</span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 font-bold text-[9.5px]">
                Minimum Order Qty (MOQ) applies per item
              </span>
            </div>
            <span className="text-emerald-700 dark:text-emerald-400 font-bold text-[10px]">
              Green outline = in cart
            </span>
          </div>
        )}

        {/* Product Results */}
        {catalogLoading ? (
          <div className="p-12 text-center text-slate-400 text-xs">Loading product catalog...</div>
        ) : filteredProducts.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
            <Package className="w-8 h-8 mx-auto text-slate-300" />
            <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
              No products match your selection
            </p>
            <Button size="sm" variant="outline" onClick={clearAllFilters} className="h-7 text-[11px]">
              Clear filters
            </Button>
          </div>
        ) : viewMode === 'grid' ? (
          <div
            className={`grid gap-2 ${
              cartCollapsed
                ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'
                : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5'
            }`}
          >
            {paginatedProducts.map((prod) => {
              const inCart = cartByProductId.get(prod.id);
              const isWished = wishlistIdSet.has(prod.id);
              const moq = getMinOrderQty(prod);
              const moqPill = getMoqPill(moq, prod.uomName || 'pcs');
              const catTheme = getCategoryTheme(prod.categoryName || prod.code);
              const isFlashing = recentAddedFlashId === prod.id;
              return (
                <motion.div
                  key={prod.id}
                  layout="position"
                  animate={isFlashing ? { scale: [1, 1.03, 1] } : {}}
                  transition={{ duration: 0.22 }}
                  className={`bg-white dark:bg-slate-900 rounded-xl p-2.5 flex flex-col justify-between gap-2 transition-all border border-t-[3px] ${catTheme.topBorder} ${
                    inCart
                      ? 'border-[#064635] dark:border-emerald-500 ring-1 ring-[#064635]/40 dark:ring-emerald-500/40 shadow-sm'
                      : 'border-slate-200/90 dark:border-slate-800 hover:shadow-md'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-[10px] font-bold text-slate-400 truncate">
                        {prod.code}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${moqPill.cls}`}>
                          {moqPill.text}
                        </span>
                        <motion.button
                          whileTap={{ scale: 0.78 }}
                          type="button"
                          onClick={() => toggleWishlistMut.mutate(prod.id)}
                          className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                            isWished
                              ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-500'
                              : 'text-slate-300 dark:text-slate-600 hover:text-rose-500 hover:bg-rose-50/70 dark:hover:bg-rose-950/30'
                          }`}
                          title={isWished ? 'Remove from Wishlist' : 'Save to Wishlist'}
                          aria-label="Toggle wishlist"
                        >
                          <Heart className={`w-3.5 h-3.5 ${isWished ? 'fill-rose-500' : ''}`} />
                        </motion.button>
                      </div>
                    </div>

                    <div>
                      <h3 className="font-extrabold text-[11.5px] text-slate-900 dark:text-white leading-tight line-clamp-2">
                        {prod.name}
                      </h3>
                      <p className={`text-[9.5px] font-semibold truncate mt-0.5 ${catTheme.text}`}>
                        {prod.subcategoryName || prod.categoryName}
                      </p>
                      {Number(prod.myOrderCount || 0) > 0 && (
                        <div
                          className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-[8.5px] font-extrabold text-indigo-700 dark:text-indigo-300"
                          title={`Ordered ${prod.myOrderCount} time(s) • ${prod.myTotalQty} ${prod.uomName} total${prod.myLastOrderedAt ? ` • Last: ${new Date(prod.myLastOrderedAt).toLocaleDateString('en-IN')}` : ''}`}
                        >
                          <RotateCcw className="w-2.5 h-2.5 shrink-0" />
                          <span>Ordered before · {prod.myOrderCount}×</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1 pt-0.5">
                      <div className="flex items-center gap-0.5" title="Rate this product">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => rateProductMut.mutate({ productId: prod.id, rating: star })}
                            className="cursor-pointer hover:scale-125 transition-transform"
                          >
                            <Star
                              className={`w-3 h-3 ${
                                star <= Math.round(prod.myRating || prod.avgRating || 0)
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-slate-300 dark:text-slate-700'
                              }`}
                            />
                          </button>
                        ))}
                        {prod.avgRating > 0 && (
                          <span className="ml-0.5 font-mono text-[9.5px] text-slate-500">
                            {prod.avgRating}
                          </span>
                        )}
                      </div>
                      {prod.unitsSold > 0 && (
                        <span className="text-[9.5px] font-bold text-orange-600 dark:text-orange-400 inline-flex items-center gap-0.5 shrink-0">
                          <Flame className="w-3 h-3" />
                          {prod.unitsSold}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1.5">
                    <div className="min-w-0 leading-tight">
                      <div className="text-[13px] font-black font-mono text-slate-900 dark:text-white truncate">
                        {fmtCompactINR(prod.salePrice)}
                        <span className="text-[9.5px] font-medium text-slate-400">/{prod.uomName}</span>
                      </div>
                    </div>

                    {inCart ? (
                      <div className="flex flex-col items-end gap-0.5 shrink-0">
                        <EmeraldPillStepper
                          size="sm"
                          value={inCart.quantity}
                          unit={prod.uomName || 'pcs'}
                          onDecrement={() => handleStepDecrement(prod)}
                          onIncrement={(e) => handleQuickAdd(prod, e, 1)}
                          onChange={(q) => updateCartQty(prod.id, q)}
                        />
                        {Number(inCart.quantity || 0) < moq && (
                          <span className="text-[8.5px] font-bold text-rose-600 dark:text-rose-400">
                            Min. {moq} required
                          </span>
                        )}
                      </div>
                    ) : (
                      <motion.button
                        whileTap={{ scale: 0.9 }}
                        type="button"
                        onClick={(e) => handleQuickAdd(prod, e)}
                        className="h-7.5 px-3 rounded-full bg-[#064635] hover:bg-[#0B5D47] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-[#DCFCE7] dark:text-white text-[10.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer shadow-xs shrink-0"
                      >
                        <Plus className="w-3 h-3 stroke-[2.5]" /> Add{moq > 1 ? ` ${moq}` : ''}
                      </motion.button>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl shadow-2xs overflow-hidden">
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-[10.5px] border-collapse">
                <thead className="bg-emerald-50/70 dark:bg-slate-950/80 text-[9.5px] font-bold uppercase text-emerald-900 dark:text-emerald-300 border-b border-emerald-100 dark:border-slate-800">
                  <tr>
                    <th className="py-2 px-2.5 text-left">SKU Code</th>
                    <th className="py-2 px-2 text-left">Category</th>
                    <th className="py-2 px-2 text-left">Product</th>
                    <th className="py-2 px-2 text-center">Min Order</th>
                    <th className="py-2 px-2 text-right">Rate</th>
                    <th className="py-2 px-2 text-center">Wishlist</th>
                    <th className="py-2 px-2 text-center w-24">Quantity</th>
                    <th className="py-2 px-2.5 text-right w-20">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginatedProducts.map((prod) => {
                    const inCart = cartByProductId.get(prod.id);
                    const isWished = wishlistIdSet.has(prod.id);
                    const qty = inCart ? Number(inCart.quantity || 0) : 0;
                    const amount = qty * Number(prod.salePrice || 0);
                    const moq = getMinOrderQty(prod);
                    const moqPill = getMoqPill(moq, prod.uomName || 'pcs');
                    const catTheme = getCategoryTheme(prod.categoryName || prod.code);

                    return (
                      <tr
                        key={prod.id}
                        className={`transition-colors ${
                          qty > 0
                            ? 'bg-emerald-50/70 dark:bg-emerald-950/35'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/30'
                        }`}
                      >
                        <td className="py-1.5 px-2.5 font-mono text-[10px] font-extrabold text-[#064635] dark:text-emerald-300 whitespace-nowrap">
                          {prod.code}
                        </td>
                        <td className="py-1.5 px-2 text-[10px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {prod.categoryName}
                        </td>
                        <td className="py-1.5 px-2 min-w-[155px]">
                          <div className="flex items-center gap-2">
                            <span className={`w-1 h-5.5 rounded-full shrink-0 ${catTheme.bar}`} />
                            <div className="min-w-0 leading-tight">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-extrabold text-[11px] text-slate-900 dark:text-white truncate">
                                  {prod.name}
                                </span>
                                {Number(prod.myOrderCount || 0) > 0 && (
                                  <span
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-[8.5px] font-extrabold text-indigo-700 dark:text-indigo-300 whitespace-nowrap shrink-0"
                                    title={`Ordered ${prod.myOrderCount} time(s) • ${prod.myTotalQty} ${prod.uomName} total${prod.myLastOrderedAt ? ` • Last: ${new Date(prod.myLastOrderedAt).toLocaleDateString('en-IN')}` : ''}`}
                                  >
                                    <RotateCcw className="w-2.5 h-2.5 shrink-0" />
                                    Ordered before · {prod.myOrderCount}×
                                  </span>
                                )}
                              </div>
                              {prod.subcategoryName && (
                                <div className={`text-[9px] font-semibold truncate ${catTheme.text}`}>
                                  {prod.subcategoryName}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-2 px-2 text-center whitespace-nowrap">
                          <span className={`text-[9.5px] font-bold px-2.5 py-0.5 rounded-full border ${moqPill.cls}`}>
                            {moqPill.text}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-right font-mono font-bold whitespace-nowrap">
                          {fmtINR(prod.salePrice)}
                          <span className="text-[9px] text-slate-400 font-normal">/{prod.uomName}</span>
                        </td>
                        <td className="py-2 px-2 text-center">
                          <motion.button
                            whileTap={{ scale: 0.78 }}
                            type="button"
                            onClick={() => toggleWishlistMut.mutate(prod.id)}
                            className={`w-7 h-7 mx-auto rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                              isWished
                                ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-500'
                                : 'text-slate-300 dark:text-slate-600 hover:text-rose-500'
                            }`}
                            title={isWished ? 'Remove from Wishlist' : 'Save to Wishlist'}
                          >
                            <Heart className={`w-3.5 h-3.5 ${isWished ? 'fill-rose-500' : ''}`} />
                          </motion.button>
                        </td>
                        <td className="py-2 px-2 text-center whitespace-nowrap">
                          {qty > 0 ? (
                            <div className="inline-flex flex-col items-center gap-0.5">
                              <EmeraldPillStepper
                                size="sm"
                                value={qty}
                                unit={prod.uomName || 'pcs'}
                                onDecrement={() => handleStepDecrement(prod)}
                                onIncrement={(e) => handleQuickAdd(prod, e, 1)}
                                onChange={(nextQty) => {
                                  if (nextQty <= 0) removeFromCart(prod.id);
                                  else if (inCart) updateCartQty(prod.id, nextQty);
                                  else addToCart(prod, Math.max(moq, nextQty));
                                }}
                              />
                              {qty < moq && (
                                <span className="text-[8.5px] font-bold text-rose-600 dark:text-rose-400">
                                  Need {moq - qty} more
                                </span>
                              )}
                            </div>
                          ) : (
                            <motion.button
                              whileTap={{ scale: 0.9 }}
                              type="button"
                              onClick={(e) => handleQuickAdd(prod, e)}
                              className="h-7.5 px-3 rounded-full bg-[#064635] hover:bg-[#0B5D47] dark:bg-emerald-600 text-[#DCFCE7] dark:text-white text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" /> Add{moq > 1 ? ` ${moq}` : ''}
                            </motion.button>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-extrabold text-[11px] whitespace-nowrap">
                          {qty > 0 ? fmtINR(amount) : <span className="text-slate-300 dark:text-slate-700">—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Compact Row List */}
            <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {paginatedProducts.map((prod) => {
                const inCart = cartByProductId.get(prod.id);
                const isWished = wishlistIdSet.has(prod.id);
                const qty = inCart ? Number(inCart.quantity || 0) : 0;
                const moq = getMinOrderQty(prod);
                const moqPill = getMoqPill(moq, prod.uomName || 'pcs');
                const catTheme = getCategoryTheme(prod.categoryName || prod.code);

                return (
                  <div
                    key={prod.id}
                    className={`p-2.5 flex items-center justify-between gap-2 ${
                      qty > 0 ? 'bg-emerald-50/70 dark:bg-emerald-950/35' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className={`w-1 h-8 rounded-full shrink-0 ${catTheme.bar}`} />
                      <div className="min-w-0 leading-tight">
                        <div className="font-bold text-[11px] flex items-center gap-1 min-w-0">
                          <span className="truncate">{prod.name}</span>
                          {Number(prod.myOrderCount || 0) > 0 && (
                            <span
                              className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-[7.5px] font-extrabold text-indigo-700 dark:text-indigo-300 shrink-0"
                              title={`Ordered before · ${prod.myOrderCount}×`}
                            >
                              <RotateCcw className="w-2 h-2" /> {prod.myOrderCount}×
                            </span>
                          )}
                        </div>
                        <div className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                          <span>{prod.code}</span>
                          <span>
                            {fmtCompactINR(prod.salePrice)}/{prod.uomName}
                          </span>
                          <span className={`px-1 rounded border text-[8.5px] font-bold ${moqPill.cls}`}>
                            {moqPill.text}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleWishlistMut.mutate(prod.id)}
                        className={`p-1 rounded-full cursor-pointer ${
                          isWished ? 'text-rose-500' : 'text-slate-300 dark:text-slate-600'
                        }`}
                      >
                        <Heart className={`w-3.5 h-3.5 ${isWished ? 'fill-rose-500' : ''}`} />
                      </button>
                      {qty > 0 ? (
                        <div className="flex flex-col items-end gap-0.5">
                          <EmeraldPillStepper
                            size="sm"
                            value={qty}
                            unit={prod.uomName || 'pcs'}
                            onDecrement={() => handleStepDecrement(prod)}
                            onIncrement={(e) => handleQuickAdd(prod, e, 1)}
                            onChange={(nextQty) => {
                              if (nextQty <= 0) removeFromCart(prod.id);
                              else if (inCart) updateCartQty(prod.id, nextQty);
                              else addToCart(prod, Math.max(moq, nextQty));
                            }}
                          />
                          {qty < moq && (
                            <span className="text-[8.5px] font-bold text-rose-600 dark:text-rose-400">
                              Min. {moq}
                            </span>
                          )}
                        </div>
                      ) : (
                        <motion.button
                          whileTap={{ scale: 0.9 }}
                          type="button"
                          onClick={(e) => handleQuickAdd(prod, e)}
                          className="h-7 px-2.5 rounded-full bg-[#064635] text-[#DCFCE7] text-[10px] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" /> Add{moq > 1 ? ` ${moq}` : ''}
                        </motion.button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Reusable Pagination (15 products per page) */}
        {!catalogLoading && filteredProducts.length > 0 && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl px-2 py-1 shadow-2xs">
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              totalRecords={filteredProducts.length}
              pageSize={PRODUCTS_PER_PAGE}
              onPageChange={handlePageChange}
            />
          </div>
        )}

        {/* Wholesale Sticky Summary Bar (when cart collapsed on desktop list view) */}
        {viewMode === 'list' && cartCollapsed && liveCart.length > 0 && (
          <div className="hidden lg:flex sticky bottom-2 z-20 items-center justify-between gap-4 px-4 py-2.5 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-emerald-200 dark:border-emerald-800 shadow-lg text-[11px]">
            <div className="flex items-center gap-5 font-mono">
              <div>
                <span className="text-[9.5px] font-sans text-slate-400 block">Items</span>
                <strong>
                  {liveCart.length} ({cartTotals.count}u)
                </strong>
              </div>
              <div>
                <span className="text-[9.5px] font-sans text-slate-400 block">Taxable</span>
                <strong>{fmtINR(cartTotals.subtotal)}</strong>
              </div>
              <div>
                <span className="text-[9.5px] font-sans text-slate-400 block">Packing &amp; Delivery</span>
                <strong>{fmtINR(cartTotals.packingCharges)}</strong>
              </div>
              <div>
                <span className="text-[9.5px] font-sans text-slate-400 block">Total GST</span>
                <strong>{fmtINR(cartTotals.gst)}</strong>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="text-right font-mono mr-1">
                <span className="text-[9px] font-sans text-slate-400 block">Grand Total</span>
                <strong className="text-base font-black text-[#064635] dark:text-emerald-400">
                  {fmtINR(cartTotals.estimatedTotal)}
                </strong>
              </div>
              <Button
                size="sm"
                disabled={submitCartMut.isPending || belowMoqItems.length > 0}
                onClick={() => openOrderConfirm()}
                className="h-9 px-4 text-[11.5px] font-bold bg-[#064635] hover:bg-[#0B5D47] text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {belowMoqItems.length > 0 ? `Reach MOQ (${belowMoqItems.length})` : 'Place Order'}
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Desktop Collapsible Floating Cart (compact 300px rail for 100% zoom) */}
      <AnimatePresence initial={false}>
        {!cartCollapsed && (
          <motion.aside
            key="desktop-cart"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 300, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeInOut' }}
            className="hidden lg:flex flex-col shrink-0 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm sticky top-0 max-h-[calc(100vh-4.25rem)] overflow-hidden"
          >
            <div className="w-[300px] flex flex-col min-h-0 max-h-[calc(100vh-4.25rem)]">
              <CustomerPortalCartPanel
                variant="sidebar"
                onClose={() => {
                  setCartPopupVisible(false);
                  setCartCollapsed(true);
                }}
              />
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Mobile / Tablet Sticky Bottom Cart Bar */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#064635] dark:bg-[#04241C] text-white px-3.5 py-2.5 border-t border-emerald-400/20 shadow-xl flex items-center justify-between gap-3">
        <div className="leading-tight min-w-0">
          <div className="text-[10px] text-emerald-200">
            {cartTotals.count} {cartTotals.count === 1 ? 'unit' : 'units'} ({liveCart.length} lines)
          </div>
          <div className="font-mono font-black text-sm truncate">
            {fmtINR(cartTotals.estimatedTotal)}
          </div>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setCartPopupVisible(false);
            setMobileCartOpen(true);
          }}
          className="h-8.5 px-3.5 rounded-full bg-[#DCFCE7] hover:bg-[#BBF7D0] text-[#064635] font-black text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ShoppingCart className="w-3.5 h-3.5" />
          View Cart ({cartTotals.count})
        </Button>
      </div>

      {/* Mobile / Tablet Slide-Over Cart Drawer */}
      <AnimatePresence>
        {mobileCartOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileCartOpen(false)}
              className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            />
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              className="relative z-10 w-full max-w-[345px] h-full shadow-2xl overflow-hidden"
            >
              <CustomerPortalCartPanel
                variant="drawer"
                onClose={() => {
                  setCartPopupVisible(false);
                  setMobileCartOpen(false);
                }}
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
