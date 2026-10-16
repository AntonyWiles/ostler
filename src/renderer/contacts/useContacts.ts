import { useCallback, useEffect, useState } from 'react'
import type { Contact } from '@shared/contacts'

/**
 * The contact list (N6.5), read in one call and again whenever any surface
 * changes it (the app, the automation API, an import). Null until loaded.
 */
export function useContacts(): { contacts: Contact[] | null; reload: () => Promise<void> } {
  const [contacts, setContacts] = useState<Contact[] | null>(null)
  const reload = useCallback(async () => {
    if (typeof window.nexusAPI.listContacts !== 'function') {
      setContacts([])
      return
    }
    const result = await window.nexusAPI.listContacts()
    setContacts(result.ok ? result.value : [])
  }, [])
  useEffect(() => {
    void reload()
    return window.nexusAPI.onProjectStateChange((update) => {
      if (update.field === 'contacts') void reload()
    })
  }, [reload])
  return { contacts, reload }
}

/** Opens Call, Email or Open website for a stored contact; main builds the address. */
export async function openContact(
  contactId: string,
  how: { kind: 'call' | 'email' | 'website'; index?: number }
): Promise<string | null> {
  const result = await window.nexusAPI.openContact(contactId, how)
  return result.ok ? null : result.error
}
