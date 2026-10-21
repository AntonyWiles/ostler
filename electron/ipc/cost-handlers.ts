import { dialog, type BrowserWindow } from 'electron'
import fs from 'node:fs'
import { IPC_CHANNELS } from '@shared/ostler-api'
import type { WatchedProject } from '@shared/ostler-api'
import type { CostQuery } from '@shared/money'
import { t } from '@shared/i18n'
import { buildCostsCsv } from '../services/export-service'
import type { PlanningService } from '../services/planning-service'
import { safeFileName } from '../app/file-names'
import { handleIpc } from './handle-ipc'

/**
 * Budgets and costs (N6.3a), the shopping list (N6.3b) and baselines (N7.4): the desktop app reads and writes through the one
 * service the automation API uses (`planningService.costs`), which checks
 * every id; the project must be one Ostler knows.
 */
export function registerCostHandlers({
  planningService,
  getProject,
  getMainWindow
}: {
  planningService: PlanningService
  getProject(projectId: string): WatchedProject
  getMainWindow(): BrowserWindow | null
}): void {
  const costs = planningService.costs
  const id = (projectId: string) => getProject(projectId).id

  handleIpc(IPC_CHANNELS.GET_BUDGET, (_event, projectId: string) => costs.getBudget(id(projectId)))
  handleIpc(IPC_CHANNELS.SET_BUDGET, (_event, projectId: string, input: unknown) =>
    costs.setBudget(id(projectId), input)
  )
  handleIpc(IPC_CHANNELS.GET_MONEY_SUMMARY, (_event, projectId: string) =>
    costs.summary(id(projectId))
  )
  handleIpc(IPC_CHANNELS.LIST_COSTS, (_event, projectId: string, query?: CostQuery) =>
    costs.list(id(projectId), query ?? {})
  )
  handleIpc(IPC_CHANNELS.LIST_COST_CATEGORIES, (_event, projectId: string) =>
    costs.categories(id(projectId))
  )
  handleIpc(IPC_CHANNELS.CREATE_COST, (_event, projectId: string, input: unknown) =>
    costs.create(id(projectId), input)
  )
  handleIpc(IPC_CHANNELS.UPDATE_COST, (_event, projectId: string, costId: string, input: unknown) =>
    costs.update(id(projectId), costId, input)
  )
  handleIpc(
    IPC_CHANNELS.MARK_COST_PAID,
    (_event, projectId: string, costId: string, input: unknown) =>
      costs.markPaid(id(projectId), costId, input)
  )
  handleIpc(IPC_CHANNELS.DELETE_COST, (_event, projectId: string, costId: string) =>
    costs.delete(id(projectId), costId)
  )
  handleIpc(IPC_CHANNELS.RESTORE_COST, (_event, projectId: string, cost: unknown) =>
    costs.restore(id(projectId), cost)
  )
  // The shopping list (N6.3b), through the same planning connection as costs.
  const shopping = planningService.shopping
  handleIpc(IPC_CHANNELS.LIST_SHOPPING, (_event, projectId: string) => shopping.list(id(projectId)))
  handleIpc(IPC_CHANNELS.CREATE_SHOPPING_ITEM, (_event, projectId: string, input: unknown) =>
    shopping.create(id(projectId), input)
  )
  handleIpc(
    IPC_CHANNELS.UPDATE_SHOPPING_ITEM,
    (_event, projectId: string, itemId: string, input: unknown) =>
      shopping.update(id(projectId), itemId, input)
  )
  handleIpc(IPC_CHANNELS.DELETE_SHOPPING_ITEM, (_event, projectId: string, itemId: string) =>
    shopping.delete(id(projectId), itemId)
  )
  handleIpc(IPC_CHANNELS.RESTORE_SHOPPING_ITEM, (_event, projectId: string, item: unknown) =>
    shopping.restore(id(projectId), item)
  )
  handleIpc(
    IPC_CHANNELS.BUY_SHOPPING_ITEM,
    (_event, projectId: string, itemId: string, input: unknown) =>
      shopping.buy(id(projectId), itemId, input)
  )
  handleIpc(IPC_CHANNELS.UNBUY_SHOPPING_ITEM, (_event, projectId: string, itemId: string) =>
    shopping.unbuy(id(projectId), itemId)
  )
  handleIpc(
    IPC_CHANNELS.REBUY_SHOPPING_ITEM,
    (_event, projectId: string, itemId: string, cost: unknown) =>
      shopping.rebuy(id(projectId), itemId, cost)
  )
  handleIpc(IPC_CHANNELS.EXPORT_COSTS_CSV, async (_event, projectId: string, query?: CostQuery) => {
    const project = getProject(projectId)
    const { text } = buildCostsCsv(planningService, project.id, query ?? {})
    const window = getMainWindow()
    const options = {
      title: t('errors:costs.exportTitle'),
      defaultPath: `${safeFileName(t('errors:costs.exportFileName', { project: project.name }))}.csv`,
      filters: [{ name: 'CSV (comma separated)', extensions: ['csv'] }]
    }
    const choice = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options)
    if (choice.canceled || !choice.filePath) return null
    const filePath = /\.csv$/i.test(choice.filePath) ? choice.filePath : `${choice.filePath}.csv`
    fs.writeFileSync(filePath, text, 'utf8')
    return filePath
  })

  // Baselines (N7.4), through the service the automation API uses.
  const baselines = planningService.baselines
  handleIpc(IPC_CHANNELS.LIST_BASELINES, (_event, projectId: string) =>
    baselines.list(id(projectId))
  )
  handleIpc(IPC_CHANNELS.GET_BASELINE, (_event, projectId: string, baselineId: string) =>
    baselines.get(id(projectId), baselineId)
  )
  handleIpc(IPC_CHANNELS.CREATE_BASELINE, (_event, projectId: string, input: unknown) =>
    baselines.create(id(projectId), input)
  )
  handleIpc(
    IPC_CHANNELS.RENAME_BASELINE,
    (_event, projectId: string, baselineId: string, name: unknown) =>
      baselines.rename(id(projectId), baselineId, { name })
  )
  handleIpc(IPC_CHANNELS.DELETE_BASELINE, (_event, projectId: string, baselineId: string) =>
    baselines.delete(id(projectId), baselineId)
  )
  handleIpc(IPC_CHANNELS.RESTORE_BASELINE, (_event, projectId: string, baseline: unknown) =>
    baselines.restore(id(projectId), baseline)
  )
  handleIpc(IPC_CHANNELS.COMPARE_BASELINE, (_event, projectId: string, baselineId: string) =>
    baselines.compare(id(projectId), baselineId)
  )
}
