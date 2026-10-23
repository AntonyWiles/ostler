import { useEffect, useState } from 'react'
import { matchPath, useInRouterContext, useLocation } from 'react-router-dom'
import type { ShareStatus } from '@shared/ostler-api'
import { t } from '@shared/i18n'
import { Icon, RefreshCw, TriangleAlert, Users } from '../ui/icons'

const STATUS_ICON = {
  'up-to-date': Users,
  'catching-up': RefreshCw,
  'cannot-reach-folder': TriangleAlert,
  problems: TriangleAlert
} as const

/**
 * The status bar's word on the open project's sharing (S9d): nothing for a
 * project that isn't shared; otherwise whether it is up to date with the
 * shared folder. Project settings › Sharing has the detail.
 */
export function StatusBarSharing() {
  return useInRouterContext() ? <OpenProjectSharing /> : null
}

function OpenProjectSharing() {
  const location = useLocation()
  const projectId = matchPath('/projects/:projectId/*', location.pathname)?.params.projectId ?? null
  const [status, setStatus] = useState<ShareStatus | null>(null)

  useEffect(() => {
    setStatus(null)
    if (!projectId) return
    let cancelled = false
    const load = async () => {
      const result = await window.ostlerAPI.getShareState(projectId)
      if (!cancelled) setStatus(result.ok ? (result.value?.status ?? null) : null)
    }
    void load()
    const unsubscribe = window.ostlerAPI.onProjectStateChange((update) => {
      if (update.field === 'sharing' && update.projectId === projectId) void load()
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [projectId])

  if (!status) return null
  return (
    <span className="statusbar-item" title={t('navigation:statusBar.sharingDetail')}>
      <Icon icon={STATUS_ICON[status]} />
      {t(`navigation:statusBar.sharing.${status}`)}
    </span>
  )
}
