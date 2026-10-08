import { useOptionalHelp } from '../../help/HelpProvider'
import { shortcut } from '../../navigation/shortcuts'
import { Menu, Tooltip } from '../../ui'
import { BookOpen, Bug, CircleHelp, Copy, Gift, Icon, Info, Keyboard } from '../../ui/icons'

/**
 * The Help button at the bottom of the sidebar (P8.1): the user guide, the
 * shortcut overlay, What's new, Report a problem, Copy diagnostics and About.
 */
export function HelpMenu({ collapsed }: { collapsed: boolean }) {
  const help = useOptionalHelp()
  // Outside the app shell (a component rendered on its own) there is no Help.
  if (!help) return null
  return (
    <Menu
      label="Help"
      placement="top-start"
      items={[
        { label: 'User guide', icon: BookOpen, onSelect: () => help.openGuide() },
        {
          label: 'Keyboard shortcuts',
          icon: Keyboard,
          shortcut: shortcut('shortcut-help').keys,
          onSelect: help.showShortcuts
        },
        { label: "What's new", icon: Gift, onSelect: help.showWhatsNew },
        { type: 'separator' },
        {
          label: 'Report a problem…',
          icon: Bug,
          hint: 'Opens the issue page in your browser and copies diagnostics for you to paste if you want to',
          onSelect: () => void help.reportProblem()
        },
        { label: 'Copy diagnostics', icon: Copy, onSelect: () => void help.copyDiagnostics() },
        { type: 'separator' },
        { label: 'About', icon: Info, onSelect: help.openAbout }
      ]}
      renderTrigger={(trigger) => (
        <Tooltip content={collapsed ? 'Help' : null} placement="right-start">
          <button
            {...trigger}
            type="button"
            className="nexus-sidebar-link nexus-sidebar-help"
            aria-label={collapsed ? 'Help' : undefined}
          >
            <Icon icon={CircleHelp} />
            {!collapsed && <span className="nexus-sidebar-label">Help</span>}
          </button>
        </Tooltip>
      )}
    />
  )
}
