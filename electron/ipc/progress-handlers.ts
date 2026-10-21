import { IPC_CHANNELS } from '@shared/ostler-api'
import type { HomeProgressQuery, YearInReviewQuery } from '@shared/ostler-api'
import type { ProgressService } from '../services/progress-service'
import { handleIpc } from './handle-ipc'

export interface ProgressHandlerDependencies {
  progressService: ProgressService
}

/** Progress and your year (N3.6): read only; the service validates every field. */
export function registerProgressHandlers({ progressService }: ProgressHandlerDependencies): void {
  handleIpc(IPC_CHANNELS.GET_HOME_PROGRESS, async (_event, query: HomeProgressQuery) =>
    progressService.home(query)
  )
  handleIpc(IPC_CHANNELS.GET_YEAR_IN_REVIEW, async (_event, query: YearInReviewQuery) =>
    progressService.year(query)
  )
}
