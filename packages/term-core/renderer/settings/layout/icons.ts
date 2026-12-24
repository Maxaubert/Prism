/**
 * THE SETTINGS ICONS, by name (2026-10-05, the grouped cards redesign). One
 * set for both apps, so a row's tile is the same picture in each: every one a
 * 24 unit stroke path drawn at 16px with a 1.7 stroke, the rail's at 17px.
 * Drawn for the approved mockup; a list entry names its icon here and a unit
 * test holds every name a list uses to this record.
 */
export const SETTING_ICONS = {
  // Pages.
  appearance: 'M12 3a9 9 0 1 0 0 18 3 3 0 0 0 0-6 3 3 0 0 1 0-6h3a6 6 0 0 0-3-6ZM7.5 10.5h.01M10 7h.01M14 7h.01',
  about: 'M12 8h.01M11 12h1v4h1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z',
  // Rows.
  brush: 'M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4',
  viewer: 'M4 5h16v14H4zM8 15l3-3 2 2 3-3 2 2',
  accent: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  font: 'M4 19l5.5-14h1L16 19M6.3 14h7.4M17 19v-6a2.5 2.5 0 0 1 4 0v6',
  size: 'M3 8V6h10v2M8 6v12M6 18h4M14 13v-1h7v1M17.5 12v6M16 18h3',
  titlebar: 'M4 5h16v14H4zM4 9h16',
  tabs: 'M3 10h18v9H3zM4 10V7h6v3M12 10V7h7v3',
  // The tabs down the side (#162): a window with its left column of rows.
  sidebar: 'M4 5h16v14H4zM9.5 5v14M6 9h1.5M6 12h1.5M6 15h1.5',
  edges: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  newtab: 'M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5zM12 10v6M9 13h6',
  menu: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
  glass: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18M12 7.5h6.5M12 12h9M12 16.5h6.5',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  version: 'M20 12l-8 8-9-9V3h8zM7.5 7.5h.01',
  // Diagnostics (#140): the page, the log, its folder, the mark.
  diagnostics: 'M4 5h16v14H4zM6.5 12h3l1.5-3 2 6 1.5-3h3',
  log: 'M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7',
  folder: 'M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z',
  flag: 'M5 21V4M5 4h12l-2.5 4.5L17 13H5',
  // Marks inside a row.
  warn: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  x: 'M6 6l12 12M18 6L6 18'
} as const

export type SettingIconName = keyof typeof SETTING_ICONS

/** Whether a name is in the set: lists name their icons as plain strings. */
export function isSettingIcon(name: string): name is SettingIconName {
  return Object.prototype.hasOwnProperty.call(SETTING_ICONS, name)
}
