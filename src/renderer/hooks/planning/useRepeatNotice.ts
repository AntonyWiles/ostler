import type { PlanningWorkItem } from '@shared/nexus-api'
import { useToast } from '../../ui'

/**
 * After a task reached Done (P5.6): a repeating one has a new occurrence, so
 * the project's tasks are read again and a toast says so. If the next one
 * could not be made, the task is still done and the toast says why.
 */
export function useRepeatNotice(loadPlanning: () => Promise<unknown>) {
  const { toast } = useToast()
  return (item: PlanningWorkItem) => {
    if (item.repeatError) {
      toast({ title: `“${item.title}” is done`, body: item.repeatError, tone: 'danger' })
    } else if (item.repeatedAs) {
      toast({
        title: 'Next occurrence added',
        body: `“${item.title}” repeats, so the next one is on the Board.`
      })
      void loadPlanning()
    }
  }
}
