import { describe, expect, it } from 'vitest'
import { changeVerb, VERB_FAILED } from './shellVerbChange'

const api = (set: () => Promise<boolean>, status: () => Promise<boolean>) => ({ setShellVerb: set, shellVerbStatus: status })
const yes = async (): Promise<boolean> => true
const no = async (): Promise<boolean> => false
const boom = async (): Promise<boolean> => {
  throw new Error('gone')
}

describe('the Explorer menu switch says when a change failed', () => {
  it('a change that took says nothing', async () => {
    expect(await changeVerb(api(yes, yes), true)).toEqual({ on: true, error: '' })
    expect(await changeVerb(api(yes, no), false)).toEqual({ on: false, error: '' })
  })
  it('a refused change shows what Windows has and why the switch went back', async () => {
    expect(await changeVerb(api(no, no), true)).toEqual({ on: false, error: VERB_FAILED })
    expect(await changeVerb(api(no, yes), false)).toEqual({ on: true, error: VERB_FAILED })
  })
  it('an answer that never comes is a failure too, never a stuck switch', async () => {
    expect(await changeVerb(api(boom, no), true)).toEqual({ on: false, error: VERB_FAILED })
    expect(await changeVerb(api(boom, boom), true)).toEqual({ on: undefined, error: VERB_FAILED })
  })
})
