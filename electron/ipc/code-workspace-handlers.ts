import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '@shared/nexus-api'
import {
  CommandRunner,
  listDirectory,
  readWorkspaceFile,
  writeWorkspaceFile
} from '../services/code-workspace-service'

interface CommandOutput {
  runId: string
  stream: 'stdout' | 'stderr' | 'exit'
  data: string
  exitCode?: number
}

export interface CodeWorkspaceHandlerDependencies {
  assertWorkspaceRoot(projectId: string, rootPath: string): void
  sendCommandOutput(output: CommandOutput): void
  notifyCommandFailure(projectId: string, command: string, exitCode: number): void
}

/** Registers Code tab filesystem and command handlers and owns their run state. */
export function registerCodeWorkspaceHandlers({
  assertWorkspaceRoot,
  sendCommandOutput,
  notifyCommandFailure
}: CodeWorkspaceHandlerDependencies): void {
  const commandRunner = new CommandRunner()
  const cancelledRuns = new Set<string>()

  ipcMain.handle(
    IPC_CHANNELS.CODE_LIST_DIRECTORY,
    async (_event, projectId: string, rootPath: string, relativePath: string) => {
      try {
        assertWorkspaceRoot(projectId, rootPath)
        return { ok: true, value: listDirectory(rootPath, relativePath) }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.CODE_READ_FILE,
    async (_event, projectId: string, rootPath: string, relativePath: string) => {
      try {
        assertWorkspaceRoot(projectId, rootPath)
        return { ok: true, value: readWorkspaceFile(rootPath, relativePath) }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.CODE_WRITE_FILE,
    async (_event, projectId: string, rootPath: string, relativePath: string, content: string) => {
      try {
        assertWorkspaceRoot(projectId, rootPath)
        writeWorkspaceFile(rootPath, relativePath, content)
        return { ok: true, value: undefined }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.CODE_RUN_COMMAND,
    async (_event, projectId: string, rootPath: string, runId: string, command: string) => {
      try {
        assertWorkspaceRoot(projectId, rootPath)
        commandRunner.run(
          runId,
          rootPath,
          command,
          (stream, data) => sendCommandOutput({ runId, stream, data }),
          (exitCode) => {
            sendCommandOutput({ runId, stream: 'exit', data: '', exitCode })
            if (exitCode !== 0 && !cancelledRuns.delete(runId)) {
              notifyCommandFailure(projectId, command, exitCode)
            }
          }
        )
        return { ok: true, value: undefined }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.CODE_CANCEL_COMMAND, async (_event, runId: string) => {
    try {
      cancelledRuns.add(runId)
      commandRunner.cancel(runId)
      return { ok: true, value: undefined }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })
}
