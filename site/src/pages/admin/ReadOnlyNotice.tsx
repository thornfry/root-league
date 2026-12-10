import { useCanEdit } from '../../auth/session'
import { Alert } from '../../ui'

/** Shown at the top of an admin page to a read-only admin, and to nobody else. */
export function ReadOnlyNotice() {
  if (useCanEdit()) return null
  return <Alert tone="info">Read-only admin. You can look but not change anything.</Alert>
}
