// Runs INSIDE Electron, on a window station with a clipboard of its own
// (PrivateStation.cs): Prism's clipboard code against the real clipboard, which
// the rest of the suite never touches. Bundled and read by the `realClipboard`
// scenario in scenarios/fileOps.mjs; what it saw goes to PRISM_CLIP_OUT as JSON.
import { app, clipboard, nativeImage } from 'electron'
import { writeFileSync } from 'node:fs'
import { clipWriter, copyPicture, ownClip } from '../../src/main/clipCopy'
import { copyWindowsFiles, hasWindowsFiles, readWindowsFiles } from '../../src/main/fileClipboard'

const { PRISM_CLIP_OUT, PRISM_CLIP_PROFILE, PRISM_CLIP_FILES } = process.env
const [a, b] = JSON.parse(PRISM_CLIP_FILES)
app.setPath('userData', PRISM_CLIP_PROFILE)

const hasFiles = () => hasWindowsFiles((type) => clipboard.has(type))

async function look() {
  const seen = {}
  const png = nativeImage.createFromBitmap(Buffer.alloc(64 * 48 * 4, 200), { width: 64, height: 48 }).toPNG()
  await clipboard.writeText('before')
  seen.pictureSaid = await copyPicture(new Uint8Array(png).buffer)
  const [item] = await clipboard.read()
  seen.pictureTypes = item.types
  seen.picture = nativeImage.createFromBuffer(Buffer.from(await (await item.getType('image/png')).arrayBuffer())).getSize()
  seen.textAfterPicture = await clipboard.readText()
  seen.filesWithPicture = await hasFiles()

  // A copy of files, as `startCopy` in ipc/files.ts makes one.
  const copy = ownClip.begin([a], true)
  seen.pending = await ownClip.source()
  const wrote = await clipWriter.write({ paths: [a], cut: true, token: copy.id, before: copy.before })
  ownClip.settle(copy.id, wrote.ok, wrote.reason)
  seen.wrote = wrote
  seen.landed = await ownClip.source()
  seen.filesWithFiles = await hasFiles()
  seen.windows = await readWindowsFiles()

  // A write that failed, with nothing else copied since; then another app's
  // files, and another app's text.
  const failed = ownClip.begin([a], false)
  await failed.before
  ownClip.settle(failed.id, false, 'timeout')
  seen.unchanged = await ownClip.unchanged()
  await copyWindowsFiles([a], false)
  const again = ownClip.begin([a], false)
  await again.before
  ownClip.settle(again.id, false, 'timeout')
  seen.sameFiles = await ownClip.unchanged()
  await copyWindowsFiles([b], false)
  seen.otherFiles = await ownClip.source()
  await clipboard.writeText('from another app')
  seen.otherText = await ownClip.source()
  return seen
}

void app
  .whenReady()
  .then(look)
  .catch((e) => ({ error: String(e?.stack ?? e) }))
  .then((seen) => {
    writeFileSync(PRISM_CLIP_OUT, JSON.stringify(seen))
    app.exit(0)
  })
