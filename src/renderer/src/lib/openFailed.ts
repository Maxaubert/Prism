import { say } from './say'

/** What did not open, named, so the line still means something once the
 *  screen has moved on. */
export const folderFailedText = (path: string): string =>
  `${path} cannot be opened. Check the path or choose another location.`
export const fileFailedText = (path: string): string =>
  `${path} cannot be opened. It may have moved or been deleted.`

/** Said over a window that keeps what it shows. */
export const sayFolderFailed = (path: string): void =>
  say(folderFailedText(path), { op: 'open-folder', level: 'warn' })
export const sayFileFailed = (path: string): void => say(fileFailedText(path), { op: 'open-file', level: 'warn' })
