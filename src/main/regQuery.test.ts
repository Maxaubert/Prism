import { beforeEach, describe, expect, it, vi } from 'vitest'
import { execFile } from './spawnWorker'
import { mayBeLossy, runReg, utf8RegCommand } from './regQuery'

vi.mock('./spawnWorker', () => ({ execFile: vi.fn() }))

type Done = (err: Error | null, out: Buffer | string, stderr: string) => void
const answer = (out: Buffer | string, err: Error | null = null): void => {
  vi.mocked(execFile).mockImplementationOnce((...a: unknown[]) => {
    ;(a.at(-1) as Done)(err, out, '')
    return { kill: () => {} }
  })
}
const programs = (): string[] => vi.mocked(execFile).mock.calls.map((c) => c[0])

const line = (path: string): string => `\r\nHKEY_CURRENT_USER\\X\r\n    (Default)    REG_SZ    "${path}" "%1"\r\n\r\n`

describe('reading the registry with letters outside ASCII', () => {
  beforeEach(() => vi.mocked(execFile).mockReset())

  it('asks once when the answer is plain', async () => {
    answer(Buffer.from(line('C:\\Prism\\Prism.exe')))
    expect(await runReg(['query', 'HKCU\\X', '/ve'], 3000)).toEqual({ ok: true, out: line('C:\\Prism\\Prism.exe') })
    expect(programs()).toHaveLength(1)
  })

  it('asks again in UTF-8 when the code page may have changed a letter', async () => {
    // "J\u00e9r\u00f4me" as code page 850 writes it: 0x82 and 0x93, neither of them UTF-8.
    answer(Buffer.from(line('C:\\J\x82r\x93me\\Prism.exe'), 'latin1'))
    answer(line('C:\\J\u00e9r\u00f4me\\Prism.exe'))
    expect((await runReg(['query', 'HKCU\\X', '/ve'], 3000)).out).toContain('C:\\J\u00e9r\u00f4me\\Prism.exe')
    expect(programs()[1]).toMatch(/powershell\.exe$/i)
    // A letter the page does not have at all is a "?".
    answer(Buffer.from(line('C:\\????\\Prism.exe')))
    answer(line('C:\\\u0418\u0432\u0430\u043d\\Prism.exe'))
    expect((await runReg(['query', 'HKCU\\X', '/ve'], 3000)).out).toContain('\u0418\u0432\u0430\u043d')
  })

  it('knows a nearest-letter answer leaves no trace, where the own folder has such letters', () => {
    const out = Buffer.from(line('C:\\Users\\Lukasz\\app.exe'))
    expect(mayBeLossy(out, ['C:\\Users\\\u0141ukasz', 'C:\\Prism.exe'])).toBe(true)
    expect(mayBeLossy(out, ['C:\\Users\\user', 'C:\\Prism.exe'])).toBe(false)
    // A program outside that folder lost nothing of it: no second question.
    const elsewhere = Buffer.from(line('C:\\Program Files\\App\\app.exe'))
    expect(mayBeLossy(elsewhere, ['C:\\Users\\\u0141ukasz', 'C:\\Prism.exe'])).toBe(false)
  })

  it('keeps the first answer when the second fails, and never repeats a write', async () => {
    answer(Buffer.from([0x82]))
    answer('', new Error('no'))
    expect((await runReg(['query', 'HKCU\\X'], 3000)).ok).toBe(true)
    vi.mocked(execFile).mockClear()
    answer(Buffer.from([0x82]))
    await runReg(['add', 'HKCU\\X', '/f'], 3000)
    expect(programs()).toHaveLength(1)
  })

  it('never puts a key name into the command text', () => {
    const cmd = utf8RegCommand(['query', "HKCR\\it\u2019s 'x'; more"])
    expect(cmd).not.toContain('more')
  })
})
