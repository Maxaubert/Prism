import { homedir } from 'os'
import { execFile } from './spawnWorker'
import { powershellExe, systemExe } from './systemBin'

/**
 * WHAT reg.exe SAYS, LETTERS INTACT (2026-12-24). Piped, reg.exe writes in the
 * console's OEM code page (MEASURED on 850: "\u00e9" came back as byte 0x82), so
 * a path with a letter outside ASCII was read as another path: the context
 * menu entry looked gone, and apps in such a folder were not offered. Node
 * has no decoder for those pages, and a letter the page lacks is already lost
 * (a "?", or the nearest plain letter), so such an answer is asked for again
 * from a PowerShell whose console is set to UTF-8 first: the same reg.exe, the
 * same lines. An all-ASCII answer, nearly every one, never pays for that.
 */

const beyondAscii = (s: string): boolean => /[^\x00-\x7f]/.test(s) // eslint-disable-line no-control-regex

/** Could this answer have lost letters? A "?" is what a missing letter turns
 *  into; the nearest plain letter leaves no trace, so where the user's own
 *  folder or Prism's holds such letters, any answer with a path is asked again. */
export function mayBeLossy(out: Buffer, own: readonly string[] = [homedir(), process.execPath]): boolean {
  if (out.some((b) => b > 0x7f || b === 0x3f)) return true
  return own.some(beyondAscii) && out.includes(':\\')
}

/** The PowerShell command that runs `reg.exe args` with UTF-8 output. The
 *  arguments travel as base64 JSON: key names come out of the registry. */
export function utf8RegCommand(args: readonly string[]): string {
  const packed = Buffer.from(JSON.stringify(args), 'utf8').toString('base64')
  return (
    '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); ' +
    `$a = ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${packed}'))); ` +
    '& "$env:SystemRoot\\System32\\reg.exe" @a; exit $LASTEXITCODE'
  )
}

/** `reg.exe` with these arguments: did it work, and what it printed. */
export function runReg(args: readonly string[], timeout: number): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile(systemExe('reg.exe'), args, { windowsHide: true, timeout, encoding: 'buffer' }, (err, raw) => {
      const first = { ok: !err, out: raw.toString('utf8') }
      // Only a read is asked twice: an add or a delete prints no value.
      if (err || args[0] !== 'query' || !mayBeLossy(raw)) return resolve(first)
      execFile(
        powershellExe(),
        ['-NoProfile', '-NonInteractive', '-Command', utf8RegCommand(args)],
        { windowsHide: true, timeout: 10000 },
        (again, out) => resolve(again ? first : { ok: true, out })
      )
    })
  })
}
