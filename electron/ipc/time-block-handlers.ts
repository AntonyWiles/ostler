import { IPC_CHANNELS } from '@shared/ostler-api'
import type {
  BlockMovePlan,
  CreateTimeBlockInput,
  FillDayPlan,
  TimeBlock,
  TimeBlocksQuery,
  UpdateTimeBlockInput
} from '@shared/ostler-api'
import type { BlockMoveService } from '../services/block-move-service'
import type { TimeBlockService } from '../services/time-block-service'
import { handleIpc } from './handle-ipc'

export interface TimeBlockHandlerDependencies {
  timeBlockService: TimeBlockService
  blockMoveService: BlockMoveService
  /** Home's My day shows today's blocks. */
  notifyHomeChanged(): void
}

/**
 * Time blocks (N3.4a). The service checks every id, date and time and that
 * the task's project is enabled, the same as for the automation API; each
 * change marks the task's project changed, so its views refresh.
 */
export function registerTimeBlockHandlers({
  timeBlockService,
  blockMoveService,
  notifyHomeChanged
}: TimeBlockHandlerDependencies): void {
  const mutating = <TArgs extends unknown[], TResult>(
    channel: string,
    handler: (...args: TArgs) => TResult
  ) =>
    handleIpc(channel, async (_event, ...args: TArgs) => {
      const result = handler(...args)
      notifyHomeChanged()
      return result
    })

  handleIpc(IPC_CHANNELS.GET_TIME_BLOCKS, async (_event, query: TimeBlocksQuery) =>
    timeBlockService.list(query)
  )
  mutating(IPC_CHANNELS.CREATE_TIME_BLOCK, (input: CreateTimeBlockInput) =>
    timeBlockService.create(input)
  )
  mutating(IPC_CHANNELS.UPDATE_TIME_BLOCK, (blockId: string, updates: UpdateTimeBlockInput) =>
    timeBlockService.update(blockId, updates)
  )
  mutating(IPC_CHANNELS.REMOVE_TIME_BLOCK, (blockId: string) => timeBlockService.remove(blockId))
  mutating(IPC_CHANNELS.RESTORE_TIME_BLOCK, (block: TimeBlock) => timeBlockService.restore(block))
  mutating(IPC_CHANNELS.REMOVE_TIME_BLOCKS, (blockIds: string[]) =>
    timeBlockService.removeMany(blockIds)
  )
  // Blocks that move (N3.4b): previews change nothing; each apply is the person's click.
  handleIpc(IPC_CHANNELS.PREVIEW_BLOCK_MOVES, async (_event, blockIds: string[]) =>
    blockMoveService.planMoves(blockIds)
  )
  mutating(IPC_CHANNELS.APPLY_BLOCK_MOVES, (plan: BlockMovePlan) =>
    blockMoveService.applyMoves(plan)
  )
  handleIpc(IPC_CHANNELS.PREVIEW_FILL_DAY, async (_event, date: string) =>
    blockMoveService.planFill(date)
  )
  mutating(IPC_CHANNELS.APPLY_FILL_DAY, (plan: FillDayPlan) => blockMoveService.applyFill(plan))
}
