import { BRAND } from '@shared/brand'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Editor from '@monaco-editor/react'
import '../lib/monaco-setup'
import { useMonacoTheme } from '../ui/theme/ThemeProvider'
import { defineNexusMonacoThemes } from '../lib/monaco-themes'
import { Badge, Button, EmptyState, InlineAlert, Spinner, useConfirm } from '../ui'
import { CircleCheck, CircleDot, FileCode } from '../ui/icons'
import type { HumanControlConflict, HumanControlReconciliation } from '@shared/nexus-api'

interface Props {
  projectId: string
  onComplete: () => void
}

export function HumanControlReconciliationWorkspace({ projectId, onComplete }: Props) {
  const monacoTheme = useMonacoTheme()
  const confirm = useConfirm()
  const [state, setState] = useState<HumanControlReconciliation | null>(null)
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [conflict, setConflict] = useState<HumanControlConflict | null>(null)
  const [draft, setDraft] = useState('')
  const [savedDraft, setSavedDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [showTechnicalDetails, setShowTechnicalDetails] = useState(false)

  const refreshState = useCallback(async () => {
    setLoading(true)
    try {
      const result = await window.nexusAPI.getHumanControlReconciliation(projectId)
      if (!result.ok) {
        setError(result.error)
        return null
      }
      setState(result.value)
      return result.value
    } finally {
      setLoading(false)
    }
  }, [projectId])

  const loadConflict = useCallback(
    async (relativePath: string) => {
      setError(null)
      const result = await window.nexusAPI.readHumanControlConflict(projectId, relativePath)
      if (!result.ok) {
        setError(result.error)
        return
      }
      setConflict(result.value)
      setDraft(result.value.result)
      setSavedDraft(result.value.result)
    },
    [projectId]
  )

  useEffect(() => {
    void refreshState()
  }, [refreshState])

  useEffect(() => {
    if (!state?.active || state.conflictFiles.length === 0) return
    const stillPresent = selectedPath
      ? state.conflictFiles.some((file) => file.path === selectedPath)
      : false
    if (!stillPresent) {
      const next =
        state.conflictFiles.find((file) => file.state === 'unresolved')?.path ??
        state.conflictFiles[0].path
      setSelectedPath(next)
      void loadConflict(next)
    }
  }, [loadConflict, selectedPath, state])

  const selectedState = state?.conflictFiles.find((file) => file.path === selectedPath)?.state
  const unresolvedCount =
    state?.conflictFiles.filter((file) => file.state === 'unresolved').length ?? 0
  const dirty = draft !== savedDraft

  const acceptSide = async (side: 'human' | 'nexus' | 'both') => {
    if (!selectedPath) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.acceptHumanControlConflictSide(
        projectId,
        selectedPath,
        side
      )
      if (!result.ok) return setError(result.error)
      const resolved = await window.nexusAPI.markHumanControlConflictResolved(
        projectId,
        selectedPath
      )
      if (!resolved.ok) return setError(resolved.error)
      setState(resolved.value)
      await loadConflict(selectedPath)
      setNotice(
        side === 'human' && conflict?.human === null
          ? 'Keep deleted selected. This file is resolved and ready to apply.'
          : side === 'nexus' && conflict?.nexus === null
            ? 'Keep deleted selected. This file is resolved and ready to apply.'
            : side === 'human'
              ? 'Your version selected. This file is resolved and ready to apply.'
              : side === 'nexus'
                ? `${BRAND.name} version selected. This file is resolved and ready to apply.`
                : 'Both versions selected. This file is resolved and ready to apply.'
      )
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    if (!selectedPath) return false
    const result = await window.nexusAPI.writeHumanControlResolution(projectId, selectedPath, draft)
    if (!result.ok) {
      setError(result.error)
      return false
    }
    setState(result.value)
    setSavedDraft(draft)
    setNotice('Result saved. Your folder is unchanged.')
    return true
  }

  const markResolved = async () => {
    if (!selectedPath) return
    setBusy(true)
    setError(null)
    try {
      if (dirty && !(await save())) return
      const result = await window.nexusAPI.markHumanControlConflictResolved(projectId, selectedPath)
      if (!result.ok) return setError(result.error)
      setState(result.value)
      setNotice(`${selectedPath} is marked resolved.`)
    } finally {
      setBusy(false)
    }
  }

  const apply = async () => {
    const ok = await confirm({
      title: `Apply this resolution to the ${BRAND.name} copy of your project?`,
      body: 'Your folder stays as it is.',
      confirmLabel: 'Apply resolution'
    })
    if (!ok) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.applyHumanControlReconciliation(projectId)
      if (!result.ok) return setError(result.error)
      setState(null)
      setConflict(null)
      setNotice(
        `Resolution applied. The ${BRAND.name} copy of your project now has both sets of committed work.`
      )
      onComplete()
    } finally {
      setBusy(false)
    }
  }

  const discard = async () => {
    const ok = await confirm({
      title: 'Discard this resolution?',
      body: `The choices you made here are lost. Your folder and the ${BRAND.name} copy of your project stay as they are.`,
      confirmLabel: 'Discard resolution',
      tone: 'danger'
    })
    if (!ok) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.discardHumanControlReconciliation(projectId)
      if (!result.ok) return setError(result.error)
      setState(null)
      setConflict(null)
      setNotice('The resolution was discarded.')
      onComplete()
    } finally {
      setBusy(false)
    }
  }

  const versions = useMemo(
    () => [
      { label: 'Common base', value: conflict?.base },
      { label: `${BRAND.name} copy`, value: conflict?.nexus },
      { label: 'Committed in your folder', value: conflict?.human }
    ],
    [conflict]
  )

  const decision = useMemo(() => {
    if (!conflict || !selectedPath) return null
    const name = selectedPath.split('/').pop() ?? selectedPath
    if (conflict.human === null && conflict.nexus !== null) {
      return {
        title: `You deleted ${name}; ${BRAND.name} changed it.`,
        explanation: `${BRAND.name} can't safely guess whether the deletion or the edited file should win. Your folder hasn't been changed.`,
        human: { label: 'Keep it deleted', detail: 'The file stays deleted, as in your folder.' },
        nexus: {
          label: `Keep the ${BRAND.name} version`,
          detail: `Restore the file with ${BRAND.name}’s changes.`
        },
        both: null
      }
    }
    if (conflict.nexus === null && conflict.human !== null) {
      return {
        title: `${BRAND.name} deleted ${name}; you changed it in your folder.`,
        explanation: `${BRAND.name} can't safely guess whether the deletion or your edited file should win. Your folder hasn't been changed.`,
        human: {
          label: 'Keep your version',
          detail: 'Restore the file with the version from your folder.'
        },
        nexus: {
          label: 'Keep it deleted',
          detail: `The file stays deleted, as in the ${BRAND.name} copy.`
        },
        both: null
      }
    }
    return {
      title: `Both versions changed ${name}.`,
      explanation: `Choose the version the ${BRAND.name} copy should keep, or open the editor to combine them. Your folder hasn't been changed.`,
      human: { label: 'Keep your version', detail: 'Use the version from your folder.' },
      nexus: {
        label: `Keep the ${BRAND.name} version`,
        detail: `Use the version already in the ${BRAND.name} copy.`
      },
      both: {
        label: 'Start with both versions',
        detail: 'Combine both versions, then review the result.'
      }
    }
  }, [conflict, selectedPath])

  if (loading) {
    return (
      <div className="reconcile__empty" role="status">
        <Spinner />
        <strong>Loading…</strong>
        <span>Checking your committed work and the {BRAND.name} copy.</span>
      </div>
    )
  }

  if (!state?.active) {
    return (
      <div className="reconcile__empty">
        <strong>{notice ?? 'Nothing to resolve.'}</strong>
        <span>Returning to Agents → Workspace.</span>
        <Button variant="primary" onClick={onComplete}>
          Return to Agents
        </Button>
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      </div>
    )
  }

  const choices = [
    { side: 'human' as const, choice: decision?.human },
    { side: 'nexus' as const, choice: decision?.nexus },
    { side: 'both' as const, choice: decision?.both }
  ]

  return (
    <section className="reconcile" aria-label={`Resolve your folder and the ${BRAND.name} copy`}>
      <header className="reconcile__header">
        <div>
          <span className="reconcile__eyebrow">Resolve conflicts</span>
          <h3>Choose how {BRAND.name} should resolve this change</h3>
          <p>This changes only the {BRAND.name} copy of your project. Your folder is unchanged.</p>
        </div>
        <div className="reconcile__progress">
          <strong>
            {unresolvedCount} {unresolvedCount === 1 ? 'conflict' : 'conflicts'} remaining
          </strong>
          <span>{unresolvedCount ? 'Choose or edit the final version' : 'Ready to apply'}</span>
        </div>
      </header>

      {state.stale && <InlineAlert tone="danger">{state.message}</InlineAlert>}
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {notice && <InlineAlert tone="info">{notice}</InlineAlert>}

      <div className="reconcile__body">
        <nav className="reconcile__files" aria-label="Conflicting files">
          <strong>Step 1: select a file</strong>
          <ul>
            {state.conflictFiles.map((file) => (
              <li key={file.path}>
                <button
                  type="button"
                  className="reconcile__file"
                  aria-current={file.path === selectedPath ? 'true' : undefined}
                  onClick={() => {
                    setSelectedPath(file.path)
                    void loadConflict(file.path)
                  }}
                >
                  <span>{file.path}</span>
                  <Badge
                    tone={file.state === 'unresolved' ? 'warning' : 'success'}
                    icon={file.state === 'unresolved' ? CircleDot : CircleCheck}
                  >
                    {file.state}
                  </Badge>
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <div className="reconcile__editor">
          {conflict && decision ? (
            <>
              <section className="reconcile__decision">
                <span className="reconcile__eyebrow">Step 2: choose the result</span>
                <h4>{decision.title}</h4>
                <p>{decision.explanation}</p>
                <div className="reconcile__choices">
                  {choices.map(
                    ({ side, choice }) =>
                      choice && (
                        <button
                          key={side}
                          type="button"
                          className="reconcile__choice"
                          disabled={busy || selectedState !== 'unresolved'}
                          onClick={() => void acceptSide(side)}
                        >
                          <strong>{choice.label}</strong>
                          <span>{choice.detail}</span>
                        </button>
                      )
                  )}
                </div>
                <div>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-expanded={showTechnicalDetails}
                    onClick={() => setShowTechnicalDetails((visible) => !visible)}
                  >
                    {showTechnicalDetails
                      ? 'Hide the full comparison'
                      : 'Review or edit the full comparison'}
                  </Button>
                </div>
              </section>

              {showTechnicalDetails && (
                <section className="reconcile__technical">
                  <div className="reconcile__versions">
                    {versions.map((version) => (
                      <article key={version.label}>
                        <strong>{version.label}</strong>
                        <pre>{version.value ?? 'This side deleted the file.'}</pre>
                      </article>
                    ))}
                  </div>
                  <div className="reconcile__result-header">
                    <div>
                      <strong>Manual result</strong>
                      <span>Edit the result, then mark it resolved.</span>
                    </div>
                    <div className="reconcile__actions">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy || !dirty}
                        onClick={() => void save()}
                      >
                        Save draft
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={busy || state.stale || selectedState !== 'unresolved'}
                        onClick={() => void markResolved()}
                      >
                        Use this result
                      </Button>
                    </div>
                  </div>
                  <div className="reconcile__result-editor">
                    <Editor
                      value={draft}
                      onChange={(value) => setDraft(value ?? '')}
                      beforeMount={defineNexusMonacoThemes}
                      theme={monacoTheme}
                      options={{ minimap: { enabled: false }, fontSize: 13, automaticLayout: true }}
                    />
                  </div>
                </section>
              )}

              <div className="reconcile__next">
                <span>
                  {selectedState === 'unresolved'
                    ? 'Choose one of the options above, or edit the result manually.'
                    : 'Step 3: this file is resolved. Apply the resolution when you are ready.'}
                </span>
                <Badge tone={selectedState === 'unresolved' ? 'warning' : 'success'}>
                  {selectedState === 'unresolved' ? 'Needs decision' : 'Resolved'}
                </Badge>
              </div>
            </>
          ) : (
            <EmptyState
              icon={FileCode}
              title="Select a conflicting file"
              description="Choose a file in the list to compare both versions and decide which to keep."
            />
          )}
        </div>
      </div>

      <footer className="reconcile__footer">
        <Button
          variant="ghost"
          className="code-workspace__danger"
          disabled={busy}
          onClick={() => void discard()}
        >
          Discard resolution
        </Button>
        <Button
          variant="primary"
          disabled={busy || state.stale || unresolvedCount > 0}
          onClick={() => void apply()}
        >
          Apply resolution
        </Button>
      </footer>
    </section>
  )
}
