import type { ProjectViewProps } from '../../navigation/view-props'
import { ListView } from '../planning/list/ListView'

/** The project's Someday tasks (N1.1a), reached from its More menu: the List with one fixed filter. */
export function SomedayTab({ ws }: ProjectViewProps) {
  return <ListView ws={ws} someday />
}
