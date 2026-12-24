/** The Explorer menu switch (Settings > Explorer): ask for the change, then read
 *  back what Windows has, since this is the registry. The error is set when the
 *  two disagree, so a switch that went back says why. */
export const VERB_FAILED = 'Could not change the setting.'

interface VerbApi {
  setShellVerb: (on: boolean) => Promise<boolean>
  shellVerbStatus: () => Promise<boolean>
}

export async function changeVerb(api: VerbApi, on: boolean): Promise<{ on: boolean | undefined; error: string }> {
  const took = await api.setShellVerb(on).catch(() => false)
  const now = await api.shellVerbStatus().catch(() => undefined)
  const asked = now === undefined ? took : now === on
  return { on: now, error: asked ? '' : VERB_FAILED }
}
