/** Small keyboard helpers shared by dialogs and menus. */

/**
 * The next focus index when Tab or Shift+Tab is pressed inside a group of
 * `count` focusable items. A negative active index means focus is outside the
 * group, so it moves to the first item (or the last one for Shift+Tab).
 */
export function trapTabIndex(activeIndex: number, count: number, shiftKey: boolean): number {
  if (count <= 0) return -1;
  if (activeIndex < 0 || activeIndex >= count) return shiftKey ? count - 1 : 0;
  return shiftKey ? (activeIndex - 1 + count) % count : (activeIndex + 1) % count;
}

/** The next item index in a menu after an arrow, Home or End key. */
export function menuIndexAfterKey(currentIndex: number, count: number, key: string): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowDown':
      return currentIndex < 0 ? 0 : (currentIndex + 1) % count;
    case 'ArrowUp':
      return currentIndex <= 0 ? count - 1 : currentIndex - 1;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}
