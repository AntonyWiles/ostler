import { IPC_CHANNELS } from '@shared/ostler-api'
import type {
  CreatePinInput,
  ListPinsQuery,
  MovePinInput,
  Pin,
  SetPinCountdownInput
} from '@shared/ostler-api'
import type { PlanningService } from '../services/planning-service'
import { handleIpc } from './handle-ipc'

/**
 * Pins (N5.2a): the sidebar's Pinned section and each Overview's shortcuts.
 * The pin service checks every id it is given: the place, the kind, that the
 * target exists in a project Ostler knows, and the sidebar's limit.
 */
export function registerPinHandlers({
  planningService
}: {
  planningService: PlanningService
}): void {
  const pins = planningService.pins
  handleIpc(IPC_CHANNELS.LIST_PINS, async (_event, query: ListPinsQuery) => pins.list(query))
  handleIpc(IPC_CHANNELS.CREATE_PIN, async (_event, input: CreatePinInput) => pins.create(input))
  handleIpc(IPC_CHANNELS.DELETE_PIN, async (_event, pinId: string) => pins.delete(pinId))
  handleIpc(IPC_CHANNELS.RESTORE_PIN, async (_event, pin: Pin) => pins.restore(pin))
  handleIpc(IPC_CHANNELS.MOVE_PIN, async (_event, pinId: string, input: MovePinInput) =>
    pins.move(pinId, input)
  )
  // Countdowns (N5.2b): the pin service checks the kind, the date and the limit of three.
  handleIpc(
    IPC_CHANNELS.SET_PIN_COUNTDOWN,
    async (_event, pinId: string, input: SetPinCountdownInput) => pins.setCountdown(pinId, input)
  )
  handleIpc(IPC_CHANNELS.LIST_COUNTDOWNS, async () => pins.countdowns())
}
