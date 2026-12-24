import { describe, expect, it } from 'vitest'
import { nextRow } from './menuLook'

/** Three rows in a window of their own, which is not this page's. */
function rows(focused: number | null): Element[] {
  const ownerDocument: { activeElement: unknown } = { activeElement: null }
  const list = [0, 1, 2].map((id) => ({ id: String(id), ownerDocument }) as unknown as Element)
  ownerDocument.activeElement = focused === null ? null : list[focused]
  return list
}
const at = (focused: number | null, key: 'ArrowDown' | 'ArrowUp'): string | undefined => nextRow(rows(focused), key)?.id

describe('the arrows in a menu drawn in another window', () => {
  it('walk from the row that has the focus there', () => {
    expect([at(0, 'ArrowDown'), at(1, 'ArrowDown'), at(2, 'ArrowDown')]).toEqual(['1', '2', '0'])
    expect([at(2, 'ArrowUp'), at(1, 'ArrowUp'), at(0, 'ArrowUp')]).toEqual(['1', '0', '2'])
  })
  it('start at an end when no row has it, and do nothing in an empty menu', () => {
    expect([at(null, 'ArrowDown'), at(null, 'ArrowUp')]).toEqual(['0', '2'])
    expect(nextRow([], 'ArrowDown')).toBeUndefined()
  })
})
