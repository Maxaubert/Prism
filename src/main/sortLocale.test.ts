import { describe, expect, it, vi } from 'vitest'
import { pageSortLocale } from './sortLocale'

describe('the locale a page is told to sort in', () => {
  it.each([
    // The page has its own language: nothing changes, whatever the region.
    ['nb', 'nb-NO', ['nb'], ''],
    ['nb', 'en-GB', ['nb'], ''],
    ['en-US', 'nb-NO', ['en-US', 'nb'], ''],
    ['en-US', 'en-GB', ['nb'], ''],
    ['en-US', 'en-US', ['en-US'], ''],
    // It fell back to English for want of a pack.
    ['en-US', 'sv-SE', ['sv'], 'sv-SE'],
    ['en-US', 'da-DK', ['da-DK', 'en-US'], 'da-DK'],
    ['en-US', 'de-AT', ['de-DE'], 'de-AT'],
    // An English Windows with another country's formats was always in English.
    ['en-US', 'sv-SE', ['en-US', 'sv-SE'], ''],
    ['en-US', 'fi-FI', ['en-GB'], ''],
    ['en-US', 'sv-SE', [], ''],
    ['en-US', '', [], '']
  ])('app %s, formats %s, languages %j: "%s"', (app, region, languages, told) => {
    expect(pageSortLocale(app, region, () => languages)).toBe(told)
  })

  it('does not ask Windows for the list when the page has its language', () => {
    const languages = vi.fn(() => ['nb'])
    pageSortLocale('nb', 'sv-SE', languages)
    pageSortLocale('en-US', 'nb-NO', languages)
    expect(languages).not.toHaveBeenCalled()
  })
})
