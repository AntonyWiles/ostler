import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { PlanningWorkItem } from '@shared/nexus-api'
import {
  formatIsoDate,
  isoDaysBetween,
  parseIsoDate,
  shiftIsoDate,
  todayIsoDate
} from '@shared/dates'
import {
  dependencyConflicts,
  editTaskDates,
  scheduleTaskOn,
  taskTimelineBar,
  timelineBarSpan,
  type DependencyConflict,
  type TimelineEdit
} from '@shared/planning/timeline'
import { criticalPath, type CriticalPathTask } from '@shared/planning/critical-path'
import type { PlanningWorkspace } from '../../../hooks/usePlanningWorkspace'
import type { ViewOutput } from '../../../navigation/view-props'
import { applyTaskFilters, useTaskView } from '../../../hooks/useTaskFilters'
import { shortcut, useShortcuts } from '../../../navigation/shortcuts'
import { usePeople } from '../../../context/PeopleContext'
import { useDaysOff } from '../../../context/DaysOffContext'
import { everyonesDayOffOn } from '@shared/planning/working-days'
import {
  Button,
  Checkbox,
  DataTable,
  EmptyState,
  Icon,
  InlineAlert,
  SegmentedControl,
  Select,
  Skeleton,
  StatusBadge,
  TimelineGrid,
  Toolbar,
  timelineRange,
  type DataTableColumn,
  type DataTableEntry,
  type TimelineArrowSpec,
  type TimelineBarSpec,
  type TimelineGridHandle,
  type TimelineZoom,
  Tooltip
} from '../../../ui'
import {
  ChartGantt,
  ChevronDown,
  ChevronRight,
  Plus,
  RefreshCw,
  Table2,
  TriangleAlert
} from '../../../ui/icons'
import { TaskFilterFields } from '../TaskFilterFields'
import { CriticalPathPanel } from './CriticalPathPanel'
import { buildTimelineRows, UNSCHEDULED_GROUP, type TimelineRow } from './timeline-rows'
import {
  TIMELINE_VIEW_SPEC,
  type TimelineGroupBy,
  type TimelineViewSettings
} from './timeline-settings'
import '../TaskToolbar.css'
import './TimelineView.css'
import { t } from '@shared/i18n'

/** A bar on the timeline: a task's dates, or a milestone's target date. */
type TimelineEntryBar = TimelineBarSpec &
  ({ kind: 'task'; item: PlanningWorkItem } | { kind: 'milestone'; name: string })

const ZOOMS = [
  {
    value: 'week',
    get label() {
      return t('views:timelineView.week')
    }
  },
  {
    value: 'month',
    get label() {
      return t('views:timelineView.month')
    }
  },
  {
    value: 'quarter',
    get label() {
      return t('views:timelineView.quarter')
    }
  }
] as const

const GROUPINGS = [
  {
    value: 'milestone',
    get label() {
      return t('views:timelineView.groupMilestone')
    }
  },
  {
    value: 'assignee',
    get label() {
      return t('views:timelineView.groupAssignee')
    }
  },
  {
    value: 'none',
    get label() {
      return t('views:timelineView.noGrouping')
    }
  }
]

function longDate(date: string): string {
  return formatIsoDate(date, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  })
}

/** Checklist progress from 0 to 1; a done task is full. */
function progressOf(item: PlanningWorkItem, done: boolean): number {
  if (done) return 1
  const total = item.acceptanceCriteria.length
  if (total === 0) return 0
  const ticked = item.acceptanceCriteria.filter((text) => item.checkedCriteria.includes(text))
  return ticked.length / total
}

/** What a conflict says, in words: the tooltip, the bar's name and the table. */
export function conflictText(dependencyTitle: string): string {
  return t('views:timelineView.startsBeforeDue', { dependencyTitle })
}

/**
 * What Show critical path says about a task, in words: "Critical", how far
 * it can slip, or how late it is against the end. Colour is never the only sign.
 */
export function criticalPathWords(entry: CriticalPathTask): string[] {
  if (entry.slackDays > 0) return [t('views:timelineView.canSlip', { count: entry.slackDays })]
  const words = [t('views:timelineView.critical')]
  if (entry.slackDays < 0) words.push(t('views:timelineView.lateBy', { count: -entry.slackDays }))
  return words
}

/**
 * The Timeline view (P5.5): a project's tasks as bars from start to due,
 * grouped by milestone (with the milestone's diamond on its group row),
 * assignee or none, with dependency arrows and the ones out of order in the
 * warning colour. Drag a bar, or its ends, to change its dates, or use Alt
 * with the arrow keys on a focused bar; drag an unscheduled task onto the
 * timeline to give it a day. Every change is the normal update, with undo.
 * "Show as table" shows the same rows as a table. Zoom, grouping and the
 * collapsed groups are remembered per project.
 */
export function TimelineView({
  ws,
  toolbarEnd,
  onViewOutput
}: {
  ws: PlanningWorkspace
  toolbarEnd?: ReactNode
  /** What the Timeline shows, for Print (P6.1). */
  onViewOutput?: (output: ViewOutput | null) => void
}) {
  const people = usePeople()
  const filters = useTaskView(ws.projectId, 'timeline', TIMELINE_VIEW_SPEC)
  const settings = filters.options
  const [showDone, setShowDone] = useState(false)
  const [showTable, setShowTable] = useState(false)
  const [refocusId, setRefocusId] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const gridRef = useRef<TimelineGridHandle | null>(null)
  const today = todayIsoDate()

  const update = (next: Partial<TimelineViewSettings>) => filters.setOptions(next)
  const toggleGroup = (key: string) =>
    update({
      collapsed: settings.collapsed.includes(key)
        ? settings.collapsed.filter((other) => other !== key)
        : [...settings.collapsed, key]
    })

  const goToday = () => gridRef.current?.scrollToDate(today)

  useShortcuts({ 'calendar-today': goToday })

  const filtered = applyTaskFilters(
    ws.workItems,
    { ...filters, hideDone: !showDone },
    {
      projectedStatus: ws.projectedStatus,
      goalIdForItem: ws.goalIdForItem,
      commentCounts: ws.commentCounts,
      meId: people.me?.id ?? null,
      currentIterationId: ws.currentIterationId
    }
  )
  const collapsed = useMemo(() => new Set(settings.collapsed), [settings.collapsed])
  const rows = buildTimelineRows(filtered, {
    groupBy: settings.groupBy,
    collapsed,
    milestones: ws.milestones,
    people: people.byId
  })

  const byId = useMemo(() => new Map(ws.workItems.map((item) => [item.id, item])), [ws.workItems])
  // Conflicts are judged on every task, so a filter never hides why one is flagged.
  const conflicts = useMemo(() => {
    const map = new Map<string, DependencyConflict[]>()
    for (const conflict of dependencyConflicts(ws.workItems))
      map.set(conflict.taskId, [...(map.get(conflict.taskId) ?? []), conflict])
    return map
  }, [ws.workItems])
  const conflictWords = (item: PlanningWorkItem): string[] =>
    (conflicts.get(item.id) ?? []).map((conflict) =>
      conflictText(byId.get(conflict.dependencyId)?.title ?? t('views:timelineView.dependency'))
    )

  // Show critical path (N7.3): judged on every task, like conflicts, and
  // worked out again whenever the tasks the Timeline holds change.
  const criticalMilestone = settings.criticalFor
    ? (ws.milestones.find((milestone) => milestone.id === settings.criticalFor) ?? null)
    : null
  const critical = useMemo(() => {
    if (!settings.criticalPath) return null
    const tasks = ws.workItems.map((item) => ({ ...item, status: ws.projectedStatus(item) }))
    return criticalPath(tasks, criticalMilestone)
  }, [settings.criticalPath, ws.workItems, ws.projectedStatus, criticalMilestone])
  const slackById = useMemo(
    () => new Map((critical?.tasks ?? []).map((entry) => [entry.taskId, entry])),
    [critical]
  )
  const slackWords = (item: PlanningWorkItem): string[] => {
    const entry = slackById.get(item.id)
    return entry ? criticalPathWords(entry) : []
  }

  const barsByRow = useMemo(() => {
    const map = new Map<string, TimelineEntryBar[]>()
    for (const row of rows) {
      if (row.kind === 'group') {
        const date = row.milestone?.targetDate
        if (date && parseIsoDate(date))
          map.set(row.id, [
            {
              id: `milestone:${row.milestone!.id}`,
              start: date,
              end: date,
              shape: 'milestone',
              kind: 'milestone',
              name: row.milestone!.name
            }
          ])
        continue
      }
      if (!row.bar) continue
      const span = timelineBarSpan(row.bar)
      map.set(row.id, [
        {
          id: row.item.id,
          ...span,
          shape: row.bar.kind === 'start' ? 'start' : 'bar',
          editable: true,
          kind: 'task',
          item: row.item
        }
      ])
    }
    return map
  }, [rows])
  const barsFor = useMemo(() => {
    const empty: TimelineEntryBar[] = []
    return (row: TimelineRow) => barsByRow.get(row.id) ?? empty
  }, [barsByRow])

  // Arrows between tasks on show; one into or out of a collapsed group is hidden.
  const arrows = useMemo<TimelineArrowSpec[]>(() => {
    const shown = new Set(
      rows.flatMap((row) => (row.kind === 'task' && row.bar ? [row.item.id] : []))
    )
    return rows.flatMap((row) => {
      if (row.kind !== 'task' || !row.bar) return []
      const mine = conflicts.get(row.item.id) ?? []
      return row.item.dependencyIds
        .filter((dependencyId) => shown.has(dependencyId) && dependencyId !== row.item.id)
        .map((dependencyId) => {
          const conflict = mine.some((candidate) => candidate.dependencyId === dependencyId)
          const dependency = byId.get(dependencyId)!
          return {
            id: `${dependencyId}->${row.item.id}`,
            from: dependencyId,
            to: row.item.id,
            tone: conflict ? ('warning' as const) : ('default' as const),
            strong:
              slackById.get(dependencyId)?.critical === true &&
              slackById.get(row.item.id)?.critical === true,
            title: conflict
              ? `${row.item.title}: ${conflictText(dependency.title)}`
              : t('views:timelineView.depends', {
                  itemTitle: row.item.title,
                  dependencyTitle: dependency.title
                })
          }
        })
    })
  }, [rows, conflicts, byId, slackById])

  const range = useMemo(() => {
    const dates: string[] = []
    for (const bars of barsByRow.values()) for (const bar of bars) dates.push(bar.start, bar.end)
    return timelineRange(dates, today, settings.zoom)
  }, [barsByRow, today, settings.zoom])

  // Everyone's days off on screen (N3.2), by the one rule, shaded at Week zoom.
  const { daysOff } = useDaysOff()
  const offDays = useMemo(() => {
    const map = new Map<string, string>()
    if (daysOff.length === 0 || settings.zoom !== 'week') return map
    for (let at = range.start; at <= range.end; at = shiftIsoDate(at, 1)) {
      const off = everyonesDayOffOn(at, daysOff)
      if (off) map.set(at, off.name)
    }
    return map
  }, [daysOff, range, settings.zoom])

  const outputKey = JSON.stringify({
    config: {
      filter: filters.filter,
      query: filters.query,
      options: { ...settings, hideDone: !showDone }
    },
    // For Export to PowerPoint slide (N7.6): the tasks it holds and the range it draws.
    taskIds: filtered.map((item) => item.id),
    range
  })
  const reportRef = useRef(onViewOutput)
  reportRef.current = onViewOutput
  useEffect(() => {
    reportRef.current?.(JSON.parse(outputKey) as ViewOutput)
  }, [outputKey])
  useEffect(() => () => reportRef.current?.(null), [])
  // After a keyboard edit, focus goes back to the task's bar.
  useEffect(() => {
    if (!refocusId) return
    const bar = rootRef.current?.querySelector<SVGGElement>(
      `[data-bar-id="${CSS.escape(refocusId)}"]`
    )
    if (bar) {
      if (document.activeElement !== bar) bar.focus()
      setRefocusId(null)
    }
  }, [refocusId, rows])

  const edit = (item: PlanningWorkItem, kind: TimelineEdit, days: number) => {
    const change = editTaskDates(item, kind, days)
    if (!change) return
    void ws.rescheduleWorkItem(item, change)
  }

  const onBarKeyDown = (event: KeyboardEvent<SVGGElement>, bar: TimelineEntryBar) => {
    if (bar.kind !== 'task' || !event.altKey || event.metaKey) return
    const days = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (days === 0) return
    event.preventDefault()
    event.stopPropagation()
    const kind: TimelineEdit = event.shiftKey ? 'due' : event.ctrlKey ? 'start' : 'move'
    setRefocusId(bar.item.id)
    edit(bar.item, kind, days)
  }

  const barLabel = (bar: TimelineEntryBar): string => {
    if (bar.kind === 'milestone')
      return t('views:timelineView.milestone', { barName: bar.name, longDate: longDate(bar.start) })
    const item = bar.item
    const status = ws.projectedStatus(item)
    const shape = taskTimelineBar(item)!
    const when =
      shape.kind === 'start'
        ? t('views:timelineView.startsNoDueDate', { longDate: longDate(shape.start) })
        : shape.hasStart
          ? t('views:timelineView.to', {
              longDate: longDate(shape.start),
              longDate2: longDate(shape.end)
            })
          : t('views:timelineView.due', { longDate: longDate(shape.end) })
    const total = item.acceptanceCriteria.length
    const progress =
      total > 0 && status !== 'done'
        ? t('views:timelineView.checklistItemsDone', {
            round: Math.round(progressOf(item, false) * total),
            total
          })
        : null
    return [
      item.title,
      ws.statusWords.label(status),
      when,
      progress,
      ...slackWords(item),
      ...conflictWords(item)
    ]
      .filter(Boolean)
      .join(', ')
  }

  const renderBar = (bar: TimelineEntryBar, box: { width: number; height: number }) => {
    const mid = box.height / 2
    if (bar.kind === 'milestone') {
      const size = 7
      const cx = box.width / 2
      return (
        <polygon
          className="timeline-diamond"
          points={`${cx},${mid - size} ${cx + size},${mid} ${cx},${mid + size} ${cx - size},${mid}`}
        >
          <title>{barLabel(bar)}</title>
        </polygon>
      )
    }
    const status = ws.projectedStatus(bar.item)
    const done = status === 'done'
    const conflict = conflicts.has(bar.item.id)
    const isCritical = slackById.get(bar.item.id)?.critical === true
    // With Show critical path on, the tooltip says how far the task can slip.
    const tooltip = critical && slackById.has(bar.item.id) && <title>{barLabel(bar)}</title>
    const top = 8
    const height = box.height - 16
    if (bar.shape === 'start') {
      const gradient = `timeline-fade-${bar.item.id}`
      return (
        <g
          className={`timeline-bar timeline-bar--${status}${done ? ' is-done' : ''}${isCritical ? ' is-critical' : ''}`}
        >
          {tooltip}
          <defs>
            <linearGradient id={gradient}>
              <stop offset="0" className="timeline-bar__fade-from" />
              <stop offset="1" className="timeline-bar__fade-to" />
            </linearGradient>
          </defs>
          <rect
            x={0}
            y={top}
            width={box.width * 6}
            height={height}
            fill={`url(#${gradient})`}
            rx={4}
          />
          <rect
            className="timeline-bar__marker"
            x={0}
            y={top - 2}
            width={3}
            height={height + 4}
            rx={1}
          />
          {isCritical && (
            <rect
              className="timeline-bar__critical"
              x={-2}
              y={top - 3}
              width={7}
              height={height + 6}
              rx={2}
            />
          )}
        </g>
      )
    }
    const progress = progressOf(bar.item, done)
    return (
      <g
        className={[
          'timeline-bar',
          `timeline-bar--${status}`,
          done && 'is-done',
          conflict && 'has-conflict',
          isCritical && 'is-critical',
          ws.selectedWorkItemId === bar.item.id && 'is-active'
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {tooltip}
        <rect
          className="timeline-bar__track"
          x={0}
          y={top}
          width={box.width}
          height={height}
          rx={4}
        />
        {progress > 0 && (
          <rect
            className="timeline-bar__progress"
            x={0}
            y={top}
            width={box.width * progress}
            height={height}
            rx={4}
          />
        )}
        {isCritical && (
          <rect
            className="timeline-bar__critical"
            x={-2}
            y={top - 2}
            width={box.width + 4}
            height={height + 4}
            rx={5}
          />
        )}
      </g>
    )
  }

  const renderLabel = (row: TimelineRow): ReactNode => {
    if (row.kind === 'group') {
      return (
        <div className="timeline-group">
          <button
            type="button"
            className="timeline-group__toggle"
            aria-expanded={!row.collapsed}
            aria-label={
              row.collapsed
                ? t('views:timelineView.expandGroup', { count: row.count, group: row.label })
                : t('views:timelineView.collapseGroup', { count: row.count, group: row.label })
            }
            onClick={() => toggleGroup(row.key)}
          >
            <Icon icon={row.collapsed ? ChevronRight : ChevronDown} />
            <span className="timeline-group__name">{row.label}</span>
            <span className="timeline-group__count">{row.count}</span>
          </button>
          {row.milestone?.targetDate && (
            <span className="timeline-group__date">{longDate(row.milestone.targetDate)}</span>
          )}
        </div>
      )
    }
    const item = row.item
    const status = ws.projectedStatus(item)
    const words = conflictWords(item)
    return (
      <div
        className={`timeline-task${row.bar ? '' : ' is-unscheduled'}`}
        draggable={!row.bar}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', item.id)
        }}
      >
        <button
          type="button"
          className={`timeline-task__open${status === 'done' ? ' is-done' : ''}`}
          title={item.title}
          onClick={() => ws.openWorkItem(item)}
        >
          <StatusBadge status={status} iconOnly className="timeline-task__status" />
          <span className="timeline-task__title">{item.title}</span>
        </button>
        {words.length > 0 && (
          <span
            className="timeline-task__conflict"
            role="img"
            aria-label={words.join('; ')}
            title={words.join('; ')}
          >
            <Icon icon={TriangleAlert} />
          </span>
        )}
      </div>
    )
  }

  const tableColumns: DataTableColumn<PlanningWorkItem>[] = [
    {
      id: 'title',
      header: t('views:timelineView.title'),
      width: 220,
      cell: (item) => item.title
    },
    {
      id: 'start',
      header: t('views:timelineView.start'),
      width: 140,
      cell: (item) => {
        const bar = taskTimelineBar(item)
        return bar && (bar.kind === 'start' || bar.hasStart) ? longDate(bar.start) : '—'
      }
    },
    {
      id: 'due',
      header: t('views:timelineView.due2'),
      width: 140,
      cell: (item) => (item.targetDate ? longDate(item.targetDate) : '—')
    },
    {
      id: 'duration',
      header: t('views:timelineView.duration'),
      width: 100,
      align: 'end',
      cell: (item) => {
        const bar = taskTimelineBar(item)
        if (!bar || bar.kind === 'start') return '—'
        const days = isoDaysBetween(bar.start, bar.end) + 1
        return `${days} ${days === 1 ? 'day' : 'days'}`
      }
    },
    {
      id: 'dependencies',
      header: t('views:timelineView.dependencies'),
      width: 220,
      cell: (item) =>
        item.dependencyIds
          .map((id) => byId.get(id)?.title)
          .filter(Boolean)
          .join(', ') || '—'
    },
    {
      id: 'conflicts',
      header: t('views:timelineView.conflicts'),
      width: 320,
      cell: (item) => conflictWords(item).join('; ') || '—'
    },
    ...(critical
      ? [
          {
            id: 'slack',
            header: t('views:timelineView.slackColumn'),
            width: 260,
            cell: (item: PlanningWorkItem) => slackWords(item).join(', ') || '—'
          }
        ]
      : [])
  ]
  const tableEntries: DataTableEntry<PlanningWorkItem>[] = rows.map((row) =>
    row.kind === 'group'
      ? {
          kind: 'group',
          id: row.id,
          label: row.milestone?.targetDate
            ? `${row.label} (${longDate(row.milestone.targetDate)})`
            : row.label,
          count: row.count,
          collapsed: row.collapsed
        }
      : { kind: 'row', id: row.id, row: row.item, label: row.item.title }
  )

  const toolbar = (
    <Toolbar
      label={t('views:timelineView.timelineFilters')}
      className="task-toolbar"
      end={
        <>
          <Checkbox
            label={t('views:timelineView.showDone')}
            checked={showDone}
            onChange={(event) => setShowDone(event.target.checked)}
          />
          <Button
            size="sm"
            variant="ghost"
            icon={showTable ? ChartGantt : Table2}
            aria-pressed={showTable}
            onClick={() => setShowTable((value) => !value)}
          >
            {t('views:timelineView.showTable')}
          </Button>
          {toolbarEnd}
        </>
      }
    >
      <TaskFilterFields filters={filters} ws={ws} workItems={ws.workItems} />
    </Toolbar>
  )

  const nav = (
    <div className="timeline-view__nav">
      <Tooltip
        content={t('views:calendarView.goToToday')}
        shortcut={shortcut('calendar-today').keys}
      >
        <Button size="sm" onClick={goToday} disabled={showTable}>
          {t('views:timelineView.today')}
        </Button>
      </Tooltip>
      <SegmentedControl
        label={t('views:timelineView.timelineZoom')}
        size="sm"
        options={ZOOMS}
        value={settings.zoom}
        onChange={(zoom: TimelineZoom) => update({ zoom })}
      />
      <Select
        label={t('views:timelineView.group')}
        hideLabel
        size="sm"
        className="timeline-view__group-by"
        options={GROUPINGS}
        value={settings.groupBy}
        onChange={(event) => update({ groupBy: event.target.value as TimelineGroupBy })}
      />
      <Checkbox
        label={t('views:timelineView.showCriticalPath')}
        checked={settings.criticalPath}
        onChange={(event) => update({ criticalPath: event.target.checked })}
      />
      {settings.criticalPath && (
        <Select
          label={t('views:timelineView.criticalFor')}
          size="sm"
          className="timeline-view__critical-for"
          options={[
            { value: '', label: t('views:timelineView.projectEnd') },
            ...ws.milestones.map((milestone) => ({ value: milestone.id, label: milestone.name }))
          ]}
          value={criticalMilestone?.id ?? ''}
          onChange={(event) => update({ criticalFor: event.target.value || null })}
        />
      )}
    </div>
  )

  const criticalPanel = critical && !showTable && (
    <CriticalPathPanel
      result={critical}
      milestoneName={criticalMilestone?.name ?? null}
      byId={byId}
      onOpen={(item) => ws.openWorkItem(item)}
    />
  )

  const datedCount = rows.filter((row) => row.kind === 'task' && row.bar).length
  const unscheduledCount = filtered.filter((item) => taskTimelineBar(item) === null).length

  let body: ReactNode
  if (ws.loading && ws.workItems.length === 0) {
    body = (
      <div
        className="timeline-view__loading"
        aria-busy="true"
        aria-label={t('views:timelineView.loadingTasks')}
      >
        <Skeleton lines={8} />
      </div>
    )
  } else if (ws.error && ws.workItems.length === 0) {
    body = (
      <EmptyState
        icon={ChartGantt}
        title={t('views:timelineView.couldntLoadTimeline')}
        description={t('views:timelineView.nexusCouldntReadProjects')}
        action={
          <Button icon={RefreshCw} onClick={() => void ws.loadPlanning()}>
            {t('views:timelineView.tryAgain')}
          </Button>
        }
      />
    )
  } else if (ws.workItems.length === 0) {
    body = (
      <EmptyState
        icon={ChartGantt}
        title={t('views:timelineView.noTasksYet')}
        description={t('views:timelineView.timelineShowsEachTask')}
        action={
          <Button variant="primary" icon={Plus} onClick={() => ws.openWorkItemCreate()}>
            {t('views:timelineView.newTask')}
          </Button>
        }
      />
    )
  } else if (showTable) {
    body = (
      <DataTable
        label={t('views:timelineView.timelineTable')}
        className="timeline-view__table"
        columns={tableColumns}
        entries={tableEntries}
        onToggleGroup={(groupId) => toggleGroup(groupId.replace(/^group:/, ''))}
        onRowActivate={(item) => ws.openWorkItem(item)}
        activeRowId={ws.selectedWorkItemId}
      />
    )
  } else {
    body = (
      <>
        {datedCount === 0 && (
          <InlineAlert tone="info" title={t('views:timelineView.noDatedTasksHere')}>
            {unscheduledCount > 0
              ? t('views:timelineView.dragTaskUnscheduledOnto')
              : t('views:timelineView.tasksShowHereOnce')}
          </InlineAlert>
        )}
        <div className="timeline-view__body">
          <TimelineGrid<TimelineRow, TimelineEntryBar>
            ref={gridRef}
            label={t('views:timelineView.timeline')}
            className="timeline-view__grid"
            labelHeader={t('views:timelineView.taskHeader')}
            rows={rows}
            getRowId={(row) => row.id}
            rowClassName={(row) =>
              row.kind === 'group'
                ? `timeline-row--group${row.key === UNSCHEDULED_GROUP ? ' timeline-row--unscheduled' : ''}`
                : undefined
            }
            renderLabel={renderLabel}
            barsFor={barsFor}
            renderBar={renderBar}
            barLabel={barLabel}
            arrows={arrows}
            range={range}
            daysOff={offDays}
            today={today}
            zoom={settings.zoom}
            onZoomChange={(zoom) => update({ zoom })}
            onBarEdit={(bar, kind, days) => {
              if (bar.kind === 'task') edit(bar.item, kind === 'end' ? 'due' : kind, days)
            }}
            onBarActivate={(bar) => {
              if (bar.kind === 'task') ws.openWorkItem(bar.item)
            }}
            onBarKeyDown={onBarKeyDown}
            onExternalDrop={(date, id) => {
              const item = byId.get(id)
              if (item && taskTimelineBar(item) === null)
                void ws.rescheduleWorkItem(item, scheduleTaskOn(date))
            }}
          />
          {criticalPanel}
        </div>
      </>
    )
  }

  return (
    <div ref={rootRef} className="timeline-view" aria-busy={ws.loading}>
      {nav}
      {toolbar}
      {body}
    </div>
  )
}
