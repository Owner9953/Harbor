import { useEffect, useRef, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { menuIndexAfterKey } from '../lib/a11y';
import { Icon, type IconName } from './Icon';

export interface ContextMenuItem {
  label: string;
  icon?: IconName;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

export function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  // Keep the latest close callback without re-running the setup below, so a
  // parent re-render never moves focus back to the first item.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const first = ref.current?.querySelector<HTMLButtonElement>('button:not([disabled])');
    first?.focus({ preventScroll: true });
    const handle = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key === 'Escape') {
        closeRef.current();
        return;
      }
      if (event instanceof MouseEvent) {
        if (ref.current && !ref.current.contains(event.target as Node)) closeRef.current();
      }
    };
    document.addEventListener('mousedown', handle);
    document.addEventListener('keydown', handle);
    return () => {
      document.removeEventListener('mousedown', handle);
      document.removeEventListener('keydown', handle);
    };
  }, []);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') {
      onClose();
      return;
    }
    const buttons = Array.from(
      ref.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [],
    );
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = menuIndexAfterKey(current, buttons.length, event.key);
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    buttons[next]?.focus();
  };

  // Keep inside viewport
  const estimatedHeight = items.length * 38 + 24;
  const style: CSSProperties = {
    position: 'fixed',
    top: Math.max(8, Math.min(y, window.innerHeight - estimatedHeight)),
    left: Math.max(8, Math.min(x, window.innerWidth - 240)),
    zIndex: 1000,
  };

  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      aria-label="Actions"
      style={style}
      onKeyDown={handleKeyDown}
    >
      {items.map((item, index) => (
        <button
          key={index}
          type="button"
          role="menuitem"
          tabIndex={-1}
          disabled={item.disabled}
          className={`context-menu-item${item.danger ? ' is-danger' : ''}`}
          onClick={() => {
            item.onClick();
            onClose();
          }}
        >
          {item.icon && <Icon name={item.icon} size={15} />}
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );
}
