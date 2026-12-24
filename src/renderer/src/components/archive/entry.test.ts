import { describe, expect, it } from 'vitest'
import { countsUnder, type Entry } from './entry'

const e = (path: string, dir = false): Entry => ({ path, name: path.split('/').pop() ?? '', dir, size: 0 })

describe('countsUnder', () => {
  it('counts what each folder holds all the way down, folders included', () => {
    const list = [e('a', true), e('a/b', true), e('a/b/c.txt'), e('a/d.txt'), e('ab', true), e('ab/x.txt'), e('empty', true), e('top.txt')]
    const counts = countsUnder(list)
    for (const { path } of list)
      expect([path, counts.get(path) ?? 0]).toEqual([path, list.filter((x) => x.path.startsWith(path + '/')).length])
    expect(counts.get('a')).toBe(3)
  })

  it('is empty while there is no listing', () => {
    expect(countsUnder(null).size).toBe(0)
    expect(countsUnder('error').size).toBe(0)
  })
})
