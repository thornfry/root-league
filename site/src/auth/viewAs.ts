/** The role a full admin is previewing. The database only ever lowers their rights to this (decision 61). */
export type ViewAs = 'read_admin' | 'player'

const KEY = 'rl.viewAs'

export const isViewAs = (v: unknown): v is ViewAs => v === 'read_admin' || v === 'player'

// Kept in memory too, so the preview still works when sessionStorage is blocked or throws.
let memory: ViewAs | null = null

/** The current preview, or null. Reads sessionStorage first and accepts only the two valid values. */
export function getViewAs(): ViewAs | null {
  try {
    const stored = sessionStorage.getItem(KEY)
    if (stored !== null) return isViewAs(stored) ? stored : null
  } catch {
    // Storage is unavailable: fall through to the in-memory value.
  }
  return memory
}

/** Start, change or stop the preview. Null stops it. */
export function setViewAsStore(v: ViewAs | null): void {
  memory = isViewAs(v) ? v : null
  try {
    if (memory) sessionStorage.setItem(KEY, memory)
    else sessionStorage.removeItem(KEY)
  } catch {
    // The in-memory value carries on.
  }
}
