import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'

// Setup's pictures (2026-12-24): a control that lights up is a tile of its own
// size, cut by make-over.cjs and put in place by PrismOverlay in video.nsh. Each
// works out the tile's corner by itself, so this holds the two together, and
// keeps whole-screen hover pictures (10 MB of them) from coming back.
const dir = join(__dirname, '../../build/installer')
const nsh = readFileSync(join(dir, 'over.nsh'), 'utf8')
const video = readFileSync(join(dir, 'video.nsh'), 'utf8')

const RECT: Record<string, string> = {
  next: 'NEXT', back: 'BACK', browse: 'BROWSE', read: 'READ', close: 'CAP_X', min: 'CAP_MIN'
}
const HOT: Record<string, string[]> = {
  welcome: ['next', 'close', 'min'],
  where: ['next', 'back', 'browse', 'close', 'min'],
  copy: [],
  done: ['next', 'close', 'min'],
  licence: ['back', 'read', 'close', 'min'],
  licenceok: ['next', 'back', 'read', 'close', 'min']
}
const WIDTHS = [1440, 960]

const unit = (screen: string, hot: string, side: 'X' | 'Y' | 'W' | 'H'): number =>
  Number(new RegExp(`!define O_${screen.toUpperCase()}_${RECT[hot]}_${side} (\\d+)`).exec(nsh)?.[1] ?? NaN)

/** A PNG's size, from its header. */
const sizeOf = (width: number, name: string): [number, number] => {
  const png = readFileSync(join(dir, 'media', String(width), 'o', name))
  return [png.readUInt32BE(16), png.readUInt32BE(20)]
}

describe.each(WIDTHS)('setup art at %i', (width) => {
  it('is one whole overlay a screen, a tile for each control that lights up, and the box', () => {
    const want = Object.entries(HOT).flatMap(([s, hot]) => [`${s}.png`, ...hot.map((h) => `${s}-hot-${h}.png`)])
    expect(readdirSync(join(dir, 'media', String(width), 'o')).sort()).toEqual([...want, 'box-on.png', 'box-off.png'].sort())
    for (const s of Object.keys(HOT)) expect(sizeOf(width, `${s}.png`)).toEqual([width, (width * 3) / 4])
  })

  it('cuts each tile where video.nsh puts it, whole pixels, round the whole control', () => {
    for (const [s, hot] of Object.entries(HOT))
      for (const h of hot) {
        const [w, hgt] = sizeOf(width, `${s}-hot-${h}.png`)
        for (const [at, long, px, end] of [
          [unit(s, h, 'X'), unit(s, h, 'W'), w, 640],
          [unit(s, h, 'Y'), unit(s, h, 'H'), hgt, 480]
        ]) {
          // NSIS divides towards zero, so a control at the edge starts at 0
          const corner = Math.max(0, Math.trunc((at - 2) / 4)) * 4
          expect((corner * width) / 640 % 1).toBe(0)
          expect(corner + (px * 640) / width).toBe(Math.min(end, Math.ceil((at + long + 2) / 4) * 4))
        }
      }
  })
})

it('PrismOverlay uses that corner, and replaces the pixels instead of blending', () => {
  const body = /Function PrismOverlay([\s\S]*?)FunctionEnd/.exec(video)?.[1] ?? ''
  for (const axis of ['X', 'Y'])
    expect(body).toMatch(new RegExp(`\\$Hot${axis} - 2\\s+IntOp (\\$\\d) \\1 / 4\\s+IntOp \\1 \\1 \\* 4\\s`))
  expect(body).toContain('GdipSetCompositingMode(p $3, i 1)')
})
