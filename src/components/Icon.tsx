import type { CSSProperties, ReactNode } from 'react';

export type IconName =
  | 'bookmark'
  | 'upload'
  | 'search'
  | 'undo'
  | 'redo'
  | 'download'
  | 'chevronRight'
  | 'chevronDown'
  | 'folder'
  | 'folderOpen'
  | 'layers'
  | 'duplicate'
  | 'edit'
  | 'trash'
  | 'plus'
  | 'sort'
  | 'move'
  | 'more'
  | 'close'
  | 'check'
  | 'menu'
  | 'lock'
  | 'sparkle'
  | 'external'
  | 'alert'
  | 'folderPlus'
  | 'settings'
  | 'tag'
  | 'fileText'
  | 'clock'
  | 'calendar'
  | 'help'
  | 'pulse'
  | 'wand'
  | 'keyboard';

const PATHS: Record<IconName, ReactNode> = {
  bookmark: <path d="M6.5 4.5h11a1 1 0 0 1 1 1v14l-6.5-4-6.5 4v-14a1 1 0 0 1 1-1Z" />,
  upload: (
    <>
      <path d="M12 15V4" />
      <path d="m7.5 8.5 4.5-4.5 4.5 4.5" />
      <path d="M5 15v3a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 18v-3" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  undo: (
    <>
      <path d="M8.5 5 4 9.5 8.5 14" />
      <path d="M4.5 9.5h9.25a5.75 5.75 0 0 1 0 11.5H10" />
    </>
  ),
  redo: (
    <>
      <path d="M15.5 5 20 9.5 15.5 14" />
      <path d="M19.5 9.5h-9.25a5.75 5.75 0 0 0 0 11.5H14" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v11" />
      <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
      <path d="M5 15v3a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 18v-3" />
    </>
  ),
  chevronRight: <path d="m9 5 7 7-7 7" />,
  chevronDown: <path d="m5 9 7 7 7-7" />,
  folder: (
    <path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2.25h8A1.5 1.5 0 0 1 20.5 9.75v8.25A1.5 1.5 0 0 1 19 19.5H5A1.5 1.5 0 0 1 3.5 18V7.5Z" />
  ),
  folderOpen: (
    <>
      <path d="M3.5 8V6.75A1.25 1.25 0 0 1 4.75 5.5H9l2 2.25h7.75A1.25 1.25 0 0 1 20 9v1.2" />
      <path d="M3.5 9.5h17.1a1 1 0 0 1 .98 1.2l-1.5 7.5a1.5 1.5 0 0 1-1.47 1.2H4.75a1.25 1.25 0 0 1-1.25-1.25V9.5Z" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3.5 8.5 4.5L12 12.5 3.5 8 12 3.5Z" />
      <path d="m4.5 12 7.5 4 7.5-4" />
      <path d="m4.5 16 7.5 4 7.5-4" />
    </>
  ),
  duplicate: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
    </>
  ),
  edit: (
    <>
      <path d="M4.5 19.5h4l10-10a2.12 2.12 0 0 0-3-3l-10 10v3Z" />
      <path d="m13.5 8.5 3 3" />
    </>
  ),
  trash: (
    <>
      <path d="M4.5 7h15" />
      <path d="M9.5 7V4.75h5V7" />
      <path d="m6.5 7 .8 11.25A1.5 1.5 0 0 0 8.8 19.5h6.4a1.5 1.5 0 0 0 1.5-1.25L17.5 7" />
      <path d="M10 11v4.5M14 11v4.5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  sort: (
    <>
      <path d="M7 5v14M4 8.5 7 5.5l3 3" />
      <path d="M13 7h7M13 12h5M13 17h3" />
    </>
  ),
  move: (
    <>
      <path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2.25h8A1.5 1.5 0 0 1 20.5 9.75v8.25A1.5 1.5 0 0 1 19 19.5H5A1.5 1.5 0 0 1 3.5 18V7.5Z" />
      <path d="M12 11v5.5M9.5 14l2.5 2.5 2.5-2.5" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.1" fill="currentColor" stroke="none" />
    </>
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </>
  ),
  sparkle: (
    <>
      <path d="m12 3.5 1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2L5 10.5l5.2-1.8L12 3.5Z" />
      <path d="m18.5 16 .7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2Z" />
    </>
  ),
  external: (
    <>
      <path d="M13.5 5H19v5.5" />
      <path d="m19 5-8 8" />
      <path d="M10 6.5H6.5a1.5 1.5 0 0 0-1.5 1.5v9.5A1.5 1.5 0 0 0 6.5 19H16a1.5 1.5 0 0 0 1.5-1.5V14" />
    </>
  ),
  alert: (
    <>
      <path d="M12 4.5 21 19.5H3L12 4.5Z" />
      <path d="M12 10v4.5M12 17.2v.1" />
    </>
  ),
  folderPlus: (
    <>
      <path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2.25h8A1.5 1.5 0 0 1 20.5 9.75v8.25A1.5 1.5 0 0 1 19 19.5H5A1.5 1.5 0 0 1 3.5 18V7.5Z" />
      <path d="M12 11v5M9.5 13.5h5" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </>
  ),
  tag: (
    <>
      <path d="M20 12 12.5 19.5a1.5 1.5 0 0 1-2.12 0L3.5 12.62a1.5 1.5 0 0 1 0-2.12L11 3h6a3 3 0 0 1 3 3v6Z" />
      <circle cx="15.5" cy="8.5" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  fileText: (
    <>
      <path d="M6 3.5h8l4 4v13H6V3.5Z" />
      <path d="M14 3.5v4h4" />
      <path d="M9 11h6M9 14.5h6M9 18h4" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5.5" width="17" height="14" rx="2" />
      <path d="M3.5 10h17M8 3.5v4M16 3.5v4" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.6 9.5a2.5 2.5 0 1 1 3.9 2c-.9.6-1.5 1.1-1.5 2.1" />
      <path d="M12 17v.1" />
    </>
  ),
  pulse: <path d="M3 12h4l2-5.5 4 11 2.2-5.5H21" />,
  wand: (
    <>
      <path d="m4.5 19.5 9.5-9.5" />
      <path d="m13 6.5 4.5 4.5" />
      <path d="M18.5 3.5v3M17 5h3M6 3.5v2M5 4.5h2" />
    </>
  ),
  keyboard: (
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <path d="M6 9.5h.1M9.5 9.5h.1M13 9.5h.1M16.5 9.5h.1M7.5 14h9" />
    </>
  ),
};

export function Icon({
  name,
  size = 18,
  className,
  style,
}: {
  name: IconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
