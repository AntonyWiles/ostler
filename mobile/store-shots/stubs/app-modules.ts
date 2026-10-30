// Stand-ins for the app's Google and sync modules (src/google/*, src/sync/phone-*): the harness
// shows a signed-in phone that never reaches Drive.
export const DEMO_ACCOUNT = 'sam.taylor@example.com'

// src/google/account.ts
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive'
export type SignInResult = { ok: true; email: string } | { ok: false; reason: string }
export async function signIn(): Promise<SignInResult> {
  return { ok: true, email: DEMO_ACCOUNT }
}
export async function signOut(): Promise<void> {}
export async function currentAccount(): Promise<string | null> {
  return DEMO_ACCOUNT
}
export async function accessToken(): Promise<string | null> {
  return null
}
export async function discardToken(_token: string): Promise<void> {}

// src/google/drive.ts: the folders the sync engine keeps in Ostler's Drive folder.
export async function listOstlerFolder(): Promise<{ folders: string[] }> {
  return { folders: ['devices', 'Personal', 'Projects'] }
}

// src/sync/phone-sync.ts and phone-pairing.ts
export type PhoneSync = never
export type SharedProject = never
export type PairingState = never
export type PhonePairing = never
export const joinErrorKey = (): string => 'mobile:join.errors.notAnInvite'
export const pairingErrorKey = (): string => 'mobile:pairing.errors.failed'

// src/sync/phone-sync-runtime.ts
export function createPhoneSync() {
  const sync = {
    start() {},
    async stop() {},
    async dispose() {},
    noteLocalWrite() {}
  }
  return { sync, pairing: { cancel() {} } }
}
