import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { useOptionalSearchParams } from '../../hooks/useOptionalSearchParams'
import { Button, Checkbox, IconButton, Popover, Toolbar } from '../../ui'
import { Columns3, Columns3Cog, ListChecks, SlidersHorizontal } from '../../ui/icons'
import { TaskFilterFields } from './TaskFilterFields'
import { HiddenTasksNote } from './HiddenTasksNote'
import { BoardViewOptionsFields } from './board-layout/BoardViewOptionsFields'
import { BoardLayoutEditor } from './board-layout/BoardLayoutEditor'
import { CUSTOMISE_BOARD_PARAM } from '../../navigation/paths'
import './TaskToolbar.css'
import { t } from '@shared/i18n'

/**
 * The Board's one toolbar row: its views, search and filters, and grouping
 * and sorting under "View options". Customise board opens everything about
 * the Board in one panel beside it (`BoardLayoutEditor`), also from a link
 * (`boardLayoutPath`: Settings and Project settings › Board).
 * `end` holds the view's own action (Suggest tasks, when AI is set up).
 */
export function BoardFilterBar({ ws, end }: { ws: PlanningWorkspace; end?: ReactNode }) {
  const viewButtonRef = useRef<HTMLButtonElement | null>(null)
  const [viewOpen, setViewOpen] = useState(false)
  const [customising, setCustomising] = useState(false)
  const [params, setParams] = useOptionalSearchParams()
  const requested = params.get(CUSTOMISE_BOARD_PARAM) !== null

  // Opened from a link: open the panel and take the hand-off out of the address.
  useEffect(() => {
    if (!requested) return
    setCustomising(true)
    const next = new URLSearchParams(params)
    next.delete(CUSTOMISE_BOARD_PARAM)
    setParams(next, { replace: true })
  }, [requested, params, setParams])

  return (
    <>
      <Toolbar
        label={t('tasks:boardToolbar.boardFilters')}
        className="task-toolbar ostler-planning-board-toolbar"
        end={
          <>
            <BoardTaskCount ws={ws} />
            <HiddenTasksNote hidden={ws.boardHidden} />
            <BoardColumnsButton ws={ws} />
            <IconButton
              size="sm"
              icon={ListChecks}
              label={t('tasks:boardToolbar.showBoxes')}
              pressed={ws.boardShowBoxes}
              onClick={() => ws.setBoardShowBoxes(!ws.boardShowBoxes)}
            />
            <Button
              ref={viewButtonRef}
              size="sm"
              variant="ghost"
              icon={SlidersHorizontal}
              aria-haspopup="dialog"
              aria-expanded={viewOpen}
              onClick={() => setViewOpen((open) => !open)}
            >
              {t('tasks:boardToolbar.viewOptions')}
            </Button>
            <IconButton
              size="sm"
              icon={Columns3Cog}
              label={t('tasks:boardLayout.open')}
              aria-haspopup="dialog"
              aria-expanded={customising}
              onClick={() => setCustomising(true)}
            />
            {end}
          </>
        }
      >
        <TaskFilterFields ws={ws} workItems={ws.workItems} filters={ws.boardView} />
      </Toolbar>

      <Popover
        open={viewOpen}
        onClose={() => setViewOpen(false)}
        anchorRef={viewButtonRef}
        label={t('tasks:boardToolbar.viewOptions')}
        placement="bottom-end"
        className="task-view-options"
      >
        <BoardViewOptionsFields ws={ws} />
        <Button
          size="sm"
          variant="ghost"
          icon={Columns3Cog}
          className="task-view-options__more"
          onClick={() => {
            setViewOpen(false)
            setCustomising(true)
          }}
        >
          {t('tasks:boardLayout.openMore')}
        </Button>
      </Popover>

      <BoardLayoutEditor ws={ws} open={customising} onClose={() => setCustomising(false)} />
    </>
  )
}

/**
 * Columns: which of the project's columns this view shows, one tick each,
 * changed in a click and put back with Show all. The project's own columns
 * (Project settings › Board) stay as they are; this is the view's, kept with
 * it like its grouping. The last column shown cannot be hidden.
 */
function BoardColumnsButton({ ws }: { ws: PlanningWorkspace }) {
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const hidden = ws.columns.filter((column) => ws.boardHiddenColumns.includes(column.status))
  const shownCount = ws.columns.length - hidden.length
  const toggle = (status: (typeof ws.columns)[number]['status'], show: boolean) =>
    ws.setBoardHiddenColumns(
      show
        ? ws.boardHiddenColumns.filter((candidate) => candidate !== status)
        : [...ws.boardHiddenColumns, status]
    )
  return (
    <>
      <Button
        ref={buttonRef}
        size="sm"
        variant="ghost"
        icon={Columns3}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {hidden.length > 0
          ? t('tasks:boardToolbar.columnsHidden', { count: hidden.length })
          : t('tasks:boardToolbar.columns')}
      </Button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={buttonRef}
        label={t('tasks:boardToolbar.columnsShown')}
        placement="bottom-end"
        className="task-view-options"
      >
        <fieldset className="task-view-options__fields">
          <legend className="task-view-options__legend">
            {t('tasks:boardToolbar.columnsShown')}
          </legend>
          {ws.columns.map((column) => {
            const shown = !ws.boardHiddenColumns.includes(column.status)
            return (
              <Checkbox
                key={column.status}
                label={column.label}
                checked={shown}
                disabled={shown && shownCount <= 1}
                onChange={(event) => toggle(column.status, event.target.checked)}
              />
            )
          })}
        </fieldset>
        {hidden.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            className="task-view-options__more"
            onClick={() => ws.setBoardHiddenColumns([])}
          >
            {t('tasks:boardToolbar.showAllColumns')}
          </Button>
        )}
        <p className="task-view-options__hint">{t('tasks:boardToolbar.columnsHint')}</p>
      </Popover>
    </>
  )
}

/** "12 of 30 tasks": the toolbar's count, and the same line in Customise board. */
export function BoardTaskCount({ ws, live = true }: { ws: PlanningWorkspace; live?: boolean }) {
  return (
    <span className="task-toolbar__count" aria-live={live ? 'polite' : undefined}>
      {t('tasks:boardToolbar.tasks', {
        filteredWorkItemCount: ws.filteredWorkItems.length,
        workItemCount: ws.workItems.length
      })}
    </span>
  )
}
