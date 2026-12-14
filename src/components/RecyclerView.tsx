import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ArrowUp } from 'lucide-react';

export interface RecyclerViewHandle {
  scrollToIndex: (index: number, behavior?: ScrollBehavior) => void;
  scrollToTop: (behavior?: ScrollBehavior) => void;
}

interface RecyclerViewProps<T> {
  items: T[];
  getItemKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => React.ReactNode;
  estimatedItemHeight?: number;
  gap?: number;
  overscan?: number;
  paddingClassName?: string;
  /** Keep specific item keys mounted even if outside viewport (e.g. active editing card) */
  pinnedKeys?: string[];
  /** Number of items above which DOM recycling/windowing activates */
  recycleThreshold?: number;
  /** Sticky header offset in px used when programmatically scrolling to an index */
  scrollOffsetTop?: number;
  emptyState?: React.ReactNode;
  ariaLabel?: string;
}

interface MeasuredSlotProps {
  itemKey: string;
  onMeasure: (key: string, height: number) => void;
  children: React.ReactNode;
}

const MeasuredSlot: React.FC<MeasuredSlotProps> = ({
  itemKey,
  onMeasure,
  children,
}) => {
  const slotRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const node = slotRef.current;
    if (!node) return;

    const report = () => {
      const h = Math.ceil(node.getBoundingClientRect().height);
      if (h > 0) {
        onMeasure(itemKey, h);
      }
    };

    report();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      report();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [itemKey, onMeasure]);

  return (
    <div ref={slotRef} data-recycler-key={itemKey}>
      {children}
    </div>
  );
};

/**
 * Window-scrolling virtualized RecyclerView.
 * Uses native document/window scrolling (no nested scroll container or overscroll trap)
 * so tall expanded/editable CardViews scroll smoothly up & down on desktop, mobile, and Android WebView.
 */
function RecyclerViewInner<T>(
  {
    items,
    getItemKey,
    renderItem,
    estimatedItemHeight = 112,
    gap = 12,
    overscan = 4,
    paddingClassName = 'p-3 sm:p-4',
    pinnedKeys = [],
    recycleThreshold = 12,
    scrollOffsetTop = 76,
    emptyState = null,
    ariaLabel = 'Daftar gulir',
  }: RecyclerViewProps<T>,
  ref: React.ForwardedRef<RecyclerViewHandle>
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const heightsRef = useRef<Map<string, number>>(new Map());
  const [measureVersion, setMeasureVersion] = useState(0);
  const [relativeScrollTop, setRelativeScrollTop] = useState(0);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [viewportHeight, setViewportHeight] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight : 720
  );

  const shouldRecycle = items.length > recycleThreshold;

  const handleMeasure = useCallback((key: string, height: number) => {
    const prev = heightsRef.current.get(key);
    if (prev !== height) {
      heightsRef.current.set(key, height);
      setMeasureVersion((v) => v + 1);
    }
  }, []);

  // Prune stale keys from height cache when items shrink
  useEffect(() => {
    const activeKeys = new Set(items.map((item, idx) => getItemKey(item, idx)));
    let pruned = false;
    for (const key of heightsRef.current.keys()) {
      if (!activeKeys.has(key)) {
        heightsRef.current.delete(key);
        pruned = true;
      }
    }
    if (pruned) {
      setMeasureVersion((v) => v + 1);
    }
  }, [items, getItemKey]);

  // Track window scroll position relative to the RecyclerView container
  useEffect(() => {
    if (typeof window === 'undefined') return;

    let rafId: number | null = null;
    const syncScroll = () => {
      rafId = null;
      const node = containerRef.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      const nextRelativeTop = Math.max(0, -rect.top);
      const nextShowTop = nextRelativeTop > 420;
      setShowScrollTop((prev) => (prev !== nextShowTop ? nextShowTop : prev));

      if (shouldRecycle) {
        setRelativeScrollTop((prev) =>
          Math.abs(prev - nextRelativeTop) >= 8 ? nextRelativeTop : prev
        );
        setViewportHeight((prev) =>
          prev !== window.innerHeight ? window.innerHeight : prev
        );
      }
    };

    const onScrollOrResize = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(syncScroll);
    };

    syncScroll();
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });

    return () => {
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [items.length, shouldRecycle]);

  // Compute cumulative layout offsets for dynamic-height recycling
  const layout = useMemo(() => {
    const offsets: number[] = new Array(items.length);
    const sizes: number[] = new Array(items.length);
    let cursor = 0;

    for (let i = 0; i < items.length; i += 1) {
      const key = getItemKey(items[i], i);
      const h = heightsRef.current.get(key) ?? estimatedItemHeight;
      offsets[i] = cursor;
      sizes[i] = h;
      cursor += h + (i < items.length - 1 ? gap : 0);
    }

    return {
      offsets,
      sizes,
      totalHeight: cursor,
      version: measureVersion,
    };
  }, [items, getItemKey, estimatedItemHeight, gap, measureVersion]);

  const visibleRange = useMemo(() => {
    if (!shouldRecycle || items.length === 0) {
      return { start: 0, end: items.length - 1 };
    }

    const { offsets, sizes } = layout;

    // Binary search first visible item
    let low = 0;
    let high = items.length - 1;
    let startIdx = 0;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (offsets[mid] + sizes[mid] >= relativeScrollTop) {
        startIdx = mid;
        high = mid - 1;
      } else {
        low = mid + 1;
      }
    }

    const viewportBottom = relativeScrollTop + viewportHeight;
    let endIdx = startIdx;
    while (endIdx < items.length - 1 && offsets[endIdx] <= viewportBottom) {
      endIdx += 1;
    }

    return {
      start: Math.max(0, startIdx - overscan),
      end: Math.min(items.length - 1, endIdx + overscan),
    };
  }, [
    shouldRecycle,
    items.length,
    layout,
    relativeScrollTop,
    viewportHeight,
    overscan,
  ]);

  const indicesToRender = useMemo(() => {
    if (items.length === 0) return [];
    if (!shouldRecycle) {
      return items.map((_, idx) => idx);
    }

    const indexSet = new Set<number>();
    for (let i = visibleRange.start; i <= visibleRange.end; i += 1) {
      indexSet.add(i);
    }

    if (pinnedKeys.length > 0) {
      const pinnedSet = new Set(pinnedKeys);
      items.forEach((item, idx) => {
        if (pinnedSet.has(getItemKey(item, idx))) {
          indexSet.add(idx);
        }
      });
    }

    return Array.from(indexSet).sort((a, b) => a - b);
  }, [items, shouldRecycle, visibleRange, pinnedKeys, getItemKey]);

  const scrollToListTop = useCallback(
    (behavior: ScrollBehavior = 'smooth') => {
      const node = containerRef.current;
      if (!node || typeof window === 'undefined') return;
      const containerDocTop = node.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({
        top: Math.max(0, containerDocTop - scrollOffsetTop),
        behavior,
      });
    },
    [scrollOffsetTop]
  );

  useImperativeHandle(
    ref,
    () => ({
      scrollToIndex: (index: number, behavior: ScrollBehavior = 'smooth') => {
        const node = containerRef.current;
        if (!node || typeof window === 'undefined' || index < 0 || index >= items.length) {
          return;
        }
        const key = getItemKey(items[index], index);
        const mountedEl = node.querySelector<HTMLElement>(
          `[data-recycler-key="${CSS.escape(key)}"]`
        );
        if (mountedEl) {
          const rect = mountedEl.getBoundingClientRect();
          const targetTop = rect.top + window.scrollY - scrollOffsetTop;
          window.scrollTo({
            top: Math.max(0, targetTop),
            behavior,
          });
          return;
        }
        const containerDocTop = node.getBoundingClientRect().top + window.scrollY;
        const offset = layout.offsets[index] ?? 0;
        window.scrollTo({
          top: Math.max(0, containerDocTop + offset - scrollOffsetTop),
          behavior,
        });
      },
      scrollToTop: scrollToListTop,
    }),
    [items, getItemKey, layout.offsets, scrollOffsetTop, scrollToListTop]
  );

  if (items.length === 0) {
    return <>{emptyState}</>;
  }

  const lastIndex = indicesToRender[indicesToRender.length - 1] ?? items.length - 1;
  const bottomOffset = shouldRecycle
    ? (layout.offsets[lastIndex] ?? 0) + (layout.sizes[lastIndex] ?? 0)
    : layout.totalHeight;
  const bottomSpacer = shouldRecycle
    ? Math.max(0, layout.totalHeight - bottomOffset)
    : 0;

  return (
    <div className="relative touch-pan-y">
      <div
        ref={containerRef}
        role="list"
        aria-label={ariaLabel}
        className={paddingClassName}
      >
        {indicesToRender.map((idx, pos) => {
          const item = items[idx];
          const key = getItemKey(item, idx);
          const prevIdx = pos > 0 ? indicesToRender[pos - 1] : -1;
          const prevBottom =
            prevIdx >= 0
              ? (layout.offsets[prevIdx] ?? 0) + (layout.sizes[prevIdx] ?? 0) + gap
              : 0;
          const spacerBefore = shouldRecycle
            ? Math.max(0, (layout.offsets[idx] ?? 0) - prevBottom)
            : 0;

          return (
            <React.Fragment key={key}>
              {spacerBefore > 0 && (
                <div style={{ height: spacerBefore }} aria-hidden="true" />
              )}
              <div
                role="listitem"
                style={{ marginBottom: idx < items.length - 1 ? gap : 0 }}
              >
                <MeasuredSlot itemKey={key} onMeasure={handleMeasure}>
                  {renderItem(item, idx)}
                </MeasuredSlot>
              </div>
            </React.Fragment>
          );
        })}

        {bottomSpacer > 0 && (
          <div style={{ height: bottomSpacer }} aria-hidden="true" />
        )}
      </div>

      {/* Subtle scroll-to-top button when scrolled far down a long list */}
      {showScrollTop && (
        <button
          type="button"
          onClick={() => scrollToListTop('smooth')}
          aria-label="Kembali ke atas daftar"
          className="fixed bottom-5 right-5 z-20 inline-flex h-11 w-11 items-center justify-center rounded-full border border-slate-300 dark:border-slate-700 bg-white/95 dark:bg-[#162030]/95 text-slate-700 dark:text-slate-200 shadow-lg backdrop-blur-sm hover:bg-slate-100 dark:hover:bg-[#1E2B3E] transition-transform active:scale-95 cursor-pointer"
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export const RecyclerView = React.forwardRef(RecyclerViewInner) as <T>(
  props: RecyclerViewProps<T> & { ref?: React.ForwardedRef<RecyclerViewHandle> }
) => React.ReactElement;
