// The first job of release.yml: a version is released once and never replaced,
// so a push that keeps the version (a dependency merge) ends green with a
// notice and ships with the next bump.
import { spawnSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { releaseNeeded } from './lib/releaseNeeded.mjs'
import { ROOT } from './lib/repo.mjs'

const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const gh = spawnSync('gh', ['release', 'view', `v${version}`, '--json', 'isDraft,assets'], {
  cwd: ROOT,
  encoding: 'utf8',
  windowsHide: true
})
if (gh.error) throw gh.error
const needed = releaseNeeded(version, { code: gh.status, stdout: gh.stdout, stderr: gh.stderr })

const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env
if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `needed=${needed}\n`)
if (needed) {
  console.log(`v${version} is new: building and publishing it.`)
} else {
  const why = `Not released: v${version} is already out. Bump the version in package.json to ship what is on main.`
  console.log(`::notice title=Not released::${why}`)
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${why}\n`)
}
