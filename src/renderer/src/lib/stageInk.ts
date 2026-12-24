/**
 * The ink of a line said straight on the viewer's ground: "this PDF is
 * password-protected", "this image can't be displayed".
 *
 * In a window the ground is the theme's, so the ink is too. Full screen is
 * black for every file and every theme, and needs the light one.
 */
export function stageInk(fullscreen: boolean): string {
  return fullscreen ? 'text-[#c9ccd6]' : 'text-[var(--p-text-soft)]'
}
