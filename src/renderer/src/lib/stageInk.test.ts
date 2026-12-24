import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { stageInk } from './stageInk'

describe('the ink of an error on the viewer ground', () => {
  it("is the theme's in a window, and light on the black of full screen", () => {
    expect(stageInk(false)).toBe('text-[var(--p-text-soft)]')
    expect(stageInk(true)).toBe('text-[#c9ccd6]')
  })

  // A fixed light grey was 1.4:1 on the light themes, an empty pane to the eye.
  it.each(['pdf/PdfView.tsx', 'ImageView.tsx', 'AudioView.tsx'])('%s asks for it', (file) => {
    const src = readFileSync(new URL(`../components/${file}`, import.meta.url), 'utf8')
    expect(src).toContain('stageInk(fullscreen)')
    expect(src).not.toContain('text-[#c9ccd6]')
  })
})
