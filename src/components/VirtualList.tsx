import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type UIEvent,
} from 'react';

interface VirtualListProps<T> {
  items: T[];
  rowHeight: number | ((item: T, index: number) => number);
  renderRow: (item: T, index: number) => ReactNode;
  getKey?: (item: T, index: number) => string | number;
  overscanPx?: number;
  className?: string;
  ariaLabel?: string;
  /** Index of an item to keep in view (for keyboard navigation). */
  scrollToIndex?: number;
}

function findStart(offsets: number[], value: number): number {
  let low = 0;
  let high = offsets.length - 2;
  let result = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (offsets[mid] <= value) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return result;
}

/**
 * A small, dependency-free windowing list. It works with fixed or per-row
 * heights and only mounts the rows near the visible viewport.
 */
export function VirtualList<T>({
  items,
  rowHeight,
  renderRow,
  getKey,
  overscanPx = 420,
  className = '',
  ariaLabel,
  scrollToIndex,
}: VirtualListProps<T>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(640);

  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const measure = () => setViewportHeight(element.clientHeight || 640);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const { offsets, heights, totalHeight } = useMemo(() => {
    const nextHeights =
      typeof rowHeight === 'number'
        ? items.map(() => rowHeight)
        : items.map((item, index) => rowHeight(item, index));
    const nextOffsets = new Array<number>(items.length + 1);
    nextOffsets[0] = 0;
    for (let i = 0; i < items.length; i += 1) {
      nextOffsets[i + 1] = nextOffsets[i] + nextHeights[i];
    }
    return { offsets: nextOffsets, heights: nextHeights, totalHeight: nextOffsets[items.length] };
  }, [items, rowHeight]);

  // Only scroll when the target index changes. A parent re-render must not pull
  // the list back to the active row after the user has scrolled away.
  const lastScrolledIndex = useRef<number | null>(null);
  useEffect(() => {
    if (scrollToIndex === undefined || scrollToIndex < 0 || scrollToIndex >= items.length) return;
    if (lastScrolledIndex.current === scrollToIndex) return;
    const element = scrollRef.current;
    if (!element) return;
    lastScrolledIndex.current = scrollToIndex;
    const top = offsets[scrollToIndex];
    const bottom = top + heights[scrollToIndex];
    let next = element.scrollTop;
    if (top < next) next = top;
    else if (bottom > next + viewportHeight) next = bottom - viewportHeight;
    else return;
    next = Math.max(0, next);
    element.scrollTop = next;
    setScrollTop(next);
  }, [scrollToIndex, offsets, heights, viewportHeight, items.length]);

  const start = Math.max(0, findStart(offsets, scrollTop) - 2);
  const endLimit = scrollTop + viewportHeight + overscanPx;
  let end = start;
  while (end < items.length && offsets[end] < endLimit) end += 1;
  end = Math.min(items.length, end);

  const visible: ReactNode[] = [];
  for (let index = start; index < end; index += 1) {
    visible.push(
      <div
        key={getKey ? getKey(items[index], index) : index}
        className="virtual-row"
        style={{ top: offsets[index], height: heights[index] }}
        role="listitem"
      >
        {renderRow(items[index], index)}
      </div>,
    );
  }

  const handleScroll = (event: UIEvent<HTMLDivElement>) => {
    setScrollTop(event.currentTarget.scrollTop);
  };

  return (
    <div
      ref={scrollRef}
      className={`virtual-list ${className}`}
      onScroll={handleScroll}
      role="list"
      aria-label={ariaLabel}
      tabIndex={-1}
    >
      <div className="virtual-inner" style={{ height: totalHeight }}>
        {visible}
      </div>
    </div>
  );
}
