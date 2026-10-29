import * as SecureStore from 'expo-secure-store'

/**
 * Joined projects' names. The phone has no config store like the desktop's, and the database holds
 * no project names, so each name is kept under its own key (a name is not a secret; the store is
 * simply the one place the phone already has for small values).
 */
const keyFor = (projectId: string): string => `ostler-project-name-${projectId}`

export function rememberProjectName(projectId: string, name: string): void {
  SecureStore.setItem(keyFor(projectId), name)
}

export function projectNameOf(projectId: string): string | null {
  return SecureStore.getItem(keyFor(projectId))
}
