import { useCallback, useEffect, useState } from 'react'
import type {
  AccountCalendarChoice,
  CalendarWriteTarget,
  ConnectedAccount
} from '@shared/ostler-api'
import { formatRelativeTime } from '@shared/format'
import { t } from '@shared/i18n'
import { Button, Dialog, Select, useConfirm } from '../../../ui'
import { accountName } from '../../../accounts/useAccountsWith'

/**
 * Settings › General › Calendars › Time blocks in your calendar
 * (integrations phase 6): copies time blocks as busy events into one
 * calendar of an account that can write calendars. Shown only once such an
 * account is connected. Stop deletes the copies.
 */
export function CalendarWriteRow({ accounts }: { accounts: ConnectedAccount[] }) {
  const confirm = useConfirm()
  const [target, setTarget] = useState<CalendarWriteTarget | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const result = await window.ostlerAPI.getCalendarWriteTarget()
    if (result.ok) setTarget(result.value)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const stop = async () => {
    const ok = await confirm({
      title: t('settings:calendarWrite.stopTitle'),
      body: t('settings:calendarWrite.stopBody'),
      confirmLabel: t('settings:calendarWrite.stop')
    })
    if (!ok) return
    const result = await window.ostlerAPI.setCalendarWriteTarget(null)
    if (result.ok) setTarget(null)
    else setError(result.error)
  }

  const account = target ? accounts.find((entry) => entry.id === target.accountId) : undefined
  return (
    <div className="ostler-calendars__write">
      <span className="ostler-settings-person-name">
        {t('settings:calendarWrite.title')}
        <span className="ostler-settings-person-capacity">
          {target
            ? [
                t('settings:calendarWrite.into', {
                  name: target.name,
                  account: account ? accountName(account, t) : ''
                }),
                target.failure
                  ? t('settings:calendarWrite.failedLine', {
                      when: formatRelativeTime(target.failedAt ?? Date.now()),
                      reason: t(`errors:accounts.failure.${target.failure}`)
                    })
                  : target.syncedAt
                    ? t('settings:calendarWrite.synced', {
                        when: formatRelativeTime(target.syncedAt)
                      })
                    : t('settings:calendarWrite.notYet')
              ].join(' · ')
            : t('settings:calendarWrite.description')}
        </span>
        {error && (
          <span className="ostler-calendars__failure" role="alert">
            {error}
          </span>
        )}
      </span>
      <div className="ostler-settings-person-actions">
        <Button size="sm" onClick={() => setChoosing(true)}>
          {target ? t('settings:calendarWrite.change') : t('settings:calendarWrite.choose')}
        </Button>
        {target && (
          <Button size="sm" onClick={() => void stop()}>
            {t('settings:calendarWrite.stop')}
          </Button>
        )}
      </div>
      {choosing && (
        <ChooseDialog
          accounts={accounts}
          onClose={() => setChoosing(false)}
          onChosen={(chosen) => {
            setChoosing(false)
            setTarget(chosen)
          }}
        />
      )}
    </div>
  )
}

function ChooseDialog({
  accounts,
  onClose,
  onChosen
}: {
  accounts: ConnectedAccount[]
  onClose: () => void
  onChosen: (target: CalendarWriteTarget | null) => void
}) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '')
  const [choices, setChoices] = useState<AccountCalendarChoice[] | null>(null)
  const [remoteId, setRemoteId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!accountId) return
    let current = true
    setChoices(null)
    setRemoteId('')
    void window.ostlerAPI.listAccountCalendars(accountId).then((result) => {
      if (!current) return
      if (!result.ok) {
        setError(result.error)
        return
      }
      setChoices(result.value)
      setRemoteId(result.value[0]?.remoteId ?? '')
    })
    return () => {
      current = false
    }
  }, [accountId])

  const save = async () => {
    const choice = choices?.find((entry) => entry.remoteId === remoteId)
    if (!choice) return
    setSaving(true)
    setError(null)
    const result = await window.ostlerAPI.setCalendarWriteTarget({
      accountId,
      remoteId: choice.remoteId,
      name: choice.name
    })
    setSaving(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    onChosen(result.value)
  }

  return (
    <Dialog
      open
      onClose={onClose}
      canDismiss={!saving}
      title={t('settings:calendarWrite.chooseTitle')}
      description={t('settings:calendarWrite.chooseDescription')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t('settings:calendars.cancel')}
          </Button>
          <Button
            variant="primary"
            loading={saving}
            disabled={saving || !remoteId}
            onClick={() => void save()}
          >
            {t('settings:calendars.save')}
          </Button>
        </>
      }
    >
      <div className="ostler-calendars__add">
        {accounts.length > 1 && (
          <Select
            label={t('settings:calendars.accountLabel')}
            options={accounts.map((account) => ({
              value: account.id,
              label: accountName(account, t)
            }))}
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
          />
        )}
        {choices === null && !error && <p>{t('settings:calendars.accountLoading')}</p>}
        {choices && choices.length > 0 && (
          <Select
            label={t('settings:calendarWrite.calendar')}
            options={choices.map((choice) => ({ value: choice.remoteId, label: choice.name }))}
            value={remoteId}
            onChange={(event) => setRemoteId(event.target.value)}
          />
        )}
        {choices?.length === 0 && <p>{t('settings:calendars.accountNone')}</p>}
        <p className="ostler-calendars__hint">{t('settings:calendarWrite.privacy')}</p>
        {error && (
          <p className="ostler-calendars__error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
