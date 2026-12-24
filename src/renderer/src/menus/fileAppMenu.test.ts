import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetSay, toastStore } from '../lib/say'
import { fileAppMenu } from './fileAppMenu'

vi.mock('prism-term-core/renderer/lib/diag', () => ({ crumb: vi.fn(), diag: vi.fn(), log: vi.fn() }))

afterEach(() => {
  vi.unstubAllGlobals()
  resetSay()
})

async function pick(openWith: () => Promise<boolean>): Promise<string | undefined> {
  vi.stubGlobal('window', { prism: { openWith } })
  const menu = fileAppMenu('C:\\a.txt', [{ id: 'C:\\n.exe', name: 'Notepad' }])
  menu.children!.find((c) => c.label === 'Notepad')!.onPick!()
  await new Promise((r) => setTimeout(r, 0))
  return toastStore.get()?.text
}

describe('Open in an app', () => {
  it('says so when the app did not start', async () => {
    expect(await pick(async () => false)).toBe('Notepad could not be started.')
    resetSay()
    expect(await pick(() => Promise.reject(new Error('no')))).toBe('Notepad could not be started.')
  })
  it('says nothing when it did', async () => {
    expect(await pick(async () => true)).toBeUndefined()
  })
})
