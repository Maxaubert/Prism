import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

// One Escape closes one thing. The dropdown and the page both listen on the
// window, so the page yields by looking.
it('Escape with a dropdown open is the dropdown\'s, before Find and the page', () => {
  const src = readFileSync(join(__dirname, 'Settings.tsx'), 'utf8')
  const yields = src.indexOf('[data-settings-page] [aria-haspopup="listbox"][aria-expanded="true"]')
  expect(yields).toBeGreaterThan(0)
  expect(yields).toBeLessThan(src.indexOf('[data-settings-find][data-owns-escape]'))
  // What it looks for is what the core's Select draws.
  const fields = readFileSync(join(__dirname, '../../../../../packages/term-core/renderer/settings/fields.tsx'), 'utf8')
  expect(fields).toMatch(/aria-haspopup="listbox"\s+aria-expanded=\{open\}/)
})
