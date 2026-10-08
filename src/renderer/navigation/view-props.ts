import type { RendererProject } from '@shared/nexus-api'
import type { PlanningWorkspace } from '../hooks/usePlanningWorkspace'
import type { ViewContext } from './registry'

/** What every project view receives from the workspace. */
export interface ProjectViewProps {
  project: RendererProject
  /** The project's planning workspace, shared by every view and dialog. */
  ws: PlanningWorkspace
  features: ViewContext
  /** AI task suggestions; the review dialog belongs to the workspace. */
  suggestTasks: { busy: boolean; start: () => void }
}
