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
  maxHeightClassName?: string;
  paddingClassName?: string;
  /** Keep specific item keys mounted even if outside viewport (e.g. active jump target) */
  pinnedKeys?: string[];
  /** Number of items above which DOM recycling/windowing activates */
  recycleThreshold?: number;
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

function RecyclerViewInner<T>(
  {
    items,
    getItemKey,
    renderItem,
    estimatedItemHeight = 112,
    gap = 12,
    overscan = 4,
    maxHeightClassName = 'max-h-[70vh]',
    paddingClassName = 'p-3 sm:p-4',
    pinnedKeys = [],
    recycleThreshold = 12,
    emptyState = null,
    ariaLabel = 'Daftar gulir',
  }: RecyclerViewProps<T>,
  ref: React.ForwardedRef<RecyclerViewHandle>
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const heightsRef = useRef<Map<string, number>>(new Map());
  const [measureVersion, setMeasureVersion] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(560);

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

  // Track viewport height dynamically
  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const updateViewport = () => {
      if (node.clientHeight > 0) {
        setViewportHeight(node.clientHeight);
      }
    };
    updateViewport();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateViewport);
    observer.observe(node);
    return () => observer.disconnect();
  }, [items.length]);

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

  const shouldRecycle = items.length > recycleThreshold;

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
      if (offsets[mid] + sizes[mid] >= scrollTop) {
        startIdx = mid;
        high = mid - 1;
      } else {
        low = mid + 1;
      }
    }

    const viewportBottom = scrollTop + viewportHeight;
    let endIdx = startIdx;
    while (endIdx < items.length - 1 && offsets[endIdx] <= viewportBottom) {
      endIdx += 1;
    }

    return {
      start: Math.max(0, startIdx - overscan),
      end: Math.min(items.length - 1, endIdx + overscan),
    };
  }, [shouldRecycle, items.length, layout, scrollTop, viewportHeight, overscan]);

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

  useImperativeHandle(
    ref,
    () => ({
      scrollToIndex: (index: number, behavior: ScrollBehavior = 'smooth') => {
        const node = containerRef.current;
        if (!node || index < 0 || index >= items.length) return;
        const top = layout.offsets[index] ?? 0;
        node.scrollTo({
          top: Math.max(0, top - 12),
          behavior,
        });
      },
      scrollToTop: (behavior: ScrollBehavior = 'smooth') => {
        containerRef.current?.scrollTo({ top: 0, behavior });
      },
    }),
    [items.length, layout.offsets]
  );

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    setScrollTop(e.currentTarget.scrollTop);
  }, []);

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

  const showScrollTop = scrollTop > 280;

  return (
    <div className="relative">
      <div
        ref={containerRef}
        role="list"
        aria-label={ariaLabel}
        onScroll={handleScroll}
        className={`overflow-y-auto overscroll-contain scroll-smooth ${maxHeightClassName} ${paddingClassName}`}
        style={{ WebkitOverflowScrolling: 'touch' }}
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

      {/* Subtle scroll-to-top affordance for long lists */}
      {showScrollTop && (
        <button
          type="button"
          onClick={() =>
            containerRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
          }
          aria-label="Kembali ke atas daftar"
          className="absolute bottom-3 right-4 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-slate-300 dark:border-slate-700 bg-white/95 dark:bg-[#162030]/95 text-slate-700 dark:text-slate-200 shadow-md backdrop-blur-sm hover:bg-slate-100 dark:hover:bg-[#1E2B3E] transition-transform active:scale-95 cursor-pointer"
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
