import { useState } from 'react'
import type { RendererConfig, RendererConfigUpdate } from '@shared/nexus-api'

interface AiKeyFieldProps {
  ai: RendererConfig['ai']
  saveConfig: (updates: RendererConfigUpdate) => Promise<void>
  /** Called with the config main returns after the key is removed. */
  onCleared: (config: RendererConfig) => void
  setError: (error: string | null) => void
}

/**
 * The AI key is write-only: the renderer never receives it back, only whether
 * one is saved and its last four characters. A saved key is replaced by typing
 * a new one, or removed with an explicit call.
 */
export function AiKeyField({ ai, saveConfig, onCleared, setError }: AiKeyFieldProps) {
  const [replacing, setReplacing] = useState(false)
  const [draft, setDraft] = useState('')

  const saveKey = async () => {
    const apiKey = draft.trim()
    if (!apiKey) return
    await saveConfig({ ai: { apiKey } })
    setDraft('')
    setReplacing(false)
  }

  if (ai.hasApiKey && !replacing) {
    return (
      <div className="nexus-settings-key-saved">
        <span>Key saved {ai.apiKeyHint ? `••••${ai.apiKeyHint}` : '••••'}</span>
        <button type="button" className="btn btn-secondary" onClick={() => setReplacing(true)}>
          Replace key
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={async () => {
            setError(null)
            const result = await window.nexusAPI.clearAiApiKey()
            if (result.ok) onCleared(result.value)
            else setError(result.error)
          }}
        >
          Remove key
        </button>
      </div>
    )
  }

  return (
    <div className="nexus-settings-password-input">
      <input
        type="password"
        aria-label="API key"
        value={draft}
        autoComplete="off"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void saveKey()
        }}
        placeholder="Stored securely, or use NEXUS_AI_API_KEY for dev"
      />
      <button
        type="button"
        className="btn btn-secondary"
        disabled={!draft.trim()}
        onClick={() => void saveKey()}
      >
        Save key
      </button>
      {replacing && (
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            setDraft('')
            setReplacing(false)
          }}
        >
          Cancel
        </button>
      )}
    </div>
  )
}
