import { useEffect, useRef, useState } from 'react'
import Editor from '@monaco-editor/react'
import '../lib/monaco-setup'
import { useMonacoTheme } from '../ui/theme/ThemeProvider'
import { defineNexusMonacoThemes } from '../lib/monaco-themes'
import { Button, EmptyState, IconButton, InlineAlert, Select, TextField } from '../ui'
import {
  ArrowLeft,
  ArrowRight,
  File,
  FileCode,
  Folder,
  House,
  Icon,
  Play,
  RefreshCw,
  SquareTerminal
} from '../ui/icons'
import type { CodeDirEntry } from '@shared/nexus-api'
import { useStickToBottom } from '../hooks/useStickToBottom'
import { HumanControlReconciliationWorkspace } from './HumanControlReconciliationWorkspace'
import './CodeWorkspace.css'

export interface CodeWorkspaceRoot {
  label: string
  path: string
}

interface CodeWorkspaceProps {
  projectId: string
  roots: CodeWorkspaceRoot[]
  selectedRoot: CodeWorkspaceRoot | undefined
  onSelectRoot: (root: CodeWorkspaceRoot) => void
  onExitReconciliation: () => void
}

const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  css: 'css',
  scss: 'scss',
  html: 'html',
  htm: 'html',
  md: 'markdown',
  mdx: 'markdown',
  py: 'python',
  go: 'go',
  rs: 'rust',
  java: 'java',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  rb: 'ruby',
  php: 'php',
  sh: 'shell',
  bash: 'shell',
  ps1: 'powershell',
  yml: 'yaml',
  yaml: 'yaml',
  sql: 'sql',
  xml: 'xml',
  toml: 'ini'
}

function languageForPath(relativePath: string): string {
  const ext = relativePath.split('.').pop()?.toLowerCase() ?? ''
  return LANGUAGE_BY_EXTENSION[ext] ?? 'plaintext'
}

/** Embedded file browser, Monaco editor, and streamed command runner for one workspace root. */
export function CodeWorkspace({
  projectId,
  roots,
  selectedRoot,
  onSelectRoot,
  onExitReconciliation
}: CodeWorkspaceProps) {
  const monacoTheme = useMonacoTheme()
  const [currentPath, setCurrentPathState] = useState('')
  const [pathHistory, setPathHistory] = useState<string[]>([''])
  const [historyIndex, setHistoryIndex] = useState(0)
  const [entries, setEntries] = useState<CodeDirEntry[]>([])
  const [browseError, setBrowseError] = useState<string | null>(null)
  const [refreshToken, setRefreshToken] = useState(0)
  const [selectedFile, setSelectedFile] = useState<string | null>(null)
  const [fileContent, setFileContent] = useState('')
  const [originalContent, setOriginalContent] = useState('')
  const [fileError, setFileError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const [command, setCommand] = useState('')
  const [commandOutput, setCommandOutput] = useState('')
  const [running, setRunning] = useState(false)
  const runIdRef = useRef<string | null>(null)
  const {
    ref: outputRef,
    onScroll: onOutputScroll,
    scrollToBottom: followOutput
  } = useStickToBottom<HTMLPreElement>(commandOutput)

  const rootPath = selectedRoot?.path

  useEffect(() => {
    setCurrentPathState('')
    setPathHistory([''])
    setHistoryIndex(0)
    setSelectedFile(null)
    setFileContent('')
    setOriginalContent('')
    setFileError(null)
  }, [rootPath])

  useEffect(() => {
    if (!rootPath) return
    let active = true
    setBrowseError(null)
    window.nexusAPI.listCodeDirectory(projectId, rootPath, currentPath).then((result) => {
      if (!active) return
      if (result.ok) setEntries(result.value)
      else setBrowseError(result.error)
    })
    return () => {
      active = false
    }
  }, [projectId, rootPath, currentPath, refreshToken])

  /** Navigate to a path, pushing it onto history (truncating any forward entries). */
  const navigateTo = (path: string) => {
    if (path === currentPath) return
    setCurrentPathState(path)
    setPathHistory((prev) => [...prev.slice(0, historyIndex + 1), path])
    setHistoryIndex((prev) => prev + 1)
  }

  const goBack = () => {
    if (historyIndex === 0) return
    const nextIndex = historyIndex - 1
    setHistoryIndex(nextIndex)
    setCurrentPathState(pathHistory[nextIndex])
  }

  const goForward = () => {
    if (historyIndex >= pathHistory.length - 1) return
    const nextIndex = historyIndex + 1
    setHistoryIndex(nextIndex)
    setCurrentPathState(pathHistory[nextIndex])
  }

  const refresh = () => setRefreshToken((prev) => prev + 1)

  useEffect(
    () =>
      window.nexusAPI.onCodeCommandOutput((event) => {
        if (event.runId !== runIdRef.current) return
        if (event.stream === 'exit') {
          setCommandOutput((prev) => prev + `\n[exited with code ${event.exitCode}]\n`)
          setRunning(false)
          runIdRef.current = null
        } else {
          setCommandOutput((prev) => prev + event.data)
        }
      }),
    []
  )

  const openFile = async (relativePath: string) => {
    if (!rootPath) return
    setFileError(null)
    const result = await window.nexusAPI.readCodeFile(projectId, rootPath, relativePath)
    if (!result.ok) {
      setFileError(result.error)
      return
    }
    setSelectedFile(relativePath)
    setFileContent(result.value)
    setOriginalContent(result.value)
  }

  const saveFile = async () => {
    if (!rootPath || !selectedFile) return
    setSaving(true)
    setFileError(null)
    try {
      const result = await window.nexusAPI.writeCodeFile(
        projectId,
        rootPath,
        selectedFile,
        fileContent
      )
      if (!result.ok) {
        setFileError(result.error)
        return
      }
      if (selectedRoot?.label === 'Human/control reconciliation') {
        const marked = await window.nexusAPI.markHumanControlConflictResolved(
          projectId,
          selectedFile
        )
        if (!marked.ok) {
          setFileError(marked.error)
          return
        }
      }
      setOriginalContent(fileContent)
    } finally {
      setSaving(false)
    }
  }

  const runCommand = async () => {
    if (!rootPath || !command.trim() || running) return
    const runId = crypto.randomUUID()
    runIdRef.current = runId
    setRunning(true)
    followOutput()
    setCommandOutput((prev) => (prev ? prev + `\n$ ${command}\n` : `$ ${command}\n`))
    const result = await window.nexusAPI.runCodeCommand(projectId, rootPath, runId, command)
    if (!result.ok) {
      setCommandOutput((prev) => prev + `${result.error}\n`)
      setRunning(false)
      runIdRef.current = null
    }
  }

  const cancelCommand = async () => {
    if (!runIdRef.current) return
    await window.nexusAPI.cancelCodeCommand(runIdRef.current)
  }

  const dirty = fileContent !== originalContent

  const reconciling = selectedRoot?.label === 'Human/control reconciliation'
  const segments = currentPath.split('/').filter(Boolean)

  return (
    <div className="code-workspace">
      <div className="code-workspace__toolbar">
        <Select
          label="Code workspace root"
          hideLabel
          size="sm"
          value={rootPath ?? ''}
          onChange={(event) => {
            const next = roots.find((r) => r.path === event.target.value)
            if (next) onSelectRoot(next)
          }}
          options={roots.map((root) => ({ value: root.path, label: root.label }))}
        />
        {!reconciling && (
          <>
            <IconButton
              size="sm"
              icon={ArrowLeft}
              label="Back"
              onClick={goBack}
              disabled={historyIndex === 0}
            />
            <IconButton
              size="sm"
              icon={ArrowRight}
              label="Forward"
              onClick={goForward}
              disabled={historyIndex >= pathHistory.length - 1}
            />
            <IconButton
              size="sm"
              icon={House}
              label="Go to top-level directory"
              onClick={() => navigateTo('')}
              disabled={!rootPath}
            />
            <IconButton
              size="sm"
              icon={RefreshCw}
              label="Refresh"
              onClick={refresh}
              disabled={!rootPath}
            />
            <nav className="code-workspace__breadcrumb" aria-label="Folder path">
              <button type="button" onClick={() => navigateTo('')} disabled={!currentPath}>
                {selectedRoot?.label ?? 'root'}
              </button>
              {segments.map((segment, index) => {
                const path = segments.slice(0, index + 1).join('/')
                return (
                  <span key={path}>
                    <span aria-hidden="true">/</span>
                    <button
                      type="button"
                      onClick={() => navigateTo(path)}
                      aria-current={index === segments.length - 1 ? 'location' : undefined}
                    >
                      {segment}
                    </button>
                  </span>
                )
              })}
            </nav>
          </>
        )}
      </div>

      {reconciling ? (
        <HumanControlReconciliationWorkspace
          projectId={projectId}
          onComplete={onExitReconciliation}
        />
      ) : !rootPath ? (
        <EmptyState
          icon={Folder}
          title="No folder to show"
          description="Files shows the folder linked to this project. Link one in the project's settings to browse and edit its files here."
        />
      ) : (
        <>
          <div className="code-workspace__body">
            <nav className="code-workspace__tree" aria-label="Workspace files">
              {browseError && <InlineAlert tone="warning">{browseError}</InlineAlert>}
              <ul>
                {entries.map((entry) => (
                  <li key={entry.relativePath}>
                    <button
                      type="button"
                      className="code-workspace__entry"
                      aria-current={selectedFile === entry.relativePath ? 'true' : undefined}
                      onClick={() =>
                        entry.isDirectory
                          ? navigateTo(entry.relativePath)
                          : openFile(entry.relativePath)
                      }
                    >
                      <Icon
                        icon={entry.isDirectory ? Folder : codeLike(entry.name) ? FileCode : File}
                        className={entry.isDirectory ? 'code-workspace__folder-icon' : undefined}
                      />
                      <span>{entry.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {!entries.length && !browseError && (
                <p className="code-workspace__muted">Empty directory.</p>
              )}
            </nav>
            <section className="code-workspace__editor" aria-label="Editor">
              {selectedFile ? (
                <>
                  <header className="code-workspace__editor-header">
                    <span title={selectedFile}>
                      {selectedFile}
                      {dirty && <span className="code-workspace__dirty"> • unsaved</span>}
                    </span>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!dirty || saving}
                      loading={saving}
                      onClick={() => void saveFile()}
                    >
                      {saving ? 'Saving…' : 'Save'}
                    </Button>
                  </header>
                  {fileError && <InlineAlert tone="danger">{fileError}</InlineAlert>}
                  <div className="code-workspace__monaco">
                    <Editor
                      height="100%"
                      language={languageForPath(selectedFile)}
                      value={fileContent}
                      onChange={(value) => setFileContent(value ?? '')}
                      beforeMount={defineNexusMonacoThemes}
                      theme={monacoTheme}
                      options={{
                        minimap: { enabled: true },
                        fontSize: 13,
                        automaticLayout: true
                      }}
                    />
                  </div>
                </>
              ) : (
                <EmptyState
                  icon={FileCode}
                  title="Select a file to edit it"
                  description="Choose a file in the list on the left. It opens here, and saving writes it back to your folder."
                />
              )}
            </section>
          </div>

          <section className="code-workspace__runner" aria-label="Command runner">
            <form
              onSubmit={(event) => {
                event.preventDefault()
                void runCommand()
              }}
            >
              <TextField
                label="Command"
                hideLabel
                prefix={<Icon icon={SquareTerminal} />}
                value={command}
                onChange={(event) => setCommand(event.target.value)}
                placeholder={`Run a command in ${selectedRoot?.label ?? ''}`}
                disabled={running}
                className="code-workspace__command"
              />
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                icon={Play}
                disabled={running || !command.trim()}
              >
                {running ? 'Running…' : 'Run'}
              </Button>
              {running && (
                <Button variant="ghost" size="sm" onClick={() => void cancelCommand()}>
                  Cancel
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setCommandOutput('')}
                disabled={!commandOutput}
              >
                Clear
              </Button>
            </form>
            <pre ref={outputRef} onScroll={onOutputScroll} className="code-workspace__output">
              {commandOutput || 'Output streams here — not an interactive shell.'}
            </pre>
          </section>
        </>
      )}
    </div>
  )
}

const CODE_EXTENSIONS = new Set(Object.keys(LANGUAGE_BY_EXTENSION).filter((ext) => ext !== 'md'))

function codeLike(name: string): boolean {
  return CODE_EXTENSIONS.has(name.split('.').pop()?.toLowerCase() ?? '')
}
