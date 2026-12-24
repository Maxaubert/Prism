import { describe, expect, it } from 'vitest'
import { ScrollPlaces, listKey } from './scrollPlaces'

describe('where a phone list was scrolled to (audit #41)', () => {
  it('puts a list back where it was left, and a new one at the top', () => {
    const s = new ScrollPlaces()
    s.leave(listKey('C:\\films', ''), 1200)
    expect(s.back(listKey('C:\\films', ''))).toBe(1200)
    expect(s.back(listKey('c:\\Films\\', ''))).toBe(1200)
    expect(s.back(listKey('C:\\films\\sub', ''))).toBe(0)
    s.forget(listKey('C:\\films', ''))
    expect(s.back(listKey('C:\\films', ''))).toBe(0)
  })
  it('keeps a search apart from the folder it was made in', () => {
    const s = new ScrollPlaces()
    s.leave(listKey('C:\\films', ''), 1200)
    s.leave(listKey('C:\\films', 'dune'), 300)
    expect(s.back(listKey('C:\\films', ''))).toBe(1200)
    expect(s.back(listKey('C:\\films', 'dune'))).toBe(300)
    expect(s.back(listKey('C:\\films', 'dun'))).toBe(0)
  })
})
