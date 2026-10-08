import { BRAND } from '@shared/brand'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Editor from '@monaco-editor/react'
import '../lib/monaco-setup'
import { useMonacoTheme } from '../ui/theme/ThemeProvider'
import { defineNexusMonacoThemes } from '../lib/monaco-themes'
import { Badge, Button, EmptyState, InlineAlert, Spinner, useConfirm } from '../ui'
import { CircleCheck, CircleDot, FileCode } from '../ui/icons'
import type { HumanControlConflict, HumanControlReconciliation } from '@shared/nexus-api'
import { t } from '@shared/i18n'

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
          ? t('agents:humanControlReconciliationWorkspace.keepDeletedSelectedFile')
          : side === 'nexus' && conflict?.nexus === null
            ? t('agents:humanControlReconciliationWorkspace.keepDeletedSelectedFile')
            : side === 'human'
              ? t('agents:humanControlReconciliationWorkspace.versionSelectedFileResolved')
              : side === 'nexus'
                ? t('agents:humanControlReconciliationWorkspace.versionSelectedFileResolved2')
                : t('agents:humanControlReconciliationWorkspace.bothVersionsSelectedFile')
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
    setNotice(t('agents:humanControlReconciliationWorkspace.resultSavedFolderUnchanged'))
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
      setNotice(t('agents:humanControlReconciliationWorkspace.markedResolved', { selectedPath }))
    } finally {
      setBusy(false)
    }
  }

  const apply = async () => {
    const ok = await confirm({
      title: t('agents:humanControlReconciliationWorkspace.applyResolutionCopyProject'),
      body: t('agents:humanControlReconciliationWorkspace.folderStays'),
      confirmLabel: t('agents:humanControlReconciliationWorkspace.applyResolution')
    })
    if (!ok) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.applyHumanControlReconciliation(projectId)
      if (!result.ok) return setError(result.error)
      setState(null)
      setConflict(null)
      setNotice(t('agents:humanControlReconciliationWorkspace.resolutionAppliedCopyProject'))
      onComplete()
    } finally {
      setBusy(false)
    }
  }

  const discard = async () => {
    const ok = await confirm({
      title: t('agents:humanControlReconciliationWorkspace.discardResolution2'),
      body: t('agents:humanControlReconciliationWorkspace.choicesMadeHereLost'),
      confirmLabel: t('agents:humanControlReconciliationWorkspace.discardResolution'),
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
      setNotice(t('agents:humanControlReconciliationWorkspace.resolutionWasDiscarded'))
      onComplete()
    } finally {
      setBusy(false)
    }
  }

  const versions = useMemo(
    () => [
      { label: t('agents:humanControlReconciliationWorkspace.commonBase'), value: conflict?.base },
      { label: t('agents:humanControlReconciliationWorkspace.copy'), value: conflict?.nexus },
      {
        label: t('agents:humanControlReconciliationWorkspace.committedFolder'),
        value: conflict?.human
      }
    ],
    [conflict]
  )

  const decision = useMemo(() => {
    if (!conflict || !selectedPath) return null
    const name = selectedPath.split('/').pop() ?? selectedPath
    if (conflict.human === null && conflict.nexus !== null) {
      return {
        title: t('agents:humanControlReconciliationWorkspace.deletedChanged', { name }),
        explanation: t('agents:humanControlReconciliationWorkspace.cantSafelyGuessWhether'),
        human: {
          label: t('agents:humanControlReconciliationWorkspace.keepDeleted'),
          detail: t('agents:humanControlReconciliationWorkspace.fileStaysDeletedFolder')
        },
        nexus: {
          label: t('agents:humanControlReconciliationWorkspace.keepVersion'),
          detail: t('agents:humanControlReconciliationWorkspace.restoreFileSChanges')
        },
        both: null
      }
    }
    if (conflict.nexus === null && conflict.human !== null) {
      return {
        title: t('agents:humanControlReconciliationWorkspace.deletedChangedFolder', { name }),
        explanation: t('agents:humanControlReconciliationWorkspace.cantSafelyGuessWhether2'),
        human: {
          label: t('agents:humanControlReconciliationWorkspace.keepVersion2'),
          detail: t('agents:humanControlReconciliationWorkspace.restoreFileVersionFolder')
        },
        nexus: {
          label: t('agents:humanControlReconciliationWorkspace.keepDeleted'),
          detail: t('agents:humanControlReconciliationWorkspace.fileStaysDeletedCopy')
        },
        both: null
      }
    }
    return {
      title: t('agents:humanControlReconciliationWorkspace.bothVersionsChanged', { name }),
      explanation: t('agents:humanControlReconciliationWorkspace.chooseVersionCopyShould'),
      human: {
        label: t('agents:humanControlReconciliationWorkspace.keepVersion2'),
        detail: t('agents:humanControlReconciliationWorkspace.useVersionFolder')
      },
      nexus: {
        label: t('agents:humanControlReconciliationWorkspace.keepVersion'),
        detail: t('agents:humanControlReconciliationWorkspace.useVersionAlreadyCopy')
      },
      both: {
        label: t('agents:humanControlReconciliationWorkspace.startBothVersions'),
        detail: t('agents:humanControlReconciliationWorkspace.combineBothVersionsThen')
      }
    }
  }, [conflict, selectedPath])

  if (loading) {
    return (
      <div className="reconcile__empty" role="status">
        <Spinner />
        <strong>{t('agents:humanControlReconciliationWorkspace.loading')}</strong>
        <span>{t('agents:humanControlReconciliationWorkspace.checkingCommittedWorkCopy')}</span>
      </div>
    )
  }

  if (!state?.active) {
    return (
      <div className="reconcile__empty">
        <strong>{notice ?? t('agents:humanControlReconciliationWorkspace.nothingResolve')}</strong>
        <span>{t('agents:humanControlReconciliationWorkspace.returningAgentsWorkspace')}</span>
        <Button variant="primary" onClick={onComplete}>
          {t('agents:humanControlReconciliationWorkspace.returnAgents')}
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
    <section
      className="reconcile"
      aria-label={t('agents:humanControlReconciliationWorkspace.resolveFolderCopy')}
    >
      <header className="reconcile__header">
        <div>
          <span className="reconcile__eyebrow">
            {t('agents:humanControlReconciliationWorkspace.resolveConflicts')}
          </span>
          <h3>{t('agents:humanControlReconciliationWorkspace.chooseHowShouldResolve')}</h3>
          <p>{t('agents:humanControlReconciliationWorkspace.changesOnlyCopyProject')}</p>
        </div>
        <div className="reconcile__progress">
          <strong>
            {t('agents:humanControlReconciliationWorkspace.conflictsRemaining', {
              count: unresolvedCount
            })}
          </strong>
          <span>
            {unresolvedCount
              ? t('agents:humanControlReconciliationWorkspace.chooseEditFinalVersion')
              : t('agents:humanControlReconciliationWorkspace.readyApply')}
          </span>
        </div>
      </header>

      {state.stale && <InlineAlert tone="danger">{state.message}</InlineAlert>}
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {notice && <InlineAlert tone="info">{notice}</InlineAlert>}

      <div className="reconcile__body">
        <nav
          className="reconcile__files"
          aria-label={t('agents:humanControlReconciliationWorkspace.conflictingFiles')}
        >
          <strong>{t('agents:humanControlReconciliationWorkspace.step1SelectFile')}</strong>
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
                <span className="reconcile__eyebrow">
                  {t('agents:humanControlReconciliationWorkspace.step2ChooseResult')}
                </span>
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
                      ? t('agents:humanControlReconciliationWorkspace.hideFullComparison')
                      : t('agents:humanControlReconciliationWorkspace.reviewEditFullComparison')}
                  </Button>
                </div>
              </section>

              {showTechnicalDetails && (
                <section className="reconcile__technical">
                  <div className="reconcile__versions">
                    {versions.map((version) => (
                      <article key={version.label}>
                        <strong>{version.label}</strong>
                        <pre>
                          {version.value ??
                            t('agents:humanControlReconciliationWorkspace.sideDeletedFile')}
                        </pre>
                      </article>
                    ))}
                  </div>
                  <div className="reconcile__result-header">
                    <div>
                      <strong>
                        {t('agents:humanControlReconciliationWorkspace.manualResult')}
                      </strong>
                      <span>
                        {t('agents:humanControlReconciliationWorkspace.editResultThenMark')}
                      </span>
                    </div>
                    <div className="reconcile__actions">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy || !dirty}
                        onClick={() => void save()}
                      >
                        {t('agents:humanControlReconciliationWorkspace.saveDraft')}
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={busy || state.stale || selectedState !== 'unresolved'}
                        onClick={() => void markResolved()}
                      >
                        {t('agents:humanControlReconciliationWorkspace.useResult')}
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
                    ? t('agents:humanControlReconciliationWorkspace.chooseOneOptionsAbove')
                    : t('agents:humanControlReconciliationWorkspace.step3FileResolved')}
                </span>
                <Badge tone={selectedState === 'unresolved' ? 'warning' : 'success'}>
                  {selectedState === 'unresolved'
                    ? t('agents:humanControlReconciliationWorkspace.needsDecision')
                    : t('agents:humanControlReconciliationWorkspace.resolved')}
                </Badge>
              </div>
            </>
          ) : (
            <EmptyState
              icon={FileCode}
              title={t('agents:humanControlReconciliationWorkspace.selectConflictingFile')}
              description={t('agents:humanControlReconciliationWorkspace.chooseFileListCompare')}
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
          {t('agents:humanControlReconciliationWorkspace.discardResolution')}
        </Button>
        <Button
          variant="primary"
          disabled={busy || state.stale || unresolvedCount > 0}
          onClick={() => void apply()}
        >
          {t('agents:humanControlReconciliationWorkspace.applyResolution')}
        </Button>
      </footer>
    </section>
  )
}
