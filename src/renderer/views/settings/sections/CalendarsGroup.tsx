import { useState } from 'react'
import { MAX_CALENDAR_NAME, type ChosenCalendarFile, type OutsideCalendar } from '@shared/nexus-api'
import { PROJECT_COLORS } from '@shared/project-colors'
import { formatDateTime, formatRelativeTime } from '@shared/format'
import { t } from '@shared/i18n'
import { useShown } from '../../../navigation/interface-level'
import { useCalendars } from '../../../context/CalendarsContext'
import { Badge, Button, Dialog, TextField, useToast } from '../../../ui'
import { ProjectColorPicker } from '../../../components/ProjectColorPicker'
import { CalendarLinkDialog } from './CalendarLinkDialog'
import { SettingsGroup, useSettings } from '../settings-form'
import './CalendarsGroup.css'

/** "120 events read, 3 skipped, 2 repeats shown once". */
export function calendarCounts(
  counts: Pick<OutsideCalendar, 'readCount' | 'skippedCount' | 'shownOnceCount'>
): string {
  return [
    t('settings:calendars.read', { count: counts.readCount }),
    counts.skippedCount > 0
      ? t('settings:calendars.skipped', { count: counts.skippedCount })
      : null,
    counts.shownOnceCount > 0
      ? t('settings:calendars.shownOnce', { count: counts.shownOnceCount })
      : null
  ]
    .filter(Boolean)
    .join(', ')
}

/** A link calendar's last update: "updated 5 minutes ago", or "not updated yet". */
export function linkUpdatedText(calendar: OutsideCalendar, now = Date.now()): string {
  return calendar.fetchedAt
    ? t('settings:calendars.updated', { when: formatRelativeTime(calendar.fetchedAt, now) })
    : t('settings:calendars.neverUpdated')
}

/**
 * Settings › General › Calendars (N3.3a, decision N26): calendar files whose
 * events show read-only beside tasks in the Calendar and on Home. Add a
 * calendar file… reads an `.ics` in main and previews what it holds; then
 * the person names it and picks a colour. Each calendar can be reloaded
 * from the same file, hidden, renamed, or removed with undo. Nexus reads the
 * file only then, and never copies it.
 *
 * Subscribe to a calendar link… (N3.3b, decision N27) adds a private
 * calendar address that main fetches on its schedule. A saved link shows
 * only shortened (`linkShown`), with Refresh, Replace link, when it last
 * updated and, after a failed try, why.
 */
export function CalendarsGroup() {
  const { markSaved, setError } = useSettings()
  const { calendars, refresh } = useCalendars()
  const levelShown = useShown('settings-group:calendars', calendars.length > 0)
  const { toast, toastUndo } = useToast()
  const [file, setFile] = useState<ChosenCalendarFile | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [linkDialog, setLinkDialog] = useState<{ replacing?: OutsideCalendar } | null>(null)

  const changed = async <T,>(result: { ok: true; value: T } | { ok: false; error: string }) => {
    if (!result.ok) {
      setError(result.error)
      return null
    }
    setError(null)
    await refresh()
    markSaved()
    return result.value
  }

  const chooseFile = async () => {
    const chosen = await window.nexusAPI.chooseCalendarFile()
    if (!chosen.ok) {
      setError(chosen.error)
      return
    }
    setError(null)
    if (chosen.value) setFile(chosen.value)
  }

  const reload = async (calendar: OutsideCalendar) => {
    setBusy(calendar.id)
    await changed(
      await (calendar.kind === 'link'
        ? window.nexusAPI.refreshCalendarLink(calendar.id)
        : window.nexusAPI.reloadOutsideCalendar(calendar.id))
    )
    setBusy(null)
  }

  const remove = async (calendar: OutsideCalendar) => {
    const removed = await changed(await window.nexusAPI.removeOutsideCalendar(calendar.id))
    if (!removed) return
    toastUndo(t('settings:calendars.removed', { name: calendar.name }), async () => {
      await changed(await window.nexusAPI.restoreOutsideCalendar(calendar.id))
    })
  }

  // How much to show: calendar files and links are Standard, and shown once there is one.
  if (!levelShown) return null
  return (
    <SettingsGroup
      title={t('settings:calendars.title')}
      description={t('settings:calendars.description')}
      actions={
        <>
          <Button size="sm" onClick={() => void chooseFile()}>
            {t('settings:calendars.add')}
          </Button>
          <Button size="sm" onClick={() => setLinkDialog({})}>
            {t('settings:calendars.subscribeLink')}
          </Button>
        </>
      }
    >
      {calendars.length === 0 ? (
        <p className="nexus-calendars__empty">{t('settings:calendars.none')}</p>
      ) : (
        <ul className="nexus-settings-people" aria-label={t('settings:calendars.title')}>
          {calendars.map((calendar) =>
            renaming === calendar.id ? (
              <li key={calendar.id} className="nexus-settings-person is-editing">
                <RenameForm
                  calendar={calendar}
                  onCancel={() => setRenaming(null)}
                  onSave={async (name) => {
                    if (
                      await changed(
                        await window.nexusAPI.updateOutsideCalendar(calendar.id, { name })
                      )
                    )
                      setRenaming(null)
                  }}
                />
              </li>
            ) : (
              <li key={calendar.id} className="nexus-settings-person">
                <span
                  className="nexus-calendars__mark"
                  style={{ backgroundColor: calendar.color }}
                  aria-hidden="true"
                />
                <span className="nexus-settings-person-name">
                  {calendar.name}
                  {calendar.hidden && <Badge>{t('settings:calendars.hiddenBadge')}</Badge>}
                  <span className="nexus-settings-person-capacity">
                    {calendarCounts(calendar)}
                    {' · '}
                    {calendar.kind === 'link'
                      ? linkUpdatedText(calendar)
                      : t('settings:calendars.loaded', {
                          when: formatDateTime(calendar.loadedAt)
                        })}
                  </span>
                  {calendar.kind === 'link' && calendar.linkShown && (
                    <span className="nexus-calendars__path">{calendar.linkShown}</span>
                  )}
                  {calendar.kind === 'link' && calendar.failure && (
                    <span className="nexus-calendars__failure">
                      {t('settings:calendars.failedLine', {
                        when: formatRelativeTime(calendar.failedAt ?? Date.now()),
                        reason: t(`errors:calendarLinks.failure.${calendar.failure}`)
                      })}
                    </span>
                  )}
                  {calendar.path && (
                    <span className="nexus-calendars__path" title={calendar.path}>
                      {calendar.path}
                    </span>
                  )}
                </span>
                <div className="nexus-settings-person-actions">
                  {calendar.kind === 'link' && (
                    <>
                      <Button
                        size="sm"
                        loading={busy === calendar.id}
                        aria-label={t('settings:calendars.refreshLabel', { name: calendar.name })}
                        onClick={() => void reload(calendar)}
                      >
                        {t('settings:calendars.refresh')}
                      </Button>
                      <Button
                        size="sm"
                        aria-label={t('settings:calendars.replaceLabel', { name: calendar.name })}
                        onClick={() => setLinkDialog({ replacing: calendar })}
                      >
                        {t('settings:calendars.replaceButton')}
                      </Button>
                    </>
                  )}
                  {calendar.kind !== 'link' && calendar.path && (
                    <Button
                      size="sm"
                      loading={busy === calendar.id}
                      aria-label={t('settings:calendars.reloadLabel', { name: calendar.name })}
                      onClick={() => void reload(calendar)}
                    >
                      {t('settings:calendars.reload')}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    aria-label={t(
                      calendar.hidden
                        ? 'settings:calendars.showLabel'
                        : 'settings:calendars.hideLabel',
                      { name: calendar.name }
                    )}
                    onClick={async () =>
                      void changed(
                        await window.nexusAPI.updateOutsideCalendar(calendar.id, {
                          hidden: !calendar.hidden
                        })
                      )
                    }
                  >
                    {calendar.hidden ? t('settings:calendars.show') : t('settings:calendars.hide')}
                  </Button>
                  <Button
                    size="sm"
                    aria-label={t('settings:calendars.renameLabel', { name: calendar.name })}
                    onClick={() => setRenaming(calendar.id)}
                  >
                    {t('settings:calendars.rename')}
                  </Button>
                  <Button
                    size="sm"
                    aria-label={t('settings:calendars.removeLabel', { name: calendar.name })}
                    onClick={() => void remove(calendar)}
                  >
                    {t('settings:calendars.remove')}
                  </Button>
                </div>
              </li>
            )
          )}
        </ul>
      )}
      {linkDialog && (
        <CalendarLinkDialog
          replacing={linkDialog.replacing}
          used={new Set(calendars.map((calendar) => calendar.color))}
          onClose={() => setLinkDialog(null)}
          onDone={async (calendar) => {
            const replacing = linkDialog.replacing
            setLinkDialog(null)
            await refresh()
            markSaved()
            if (replacing) {
              toast({ title: t('settings:calendars.linkReplaced', { name: calendar.name }) })
              return
            }
            toastUndo(
              t('settings:calendars.subscribed', {
                name: calendar.name,
                counts: calendarCounts(calendar)
              }),
              async () => {
                await changed(await window.nexusAPI.removeOutsideCalendar(calendar.id))
              }
            )
          }}
        />
      )}
      {file && (
        <AddDialog
          file={file}
          used={new Set(calendars.map((calendar) => calendar.color))}
          onClose={() => setFile(null)}
          onAdded={async (calendar) => {
            setFile(null)
            await refresh()
            markSaved()
            toastUndo(t('settings:calendars.added', { name: calendar.name }), async () => {
              await changed(await window.nexusAPI.removeOutsideCalendar(calendar.id))
            })
          }}
        />
      )}
    </SettingsGroup>
  )
}

function RenameForm({
  calendar,
  onCancel,
  onSave
}: {
  calendar: OutsideCalendar
  onCancel: () => void
  onSave: (name: string) => Promise<void>
}) {
  const [name, setName] = useState(calendar.name)
  return (
    <form
      className="nexus-calendars__rename"
      aria-label={t('settings:calendars.renameLabel', { name: calendar.name })}
      onSubmit={(event) => {
        event.preventDefault()
        if (name.trim()) void onSave(name.trim())
      }}
    >
      <TextField
        label={t('settings:calendars.name')}
        maxLength={MAX_CALENDAR_NAME}
        value={name}
        autoFocus
        onChange={(event) => setName(event.target.value)}
      />
      <div className="nexus-settings-person-actions">
        <Button size="sm" variant="secondary" onClick={onCancel}>
          {t('settings:calendars.cancel')}
        </Button>
        <Button size="sm" variant="primary" type="submit" disabled={!name.trim()}>
          {t('settings:calendars.save')}
        </Button>
      </div>
    </form>
  )
}

/** The add dialog: what the file holds, then a name and a colour. */
function AddDialog({
  file,
  used,
  onClose,
  onAdded
}: {
  file: ChosenCalendarFile
  used: ReadonlySet<string>
  onClose: () => void
  onAdded: (calendar: OutsideCalendar) => Promise<void>
}) {
  const [name, setName] = useState(file.fileName.replace(/\.ics$/i, '').slice(0, MAX_CALENDAR_NAME))
  const [color, setColor] = useState(
    () => PROJECT_COLORS.find((candidate) => !used.has(candidate)) ?? PROJECT_COLORS[0]
  )
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const add = async () => {
    setBusy(true)
    const result = await window.nexusAPI.addCalendarFile({
      path: file.path,
      name: name.trim(),
      color
    })
    setBusy(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    await onAdded(result.value)
  }

  return (
    <Dialog
      open
      onClose={onClose}
      canDismiss={!busy}
      title={t('settings:calendars.addTitle')}
      description={file.fileName}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('settings:calendars.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => void add()}
            loading={busy}
            disabled={busy || !name.trim() || file.readCount === 0}
          >
            {t('settings:calendars.addButton')}
          </Button>
        </>
      }
    >
      <div className="nexus-calendars__add">
        <p>{file.readCount > 0 ? calendarCounts(file) : t('settings:calendars.previewNone')}</p>
        {file.shownOnceCount > 0 && (
          <p className="nexus-calendars__hint">{t('settings:calendars.shownOnceHint')}</p>
        )}
        <TextField
          label={t('settings:calendars.name')}
          maxLength={MAX_CALENDAR_NAME}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <ProjectColorPicker
          colors={[...PROJECT_COLORS]}
          value={color}
          onChange={setColor}
          name="calendar-colour"
        />
        <p className="nexus-calendars__hint">{t('settings:calendars.privacy')}</p>
        {error && (
          <p className="nexus-calendars__error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
