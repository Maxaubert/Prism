import { describe, expect, it } from 'vitest'
import {
  countFiles,
  extractAllArgs,
  extractArgs,
  isSevenArchive,
  listArgs,
  parseListing,
  readFileName,
  readPercent,
  safeMemberPath,
  sevenFailReason,
  sevenMessage,
  sevenDirs
} from './sevenZip'

// Real `7z l -slt` output, kept verbatim: the parser's whole job is to survive
// what 7-Zip actually prints.
const REAL = `
7-Zip 25.00 (x64) : Copyright (c) 1999-2025 Igor Pavlov : 2025-07-05

Scanning the drive for archives:
1 file, 209 bytes (1 KiB)

Listing archive: test.7z

--
Path = test.7z
Type = 7z
Physical Size = 209

----------
Path = sub
Size = 0
Packed Size = 0
Modified = 2026-08-24 12:06:08
Attributes = D_ drwxr-xr-x
CRC =
Encrypted = -

Path = note.txt
Size = 25
Packed Size = 40
Modified = 2026-08-24 12:06:00
Attributes = A_ -rw-r--r--
CRC = 12345678
Encrypted = -

Path = sub\\deep.txt
Size = 7
Packed Size = 20
Attributes = A_
Encrypted = +
`

describe('reading a 7-Zip listing', () => {
  const entries = parseListing(REAL)

  it('finds every member and nothing from the header', () => {
    // "Path = test.7z" above the ---- line is the ARCHIVE, not a member.
    expect(entries.map((e) => e.name)).toEqual(['sub', 'note.txt', 'deep.txt'])
  })

  it('tells folders from files by their attributes', () => {
    expect(entries[0].dir).toBe(true)
    expect(entries[1].dir).toBe(false)
  })

  it('leaves NO trailing slash on a folder, the panel convention', () => {
    // With one on, parentOf('sub/') is 'sub', and the folder lands inside
    // itself: the row simply never appears.
    expect(entries[0].path).toBe('sub')
  })

  it('turns backslashes into the forward slashes the panel navigates by', () => {
    expect(entries[2].path).toBe('sub/deep.txt')
  })

  it('carries sizes and the encrypted flag', () => {
    expect(entries[1].size).toBe(25)
    expect(entries[1].encrypted).toBeUndefined()
    expect(entries[2].encrypted).toBe(true)
  })

  it('carries the packed size and the entry time, for the columns', () => {
    expect(entries[1].packed).toBe(40)
    // "2026-08-24 12:06:00", 7-Zip's own format, read as local time.
    expect(new Date(entries[1].mtime!).getHours()).toBe(12)
    expect(new Date(entries[1].mtime!).getDate()).toBe(24)
  })

  it('leaves them undefined when the listing has none, rather than guessing', () => {
    // deep.txt in the fixture has no Modified line at all.
    expect(entries[2].mtime).toBeUndefined()
    expect(entries[2].packed).toBe(20)
  })

  it('says nothing rather than inventing members', () => {
    expect(parseListing('')).toEqual([])
    expect(parseListing('7-Zip 25.00\nnothing here\n')).toEqual([])
  })
})

describe('which archives this module owns', () => {
  it('takes the read-only family', () => {
    for (const e of ['.7z', '.rar', '.tar', '.gz', '.tgz', '.bz2', '.xz', '.iso', '.cab']) {
      expect(isSevenArchive(e), e).toBe(true)
    }
  })

  it('never takes zip, which Prism writes itself', () => {
    expect(isSevenArchive('.zip')).toBe(false)
    expect(isSevenArchive('.ZIP')).toBe(false)
  })
})

describe('the 7-Zip command', () => {
  it('puts switches before the archive, and -- before any name', () => {
    // A member called "-something" inside a hostile archive must never be
    // read as a switch.
    const a = listArgs('C:\\a.rar', 'secret')
    expect(a.indexOf('--')).toBeGreaterThan(a.indexOf('-slt'))
    expect(a[a.indexOf('--') + 1]).toBe('C:\\a.rar')
    expect(a).toContain('-psecret')
  })

  it('extracts one named member into a given folder, keeping its path', () => {
    const a = extractArgs('C:\\a.7z', 'sub/deep.txt', 'C:\\tmp\\x', '')
    expect(a[0]).toBe('x') // not 'e': folders are preserved
    expect(a).toContain('-oC:\\tmp\\x')
    expect(a[a.length - 1]).toBe('sub/deep.txt')
    expect(a[a.length - 2]).toBe('C:\\a.7z')
  })

  it('asks for UTF-8 names, and the archive\'s download record on what comes out', () => {
    for (const a of [listArgs('a.7z', ''), extractAllArgs('a.7z', 'C:\\x', ''), extractArgs('a.7z', 'b', 'C:\\x', '')])
      expect(a.indexOf('-sccUTF-8')).toBeGreaterThan(0)
    expect(extractAllArgs('a.7z', 'C:\\x', '')).toContain('-snz')
    expect(extractArgs('a.7z', 'b', 'C:\\x', '')).toContain('-snz')
  })

  it('names only the wanted members after the archive, and no empty password', () => {
    const a = extractAllArgs('a.7z', 'C:\\x', '', ['sub', 'sub/*'])
    expect(a.slice(a.indexOf('--'))).toEqual(['--', 'a.7z', 'sub', 'sub/*'])
    expect(a.some((x) => x.startsWith('-p'))).toBe(false)
  })

  it('passes a password through even when empty, so it never prompts', () => {
    // 7-Zip stops for input on an encrypted archive without -p, and a stopped
    // child with nobody reading it hangs the call.
    expect(listArgs('a.7z', '')).toContain('-p')
  })
})

describe('where the binary is looked for', () => {
  it('prefers what the installer shipped', () => {
    expect(sevenDirs(true, 'C:\\app\\resources', 'C:\\app')[0]).toBe('C:\\app\\resources\\bin')
  })

  it('walks up to vendor when running from a build dir', () => {
    expect(sevenDirs(false, '', 'C:\\repo\\out\\main')).toContain('C:\\repo\\vendor\\7zip')
  })
})

describe('refusing a hostile member name', () => {
  const dir = String.raw`C:\tmp\prism-arc-1`

  it('accepts an ordinary member, folders and all', () => {
    expect(safeMemberPath('note.txt', dir)).toBe('note.txt')
    expect(safeMemberPath('sub/deep.txt', dir)).toBe('sub/deep.txt')
    expect(safeMemberPath(String.raw`sub\deep.txt`, dir)).toBe('sub/deep.txt')
  })

  it('refuses traversal, before anything is extracted', () => {
    // The check has to happen BEFORE 7-Zip runs: afterwards, a file that
    // escaped is already written wherever it went.
    expect(safeMemberPath('../evil.exe', dir)).toBeNull()
    expect(safeMemberPath(String.raw`..\..\Startup\evil.exe`, dir)).toBeNull()
    expect(safeMemberPath('sub/../../evil', dir)).toBeNull()
  })

  it('refuses absolute paths and drive letters', () => {
    expect(safeMemberPath('/etc/passwd', dir)).toBeNull()
    expect(safeMemberPath(String.raw`C:\Windows\System32\evil.dll`, dir)).toBeNull()
    expect(safeMemberPath(String.raw`\\server\share\evil`, dir)).toBeNull()
  })

  it('refuses nothing at all, and absurd lengths', () => {
    expect(safeMemberPath('', dir)).toBeNull()
    expect(safeMemberPath('a'.repeat(5000), dir)).toBeNull()
  })
})

describe('the progress percentage 7-Zip prints', () => {
  it('reads the number off a -bsp1 line', () => {
    expect(readPercent(' 42% 17 - Comics/issue 01.cbz')).toBe(42)
  })

  it('takes the LAST one in a chunk, since they arrive carriage-returned together', () => {
    expect(readPercent(' 11% 3 - a\r 12% 4 - b\r 13% 5 - c')).toBe(13)
  })

  it('reads 0 and 100', () => {
    expect(readPercent('  0% ')).toBe(0)
    expect(readPercent(' 100% 812')).toBe(100)
  })

  it('answers null when there is no percentage in it', () => {
    expect(readPercent('Everything is Ok')).toBeNull()
    expect(readPercent('')).toBeNull()
  })

  it('ignores a number that is not a percentage', () => {
    // A member whose NAME has a percent in it must not move the bar.
    expect(readPercent('Extracting  discount 200% off.jpg')).toBeNull()
  })
})

describe('a percentage is read at the start of a line only (#166)', () => {
  it('is not fooled by a member whose name holds one', () => {
    // MEASURED shape: the name arrives on a line of its own, after the
    // carriage return that wiped the indicator.
    expect(readPercent('\r- Sale/50% off.jpg\r\n')).toBeNull()
    expect(readPercent(' 27% 3\r       \r- Sale/50% off.jpg\r\n')).toBe(27)
  })
})

describe('the member 7-Zip is writing, out of its -bb1 log', () => {
  // Real stdout of 7-Zip 25.00 with `-bb1 -bsp1`, redirected, kept verbatim.
  const REAL_X =
    'Extracting archive: t.7z\r\n--\r\nPath = t.7z\r\nType = 7z\r\n\r\n' +
    '  0%\r    \r- in\\\r\n  0%\r    \r- in\\sub dir\\\r\n  0% 1\r      \r- in\\file 1.bin\r\n' +
    ' 27% 3\r       \r- in\\file 3.bin\r\n 54% 4\r       \r- in\\sub dir\\deep.bin\r\n' +
    ' 81% 5\r       \rEverything is Ok\r\n'

  it('names the LAST member in a chunk, with forward slashes', () => {
    expect(readFileName(REAL_X)).toBe('in/sub dir/deep.bin')
    expect(readPercent(REAL_X)).toBe(81)
  })

  it('reads the one-line form too', () => {
    expect(readFileName(' 42% 17 - Comics/issue 01.cbz')).toBe('Comics/issue 01.cbz')
    expect(readFileName('- plain.txt')).toBe('plain.txt')
  })

  it("does not mistake the header's bare -- for a member", () => {
    expect(readFileName('Extracting archive: t.7z\r\n--\r\nPath = t.7z\r\n')).toBeNull()
  })

  it('answers null when there is no name in it', () => {
    expect(readFileName('Everything is Ok\r\nSize: 12-34')).toBeNull()
    expect(readFileName(' 55% 12')).toBeNull()
  })
})

describe('counting files out of 7-Zip -bb1 output', () => {
  it('counts one per logged member', () => {
    expect(countFiles('  0%    - a/one.jpg\r\n  0%    - a/two.jpg\r\n')).toBe(2)
  })

  it('counts a line with no percentage on it', () => {
    expect(countFiles('- plain.txt')).toBe(1)
  })

  it('counts nothing in a line that merely contains a dash', () => {
    expect(countFiles('Everything is Ok\r\nSize: 12-34')).toBe(0)
  })
})

describe('the message worth showing a person', () => {
  it('prefers the ERROR line', () => {
    const raw = 'Scanning\r\nERROR: Data Error in encrypted file\r\nSub items Errors: 1'
    expect(sevenMessage(raw)).toBe('ERROR: Data Error in encrypted file')
  })

  it('falls back to a line that names a cause', () => {
    expect(sevenMessage('blah\r\nThere is not enough space on the disk\r\nblah2')).toContain(
      'space'
    )
  })

  it('falls back to the last line rather than nothing', () => {
    expect(sevenMessage('one\r\ntwo')).toBe('two')
  })

  it('answers empty for empty', () => {
    expect(sevenMessage('')).toBe('')
  })
})

describe('why a run failed', () => {
  // What 7-Zip 25.00 printed for a 7z with encrypted CONTENT and readable
  // names, extracted with no `-p` and its stdin closed (2026-09-20), verbatim:
  // stderr first, then the tail of stdout, which is how the runners join them.
  const PROMPTED = [
    '',
    'Break signaled',
    '',
    'Extracting archive: locked.7z',
    '--',
    'Path = locked.7z',
    'Type = 7z',
    'Method = LZMA2:12 7zAES',
    '',
    '  0%    - vault\\',
    '  0%    ',
    'Enter password (will not be echoed):'
  ].join('\r\n')

  it('reads the password prompt as a password being wanted', () => {
    expect(sevenFailReason(PROMPTED)).toBe('password')
  })

  it('reads a wrong password, and encrypted names, the same way', () => {
    expect(sevenFailReason('ERROR: Wrong password : secret.txt')).toBe('password')
    expect(sevenFailReason('ERROR: locked.7z\r\nCannot open encrypted archive. Wrong password?')).toBe(
      'password'
    )
  })

  it('is not fooled by a MEMBER called "enter password"', () => {
    const raw =
      '  4% 1 - docs\\enter password.txt\r\nERROR: CRC Failed : docs\\enter password.txt'
    expect(sevenFailReason(raw)).toBe('failed')
  })

  it('calls everything else a plain failure', () => {
    expect(sevenFailReason('ERROR: There is not enough space on the disk')).toBe('failed')
    expect(sevenFailReason('')).toBe('failed')
  })
})
