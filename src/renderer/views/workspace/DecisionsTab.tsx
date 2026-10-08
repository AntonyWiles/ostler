import type { ProjectViewProps } from '../../navigation/view-props'
import { DecisionsPanel } from '../planning/DecisionsPanel'

/** The project's decision log. */
export function DecisionsTab({ ws }: ProjectViewProps) {
  return <DecisionsPanel ws={ws} />
}
