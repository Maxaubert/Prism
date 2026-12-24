import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { DeleteThemeDialog } from './DeleteThemeDialog'
import { labels, pick, specOf } from './testing'

describe('DeleteThemeDialog', () => {
  it('names the theme, and Cancel is the default', () => {
    const onCancel = vi.fn()
    const onDelete = vi.fn()
    const s = specOf(DeleteThemeDialog({ name: 'Custom theme 1', onCancel, onDelete }))
    expect(s.title).toBe('Delete Custom theme 1 permanently?')
    expect(s.text).toBe('')
    expect(labels(s)).toEqual(['Cancel', 'Delete permanently'])
    expect(pick(s, 'Cancel')).toMatchObject({ tone: 'plain', focus: true })
    expect(pick(s, 'Delete permanently').tone).toBe('danger')
    pick(s, 'Cancel').onPick()
    expect(onDelete).not.toHaveBeenCalled()
    pick(s, 'Delete permanently').onPick()
    expect(onDelete).toHaveBeenCalledOnce()
  })
  it('is the only way the wall deletes: the key and the X both ask', () => {
    const wall = readFileSync(join(__dirname, '../components/settings/ThemeWall.tsx'), 'utf8')
    expect(wall.match(/deletePreset\(/g)).toHaveLength(1)
    expect(wall).toMatch(/onDelete=\{st\.custom \? \(\) => ask\(st\) : undefined\}/)
    expect(wall).toMatch(/e\.key === 'Delete' && st\.custom\) \{\s+e\.preventDefault\(\)\s+ask\(st\)/)
  })
})
