import { app, dialog, type BrowserWindow } from 'electron'
import fs from 'node:fs'
import { IPC_CHANNELS } from '@shared/ostler-api'
import type { WatchedProject } from '@shared/ostler-api'
import { t } from '@shared/i18n'
import { timeReportHashPath } from '@shared/print-route'
import { buildTimeReportCsv } from '../services/export-service'
import type { PlanningService } from '../services/planning-service'
import { pdfOf, printContents, renderPrintWindow } from '../app/print-window'
import { safeFileName } from '../app/file-names'
import { handleIpc } from './handle-ipc'

/**
 * Billable time (N6.4): the rate and default, the Time report with its CSV
 * and print, and billings. Every read and write goes through
 * `planningService.billing`, the service the automation API uses; the
 * project must be one Ostler knows.
 */
export function registerBillingHandlers({
  planningService,
  getProject,
  getMainWindow
}: {
  planningService: PlanningService
  getProject(projectId: string): WatchedProject
  getMainWindow(): BrowserWindow | null
}): void {
  const billing = planningService.billing
  const id = (projectId: string) => getProject(projectId).id

  const saveTo = async (title: string, defaultName: string, filters: Electron.FileFilter[]) => {
    const window = getMainWindow()
    const options = { title, defaultPath: defaultName, filters }
    const choice = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options)
    return choice.canceled || !choice.filePath ? null : choice.filePath
  }

  handleIpc(IPC_CHANNELS.GET_BILLING_SETTINGS, (_event, projectId: string) =>
    billing.getSettings(id(projectId))
  )
  handleIpc(IPC_CHANNELS.SET_BILLING_SETTINGS, (_event, projectId: string, input: unknown) =>
    billing.setSettings(id(projectId), input)
  )
  handleIpc(IPC_CHANNELS.GET_TIME_REPORT, (_event, projectId: string, from: string, to: string) =>
    billing.report(id(projectId), from, to)
  )
  handleIpc(IPC_CHANNELS.MARK_BILLED, (_event, projectId: string, range: unknown) =>
    billing.markBilled(id(projectId), range)
  )
  handleIpc(IPC_CHANNELS.UNMARK_BILLING, (_event, projectId: string, billingId: string) =>
    billing.unmark(id(projectId), billingId)
  )
  handleIpc(IPC_CHANNELS.RESTORE_BILLING, (_event, projectId: string, unmarked: unknown) =>
    billing.restore(id(projectId), unmarked)
  )
  handleIpc(
    IPC_CHANNELS.EXPORT_TIME_REPORT_CSV,
    async (_event, projectId: string, from: string, to: string) => {
      const project = getProject(projectId)
      const { text } = buildTimeReportCsv(planningService, project.id, from, to)
      const chosen = await saveTo(
        t('errors:billing.exportTitle'),
        `${safeFileName(t('errors:billing.exportFileName', { project: project.name, from, to }))}.csv`,
        [{ name: 'CSV (comma separated)', extensions: ['csv'] }]
      )
      if (!chosen) return null
      const filePath = /\.csv$/i.test(chosen) ? chosen : `${chosen}.csv`
      fs.writeFileSync(filePath, text, 'utf8')
      return filePath
    }
  )
  handleIpc(
    IPC_CHANNELS.PRINT_TIME_REPORT,
    async (
      _event,
      request: { projectId: string; from: string; to: string; output: 'printer' | 'pdf' }
    ) => {
      if (!request || (request.output !== 'pdf' && request.output !== 'printer'))
        throw new Error('Choose a printer or a PDF')
      const project = getProject(String(request.projectId))
      // Checks the range the same way the view's report does.
      billing.report(project.id, request.from, request.to)
      const hash = timeReportHashPath({ projectId: project.id, from: request.from, to: request.to })
      if (request.output === 'printer') {
        await renderPrintWindow(hash, printContents)
        return null
      }
      const chosen = await saveTo(
        t('errors:importHandlers.savePdf'),
        `${safeFileName(
          t('errors:billing.printFileName', {
            project: project.name,
            from: request.from,
            to: request.to
          })
        )}.pdf`,
        [{ name: 'PDF', extensions: ['pdf'] }]
      )
      if (!chosen) return null
      const pdf = await renderPrintWindow(hash, (contents) => pdfOf(contents, app.getLocale()))
      fs.writeFileSync(chosen, pdf)
      return chosen
    }
  )
}
