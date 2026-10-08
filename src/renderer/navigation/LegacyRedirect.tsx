import { Navigate, useLocation } from 'react-router-dom'
import { homePath, legacyRedirect } from './paths'

/**
 * The one redirect for old paths: `/`, `/project/:id?tab=…`,
 * `/?project=&view=&item=`, the Library's `?agentPlan=&sources=` hand-off and
 * `/settings?tab=…`. Kept until P10.1.
 */
export function LegacyRedirect() {
  const location = useLocation()
  return <Navigate to={legacyRedirect(location.pathname, location.search) ?? homePath()} replace />
}
