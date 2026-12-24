import { describe, expect, it } from 'vitest'
import { turnRight, upright } from './imageTurn'

describe('the angle of a turned picture', () => {
  it('always goes on by 90, so the fourth press never spins back', () => {
    let deg = 0
    const seen = [1, 2, 3, 4, 5].map(() => (deg = turnRight(deg)))
    expect(seen).toEqual([90, 180, 270, 360, 450])
  })

  it('stands the next picture up by the shortest way', () => {
    expect([0, 90, 270, 360, 450, 720].map(upright)).toEqual([0, 0, 360, 360, 360, 720])
  })
})
