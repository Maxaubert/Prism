/** The colour picker left open when its field went off the page (a tab switch
 *  unmounts Settings): which field's, the colour it opened with, and the
 *  revert in force at that moment, so Escape after the return undoes the whole
 *  visit. One at a time, as only one picker is ever open. */
export interface KeptPicker {
  key: string
  opened: string
  revert?: () => void
}

let kept: KeptPicker | null = null

/** Keyed by the field's label and whether it is in the theme editor, the two
 *  places a label could repeat. */
export const pickerKey = (swatch: Pick<HTMLElement, 'closest'> | null, label: string): string =>
  `${swatch?.closest('[data-theme-editor]') ? 'editor' : 'page'}:${label}`

export const keepPicker = (p: KeptPicker): void => {
  kept = p
}
export const forgetPicker = (): void => {
  kept = null
}
export const keptPicker = (key: string): KeptPicker | null => (kept?.key === key ? kept : null)
