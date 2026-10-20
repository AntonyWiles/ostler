import { useEffect, useRef, useState } from 'react'
import { BRAND } from '@shared/brand'
import { TITLE_BAR_HEIGHT } from '@shared/nexus-api'
import markUrl from '../../../build/icons/mark.svg?url'
import { IconButton } from '../ui'
import { AppMenu } from '../ui/icons'
import type { WhereAmI } from './useWhereAmI'
import './TitleBar.css'
import { t } from '@shared/i18n'
import { ProjectMark } from '../components/ProjectMark'

/**
 * Whether this window draws its own title bar (Settings › General: "Use the
 * standard Windows title bar" off). Read once: the setting applies when the
 * window opens.
 */
export function useCustomTitleBar(): boolean {
  const [custom, setCustom] = useState(false)
  useEffect(() => {
    let cancelled = false
    void window.nexusAPI
      .getWindowChrome?.()
      .then((result) => {
        if (!cancelled && result?.ok) setCustom(result.value.customTitleBar)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])
  return custom
}

/**
 * Marks the window's top strip as chrome while a title bar is shown: every
 * overlay (backdrops, menus, tooltips, tips) starts below `--title-bar-height`,
 * because Windows draws its own buttons over the strip's right end and nothing
 * the page paints can go over them or dim them.
 */
export function useReserveTitleBar(): void {
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--title-bar-height', `${TITLE_BAR_HEIGHT}px`)
    return () => {
      root.style.removeProperty('--title-bar-height')
    }
  }, [])
}

/**
 * The window's top strip with Windows' own buttons drawn over its right end
 * (P8.2, `titleBarOverlay`): the app icon, a menu button that pops up the
 * application menu, and where the person is. The strip drags the window;
 * the button does not.
 */
export function TitleBar({ where, menu = true }: { where: WhereAmI; menu?: boolean }) {
  const menuButton = useRef<HTMLButtonElement>(null)
  useReserveTitleBar()
  const openMenu = () => {
    const box = menuButton.current?.getBoundingClientRect()
    if (!box) return
    void window.nexusAPI.popupAppMenu({ x: box.left, y: box.bottom })
  }
  const place = [where.project?.name, where.label].filter(Boolean).join(' › ')
  return (
    <header className="nexus-titlebar">
      <img className="nexus-titlebar-icon" src={markUrl} alt="" draggable={false} />
      {menu && (
        <IconButton
          ref={menuButton}
          className="nexus-titlebar-menu"
          icon={AppMenu}
          label={t('navigation:titleBar.menu')}
          size="sm"
          aria-haspopup="menu"
          onClick={openMenu}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              openMenu()
            }
          }}
        />
      )}
      <p className="nexus-titlebar-title">
        {place ? (
          <>
            {where.project?.icon && <ProjectMark project={where.project} />}
            <span className="nexus-titlebar-place">{place}</span>
            <span className="nexus-titlebar-app"> · {BRAND.name}</span>
          </>
        ) : (
          BRAND.name
        )}
      </p>
    </header>
  )
}
