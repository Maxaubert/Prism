import { describe, expect, it } from 'vitest'
import { pageSortLocale } from './sortLocale'

describe('the locale a page is told to sort in', () => {
  it.each([
    // The page has its own language: nothing changes, whatever the region.
    ['nb', 'nb-NO', ''],
    ['nb', 'en-GB', ''],
    ['en-US', 'nb-NO', ''],
    ['en-US', 'en-GB', ''],
    ['en-US', 'en-US', ''],
    // It fell back to English for want of a pack.
    ['en-US', 'sv-SE', 'sv-SE'],
    ['en-US', 'da-DK', 'da-DK'],
    ['en-US', '', '']
  ])('app %s, Windows %s: "%s"', (app, system, told) => {
    expect(pageSortLocale(app, system)).toBe(told)
  })
})
