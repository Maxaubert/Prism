// Does this push ship a release? The pure half of tools/release-needed.mjs.

/**
 * `answer` is what `gh release view v<version> --json isDraft,assets` gave.
 * True: the version is not out, so build and publish it. False: it is out,
 * whole. Anything else throws, so a broken release or an unreachable GitHub
 * never reads as "nothing to do".
 */
export function releaseNeeded(version, answer) {
  if (answer.code !== 0) {
    if (/release not found/i.test(answer.stderr)) return true
    throw new Error(`Could not read release v${version}: ${answer.stderr.trim() || `gh exit ${answer.code}`}`)
  }
  const release = JSON.parse(answer.stdout)
  if (release.isDraft) return true
  const exe = `Prism-Setup-x64-${version}.exe`
  const there = new Set(release.assets.map((a) => a.name))
  const missing = [exe, `${exe}.sig`].filter((name) => !there.has(name))
  if (missing.length) throw new Error(`Release v${version} is published without ${missing.join(' and ')}`)
  return false
}
