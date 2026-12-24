import type { JSX } from 'react'
import { DeleteQuestion } from './DeleteQuestion'
import { deleteTitle } from './deleteCopy'

/** Delete one of your own themes (the theme wall's Delete key and X). It is
 *  kept nowhere else and has no bin, so Cancel is the default. */
export function DeleteThemeDialog({
  name,
  onCancel,
  onDelete
}: {
  name: string
  onCancel: () => void
  onDelete: () => void
}): JSX.Element {
  return (
    <DeleteQuestion
      icon="warn"
      title={deleteTitle([name], 1, true)}
      onCancel={onCancel}
      choices={[
        { label: 'Cancel', tone: 'plain', focus: true, onPick: onCancel },
        { label: 'Delete permanently', tone: 'danger', onPick: onDelete }
      ]}
    />
  )
}
