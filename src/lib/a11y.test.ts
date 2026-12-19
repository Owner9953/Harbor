import { describe, expect, it } from 'vitest';
import { menuIndexAfterKey, trapTabIndex } from './a11y';

describe('trapTabIndex', () => {
  it('steps forward and wraps from the last item to the first', () => {
    expect(trapTabIndex(0, 3, false)).toBe(1);
    expect(trapTabIndex(1, 3, false)).toBe(2);
    expect(trapTabIndex(2, 3, false)).toBe(0);
    expect(trapTabIndex(0, 1, false)).toBe(0);
  });

  it('steps backward and wraps from the first item to the last', () => {
    expect(trapTabIndex(2, 3, true)).toBe(1);
    expect(trapTabIndex(0, 3, true)).toBe(2);
    expect(trapTabIndex(0, 1, true)).toBe(0);
  });

  it('starts at the first or last item when focus is outside the group', () => {
    expect(trapTabIndex(-1, 4, false)).toBe(0);
    expect(trapTabIndex(-1, 4, true)).toBe(3);
    expect(trapTabIndex(9, 4, false)).toBe(0);
    expect(trapTabIndex(9, 4, true)).toBe(3);
  });

  it('returns -1 for an empty group', () => {
    expect(trapTabIndex(0, 0, false)).toBe(-1);
    expect(trapTabIndex(-1, 0, true)).toBe(-1);
  });
});

describe('menuIndexAfterKey', () => {
  it('moves down and up with wrapping', () => {
    expect(menuIndexAfterKey(0, 3, 'ArrowDown')).toBe(1);
    expect(menuIndexAfterKey(2, 3, 'ArrowDown')).toBe(0);
    expect(menuIndexAfterKey(-1, 3, 'ArrowDown')).toBe(0);
    expect(menuIndexAfterKey(1, 3, 'ArrowUp')).toBe(0);
    expect(menuIndexAfterKey(0, 3, 'ArrowUp')).toBe(2);
    expect(menuIndexAfterKey(-1, 3, 'ArrowUp')).toBe(2);
  });

  it('jumps to the first or last item with Home and End', () => {
    expect(menuIndexAfterKey(1, 4, 'Home')).toBe(0);
    expect(menuIndexAfterKey(1, 4, 'End')).toBe(3);
  });

  it('ignores other keys and empty menus', () => {
    expect(menuIndexAfterKey(0, 3, 'Enter')).toBeNull();
    expect(menuIndexAfterKey(0, 3, 'a')).toBeNull();
    expect(menuIndexAfterKey(0, 0, 'ArrowDown')).toBeNull();
  });
});
