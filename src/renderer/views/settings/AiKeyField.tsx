import { useState } from 'react'
import type { RendererConfig, RendererConfigUpdate } from '@shared/nexus-api'
import { Button, TextField } from '../../ui'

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
      <div className="nexus-settings-inline-actions">
        <span className="nexus-settings-text">
          Key saved {ai.apiKeyHint ? `••••${ai.apiKeyHint}` : '••••'}
        </span>
        <Button size="sm" onClick={() => setReplacing(true)}>
          Replace key
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={async () => {
            setError(null)
            const result = await window.nexusAPI.clearAiApiKey()
            if (result.ok) onCleared(result.value)
            else setError(result.error)
          }}
        >
          Remove key
        </Button>
      </div>
    )
  }

  return (
    <div className="nexus-settings-inline-actions">
      <TextField
        label="API key"
        hideLabel
        type="password"
        className="nexus-settings-grow"
        value={draft}
        autoComplete="off"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void saveKey()
        }}
        placeholder="Paste your key"
      />
      <Button size="sm" disabled={!draft.trim()} onClick={() => void saveKey()}>
        Save key
      </Button>
      {replacing && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setDraft('')
            setReplacing(false)
          }}
        >
          Cancel
        </Button>
      )}
    </div>
  )
}
