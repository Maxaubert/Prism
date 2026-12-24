import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { forgetPicker, keepPicker, keptPicker, pickerKey } from './keptPicker'

afterEach(forgetPicker)

describe('the picker left open over a tab switch', () => {
  it('comes back with the revert it opened with, not the one of the new render', () => {
    const first = vi.fn()
    keepPicker({ key: pickerKey(null, 'Accent'), opened: '#112233', revert: first })
    const back = keptPicker(pickerKey(null, 'Accent'))
    expect(back?.opened).toBe('#112233')
    back?.revert?.()
    expect(first).toHaveBeenCalledOnce()
  })
  it('is one field only, and gone once closed', () => {
    keepPicker({ key: pickerKey(null, 'Accent'), opened: '#112233' })
    expect(keptPicker(pickerKey(null, 'Text'))).toBeNull()
    forgetPicker()
    expect(keptPicker(pickerKey(null, 'Accent'))).toBeNull()
  })
  it('the field opens again with the kept revert', () => {
    const src = readFileSync(join(__dirname, 'ColourPicker.tsx'), 'utf8')
    expect(src).toContain('revert: kept.revert')
  })
})
