import { readFile, writeFile } from './userFs'

/**
 * WHERE A FILE CAME FROM GOES WITH IT, as in File Explorer. Windows records
 * that a file was downloaded in a named stream beside its bytes
 * (`Zone.Identifier`). Prism writes files itself (a copy, a member taken out
 * of an archive, a zip or a text file saved again), and a file it writes gets
 * the same record as the one it was made from. 7-Zip does its own (`-snz`,
 * sevenZip.ts).
 *
 * Best effort on both sides: most files have no record, and FAT and some
 * network drives cannot hold one. Neither is a reason for the copy to fail.
 */
const STREAM = ':Zone.Identifier'

/** The record on `path`, or null when it has none. */
export const readWebMark = (path: string): Promise<Buffer | null> =>
  readFile(path + STREAM).catch(() => null)

/** Put `mark` on `path`. It counts as a write, so set the file's times after. */
export async function writeWebMark(path: string, mark: Buffer | null): Promise<void> {
  if (mark?.length) await writeFile(path + STREAM, mark).catch(() => {})
}
