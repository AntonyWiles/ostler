import { useRef, useState } from 'react'
import { INTERFACE_LEVELS, nextLevel, type InterfaceLevel } from '@shared/interface-level'
import { useInterfaceLevel } from '../navigation/interface-level'
import { useOptionalHelp } from '../help/HelpProvider'
import {
  Button,
  Icon,
  InlineAlert,
  Popover,
  Radio,
  RadioGroup,
  Tooltip,
  type MenuItem
} from '../ui'
import { Grid2x2, Grid3x3, Square, type LucideIcon } from '../ui/icons'
import { t } from '@shared/i18n'
import { HiddenFieldsNote } from './HiddenFieldsNote'
import './InterfaceLevelSwitch.css'

/**
 * How much to show: the one switch, wherever it appears (the sidebar, Settings
 * › General). One neutral icon per level, more squares for more, always with
 * its name: never colour alone, and nothing about Everything looks alarming.
 */
export const LEVEL_ICONS: Record<InterfaceLevel, LucideIcon> = {
  essentials: Square,
  standard: Grid2x2,
  everything: Grid3x3
}

export function levelName(level: InterfaceLevel): string {
  return t(`navigation:interfaceLevel.levels.${level}.name`)
}

export function levelDescription(level: InterfaceLevel): string {
  return t(`navigation:interfaceLevel.levels.${level}.description`)
}

/** The three choices, each with what it shows. Changing one applies at once. */
export function InterfaceLevelChoices({
  name,
  legend,
  onChanged
}: {
  /** Unique per place it is shown, so two groups never share radios. */
  name: string
  legend?: string
  onChanged?: (level: InterfaceLevel) => void
}) {
  const { level, setLevel } = useInterfaceLevel()
  return (
    <RadioGroup
      legend={legend ?? t('navigation:interfaceLevel.legend')}
      className="interface-level-choices"
    >
      {INTERFACE_LEVELS.map((choice) => (
        <Radio
          key={choice}
          name={`interface-level-${name}`}
          value={choice}
          checked={level === choice}
          label={
            <span className="interface-level-choice">
              <Icon icon={LEVEL_ICONS[choice]} />
              {levelName(choice)}
            </span>
          }
          hint={levelDescription(choice)}
          onChange={() => {
            void setLevel(choice)
            onChanged?.(choice)
          }}
        />
      ))}
      <p className="interface-level-note">{t('navigation:interfaceLevel.nothingIsDeleted')}</p>
    </RadioGroup>
  )
}

/**
 * The switch at the bottom of the sidebar: "Showing: Essentials", which opens
 * the three choices. In the collapsed sidebar it is the level's icon with a
 * tooltip.
 */
export function SidebarLevelSwitch({ collapsed }: { collapsed: boolean }) {
  const { level } = useInterfaceLevel()
  const help = useOptionalHelp()
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement | null>(null)
  const label = t('navigation:interfaceLevel.showing', { level: levelName(level) })
  return (
    <>
      <Tooltip content={collapsed ? label : null} placement="right-start">
        <button
          ref={anchor}
          type="button"
          className="nexus-sidebar-link nexus-sidebar-level"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={collapsed ? label : undefined}
          onClick={() => setOpen((current) => !current)}
        >
          <Icon icon={LEVEL_ICONS[level]} />
          {!collapsed && (
            <span className="nexus-sidebar-label">
              <span className="nexus-sidebar-level-prefix">
                {t('navigation:interfaceLevel.showingPrefix')}
              </span>{' '}
              {levelName(level)}
            </span>
          )}
        </button>
      </Tooltip>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchor}
        label={t('navigation:interfaceLevel.legend')}
        placement="top-start"
        className="interface-level-popover"
      >
        <InterfaceLevelChoices name="sidebar" />
        {help && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setOpen(false)
              help.openGuide('how-much-to-show')
            }}
          >
            {t('navigation:interfaceLevel.aboutLevels')}
          </Button>
        )}
      </Popover>
    </>
  )
}

/**
 * The last entry of a menu the level has shortened: "More in Standard…",
 * which shows the next level up. Null at Everything.
 */
export function useMoreAtNextLevel(): MenuItem | null {
  const { level, setLevel } = useInterfaceLevel()
  const next = nextLevel(level)
  if (!next) return null
  return {
    label: t('navigation:interfaceLevel.moreAt', { level: levelName(next) }),
    icon: LEVEL_ICONS[next],
    hint: levelDescription(next),
    onSelect: () => void setLevel(next)
  }
}

/**
 * A quiet line under a form the level has shortened: the task drawer's empty
 * fields, or the settings a project does not use yet. What is left out is one
 * click away. Nothing at Everything. Reads like the drawer's note for a task
 * type, through the same `HiddenFieldsNote`.
 */
export function HiddenAtLevelNote({ what }: { what: 'fields' | 'settings' }) {
  const { level, setLevel } = useInterfaceLevel()
  const next = nextLevel(level)
  if (!next) return null
  return (
    <HiddenFieldsNote
      icon={<Icon icon={LEVEL_ICONS[level]} />}
      message={t(
        what === 'fields'
          ? 'navigation:interfaceLevel.emptyFieldsHidden'
          : 'navigation:interfaceLevel.unusedSettingsHidden',
        { level: levelName(level) }
      )}
      action={t('navigation:interfaceLevel.showLevel', { level: levelName(next) })}
      onAction={() => void setLevel(next)}
    />
  )
}

/**
 * On a view or settings section the level hides, opened from a link, search
 * or a pin: it opens, and says where it lives, with the level one click away.
 */
export function HiddenAtLevelNotice({ name, level }: { name: string; level: InterfaceLevel }) {
  const { setLevel } = useInterfaceLevel()
  return (
    <InlineAlert
      tone="info"
      title={t('navigation:interfaceLevel.hiddenView', { name, level: levelName(level) })}
      action={{
        label: t('navigation:interfaceLevel.showLevel', { level: levelName(level) }),
        onClick: () => void setLevel(level)
      }}
    >
      {t('navigation:interfaceLevel.hiddenViewBody', { level: levelName(level) })}
    </InlineAlert>
  )
}
