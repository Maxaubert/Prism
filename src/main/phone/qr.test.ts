import { describe, expect, it } from 'vitest'
import { qrSvg } from './qr'

/** The drawing read back as rows of dark (#) and light (.) squares. */
function squares(svg: string): string[] {
  const size = Number(/viewBox="0 0 (\d+) \1"/.exec(svg)?.[1])
  const rows = Array.from({ length: size }, () => Array<string>(size).fill('.'))
  const dark = /fill="#000" d="([^"]*)"/.exec(svg)?.[1] ?? ''
  for (const [, x, y, w] of dark.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g))
    rows[Number(y)].fill('#', Number(x), Number(x) + Number(w))
  return rows.map((r) => r.join(''))
}

describe('the pairing QR code', () => {
  // This drawing was read back by a QR decoder (jsQR) as exactly the link when
  // it was pinned, so a change here must be scanned again.
  it('draws the link as squares a phone can read', () => {
    expect(squares(qrSvg('http://192.168.1.20:47320/?code=ABCDEF'))).toMatchInlineSnapshot(`
      [
        "...............................",
        ".#######.#..##..##..#..#######.",
        ".#.....#.#..#..........#.....#.",
        ".#.###.#...#..##...#.#.#.###.#.",
        ".#.###.#.####..##.##.#.#.###.#.",
        ".#.###.#..#....#.#####.#.###.#.",
        ".#.....#...##..#..#.#..#.....#.",
        ".#######.#.#.#.#.#.#.#.#######.",
        ".........#.###.##.#............",
        ".#.##.###.#.#.#..##.##.#..#.##.",
        "..#####....##.#.##..#..#.#...#.",
        "..#..#.##.###.#...#..##....##..",
        ".#.####.###.#...##........#..#.",
        ".#.#...#..#.##.##.#####.#.##...",
        ".#...##..##.##.#.#..#####...##.",
        "..#..###..#.###...###....#####.",
        ".#.##...###....##.....#.#...#..",
        "..#.#.##.......#........##..#..",
        "..#..##.#...##.#..##.......##..",
        ".#...###.#.##.#####....#..##...",
        "...#.#...#.#####.#####.##..#...",
        "..#.#.##...#..###.##########...",
        ".........####......###...#####.",
        ".#######.#.#...#.#..##.#.##.#..",
        ".#.....#.#...###...###...##....",
        ".#.###.#..#.#...#.#..#######...",
        ".#.###.#.#...#..##.......#.#.#.",
        ".#.###.#.#####.#.###.##......#.",
        ".#.....#..##..####...##.##..#..",
        ".#######.#####.#...#.##.###.#..",
        "...............................",
      ]
    `)
  })

  it('is one picture with a light border all round and no size of its own', () => {
    const svg = qrSvg('http://10.0.0.2:47320/?code=ZZZZZZ')
    expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 \d+ \d+"[^>]*>.*<\/svg>$/)
    expect(svg).not.toMatch(/<svg[^>]* width=/)
    const rows = squares(svg)
    const edge = [rows[0], rows.at(-1), rows.map((r) => r[0]).join(''), rows.map((r) => r.at(-1)).join('')]
    for (const e of edge) expect(e).toBe('.'.repeat(rows.length))
  })
})
