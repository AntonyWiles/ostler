import { useEffect, useRef, useState } from 'react'
import Editor from '@monaco-editor/react'
import '../lib/monaco-setup'
import { useMonacoTheme } from '../ui/theme/ThemeProvider'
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

  return (
    <div className="nexus-code-workspace">
      <div className="nexus-code-toolbar">
        <select
          aria-label="Code workspace root"
          value={rootPath ?? ''}
          onChange={(event) => {
            const next = roots.find((r) => r.path === event.target.value)
            if (next) onSelectRoot(next)
          }}
        >
          {roots.map((root) => (
            <option key={root.path} value={root.path}>
              {root.label}
            </option>
          ))}
        </select>
      </div>

      {selectedRoot?.label === 'Human/control reconciliation' ? (
        <HumanControlReconciliationWorkspace
          projectId={projectId}
          onComplete={onExitReconciliation}
        />
      ) : (
        <>
          <div className="nexus-code-navbar">
            <button
              type="button"
              title="Back"
              aria-label="Back"
              onClick={goBack}
              disabled={historyIndex === 0}
            >
              ←
            </button>
            <button
              type="button"
              title="Forward"
              aria-label="Forward"
              onClick={goForward}
              disabled={historyIndex >= pathHistory.length - 1}
            >
              →
            </button>
            <button
              type="button"
              title="Go to top-level directory"
              aria-label="Go to top-level directory"
              onClick={() => navigateTo('')}
              disabled={!rootPath}
            >
              ⌂
            </button>
            <button
              type="button"
              title="Refresh"
              aria-label="Refresh"
              onClick={refresh}
              disabled={!rootPath}
            >
              ⟳
            </button>
            <div className="nexus-code-breadcrumb">
              <button type="button" onClick={() => navigateTo('')} disabled={!currentPath}>
                {selectedRoot?.label ?? 'root'}
              </button>
              {currentPath
                .split('/')
                .filter(Boolean)
                .map((segment, index, segments) => {
                  const path = segments.slice(0, index + 1).join('/')
                  return (
                    <span key={path}>
                      {' / '}
                      <button type="button" onClick={() => navigateTo(path)}>
                        {segment}
                      </button>
                    </span>
                  )
                })}
            </div>
          </div>

          {!rootPath ? (
            <p className="nexus-code-empty">No workspace selected.</p>
          ) : (
            <>
              <div className="nexus-code-body">
                <nav className="nexus-code-tree" aria-label="Workspace files">
                  {browseError && <p className="nexus-code-browse-notice">{browseError}</p>}
                  {entries.map((entry) => (
                    <button
                      key={entry.relativePath}
                      type="button"
                      className={selectedFile === entry.relativePath ? 'active' : ''}
                      onClick={() =>
                        entry.isDirectory
                          ? navigateTo(entry.relativePath)
                          : openFile(entry.relativePath)
                      }
                    >
                      {entry.isDirectory ? '📁 ' : '📄 '}
                      {entry.name}
                    </button>
                  ))}
                  {!entries.length && !browseError && <p>Empty directory.</p>}
                </nav>
                <section className="nexus-code-editor">
                  {selectedFile ? (
                    <>
                      <header>
                        <span title={selectedFile}>
                          {selectedFile}
                          {dirty ? ' •' : ''}
                        </span>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={!dirty || saving}
                          onClick={() => void saveFile()}
                        >
                          {saving ? 'Saving…' : 'Save'}
                        </button>
                      </header>
                      {fileError && <p className="nexus-project-tasks-error">{fileError}</p>}
                      <Editor
                        height="100%"
                        language={languageForPath(selectedFile)}
                        value={fileContent}
                        onChange={(value) => setFileContent(value ?? '')}
                        theme={monacoTheme}
                        options={{
                          minimap: { enabled: true },
                          fontSize: 13,
                          automaticLayout: true
                        }}
                      />
                    </>
                  ) : (
                    <p className="nexus-code-empty">Select a file to edit it.</p>
                  )}
                </section>
              </div>

              <div className="nexus-code-runner">
                <form
                  onSubmit={(event) => {
                    event.preventDefault()
                    void runCommand()
                  }}
                >
                  <input
                    value={command}
                    onChange={(event) => setCommand(event.target.value)}
                    placeholder={`Run a command in ${selectedRoot?.label ?? ''}`}
                    disabled={running}
                  />
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    disabled={running || !command.trim()}
                  >
                    {running ? 'Running…' : 'Run'}
                  </button>
                  {running && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void cancelCommand()}
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setCommandOutput('')}
                    disabled={!commandOutput}
                  >
                    Clear
                  </button>
                </form>
                <pre ref={outputRef} onScroll={onOutputScroll} className="nexus-code-output">
                  {commandOutput || 'Output streams here — not an interactive shell.'}
                </pre>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
