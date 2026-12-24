import { trimSep } from '@shared/path'

/**
 * WHERE EACH LIST WAS SCROLLED TO (audit #41). The page's BODY is the scroller
 * (index.css gives it the screen's height, phone.css lets it scroll; the window
 * itself never moves), so a list that leaves the screen (a file opened over it, a walk to
 * another folder) takes its place with it. The place is noted on the way out
 * and put back when the same list draws again. A folder entered from above
 * starts at its top, as it does in the Explorer.
 */
export class ScrollPlaces {
  private readonly at = new Map<string, number>()
  /** The list is leaving the screen at `y`. */
  leave(key: string, y: number): void {
    this.at.set(key, y)
  }
  /** The next draw of this list starts at the top. */
  forget(key: string): void {
    this.at.delete(key)
  }
  /** Where to put the list as it draws. */
  back(key: string): number {
    return this.at.get(key) ?? 0
  }
}

/** One list: a folder, or a search in it. Case and a trailing separator do
 *  not make two folders (`samePath`). */
export function listKey(dir: string, query: string): string {
  return `${trimSep(dir).toLowerCase()}\n${query}`
}
