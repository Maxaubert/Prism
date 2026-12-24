import type { JSX } from 'react'

/** Something the phone could not get, in words, and Retry: the PC may be back
 *  a moment later, and a phone page has no other way to ask again. */
export function Failed({ text, onRetry }: { text: string; onRetry: () => void }): JSX.Element {
  return (
    <div className="flex flex-col items-start gap-3 p-4" role="alert" data-phone-failed>
      <p className="text-red-400">{text}</p>
      <button className="min-h-[var(--phone-touch)] rounded border border-[color:var(--p-line)] px-4 py-2" onClick={onRetry} data-phone-retry>
        Retry
      </button>
    </div>
  )
}
