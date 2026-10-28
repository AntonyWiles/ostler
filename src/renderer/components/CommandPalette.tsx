import { Fragment, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { SavedView, SearchResult, SearchSnippetPart, TaskTemplate } from '@shared/ostler-api'
import { SAVED_VIEW_TYPE_LABELS } from '@shared/saved-views'
import { useOstler } from '../context/OstlerContext'
import { projectFolder } from '@shared/project-folder'
import { useFeatures, viewContext } from '../navigation/features'
import {
  allProjectViews,
  globalViews,
  projectViews,
  paletteSettingsGroups,
  settingsSections
} from '../navigation/registry'
import { projectViewKeys, shortcut } from '../navigation/shortcuts'
import { recordGettingStarted } from '../help/record-getting-started'
import { useOptionalHelp } from '../help/HelpProvider'
import { useOptionalTips } from '../tips/TipsProvider'
import {
  homePath,
  inboxPath,
  myWorkPath,
  parseAppPath,
  projectPath,
  subprojectPath,
  statusUpdatePath,
  helpPath,
  searchPath,
  timesheetPath,
  teamPath,
  workloadPath,
  weeklyReviewPath,
  timelineOverviewPath,
  contactsPath,
  goalsPath,
  settingsPath,
  undoHistoryPath
} from '../navigation/paths'
import { SEARCH_TYPES, Snippet, searchResultPath } from '../views/search/search-results'
import { useQuickAdd } from './quick-add/QuickAddProvider'
import { runPlaybookBlocker } from '../task-templates/RunPlaybookDialog'
import { useAskOstler } from './ask-ostler/AskOstlerProvider'
import { agentsDestination } from './Sidebar'
import { useAgentActivity } from '../shell/AgentActivity'
import { useOpenDemoProject } from '../hooks/useOpenDemoProject'
import { useRemoveDemoProjects } from './project-care/useRemoveDemoProjects'
import { usePrintMyWeek } from '../hooks/usePrintMyWeek'
import { usePrintYearInReview } from '../hooks/usePrintYearInReview'
import { useShowProgress } from '../hooks/useShowProgress'
import { PERF_MARKS } from '@shared/perf-marks'
import { markPerf, useRenderedMark } from '../lib/perf-marks'
import { openSettingsGroup } from '../views/settings/settings-form'
import { Dialog, Kbd, SearchField, useToast } from '../ui'
import {
  Bot,
  Bug,
  CalendarDays,
  Camera,
  Copy,
  FileDown,
  FolderKanban,
  Gift,
  Icon,
  Keyboard,
  Layers,
  LayoutTemplate,
  Pin,
  Plus,
  Printer,
  AppWindow,
  Replace,
  Megaphone,
  Search,
  Settings,
  Signpost,
  Sparkles,
  Square,
  Timer,
  Target,
  Trash2,
  type LucideIcon
} from '../ui/icons'
import { useTimer } from '../time/TimerProvider'
import { useFocus } from '../time/FocusProvider'
import { usePins, type PinTarget } from '../pins/PinsProvider'
import { useOpenPin } from '../pins/useOpenPin'
import { pinExists, pinIcon, pinKindLabel, pinShown, pinTitle } from '../pins/pin-display'
import './CommandPalette.css'
import { groupProjectsByArea } from '@shared/project-areas'
import { isProjectIcon } from '@shared/project-icons'
import { PROJECT_ICON_GLYPHS } from './project-icon-glyphs'
import { joinSentences, keywordList, t } from '@shared/i18n'
import { projectAndSubprojectName } from '@shared/subproject-label'
import { useAllSubprojects } from '../hooks/useAllSubprojects'
import { describePopOutRoute, useOpenInNewWindow } from '../shell/pop-out'
import { parseTaskKey, taskIdLabel, taskKey } from '@shared/task-key'

interface Command {
  id: string
  /** Grouping label shown once above its run of results. */
  group: string
  label: string
  icon: LucideIcon
  /** A keyboard shortcut that does the same, as Kbd shows it. */
  keys?: string
  /** Right-aligned context: a project name, a status, a path. */
  hint?: string
  /** Extra words the search matches. */
  keywords?: readonly string[]
  /** Shown only when the search has text (records, and every project's views). */
  searchOnly?: boolean
  /** A content search result: shown whatever its label says, with its snippet. */
  snippet?: SearchSnippetPart[]
  run: () => void
}

/** How long typing settles before the content search runs. */
const SEARCH_DELAY_MS = 120

/** The id of the task result whose ID (N9.8a) is the one typed, or null. */
function keyResultId(
  results: SearchResult[],
  typed: { prefix: string; number: number }
): string | null {
  const key = taskKey(typed.prefix, typed.number)
  return results.find((result) => result.type === 'task' && result.key === key)?.id ?? null
}
/** Content results the palette shows; "See all results" has the rest. */
const CONTENT_LIMIT = 15

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Opens the new-project wizard. */
  onNewProject: () => void
}

/**
 * Ctrl+K: jump to any view, project, setting or saved view, find any task,
 * comment, decision, milestone, goal or Library item by its words (P5.7), or
 * start a new task or project. Pins come first (N5.2a), and "Pin…" pins
 * something to the sidebar. Its entries come from the navigation
 * registry; content results come from the search index, grouped by type with
 * the matching words marked, and "See all results" opens the search page.
 */
export function CommandPalette({ open, onOpenChange, onNewProject }: CommandPaletteProps) {
  const { projects, areas } = useOstler()
  // Workstreams are read only while the palette is open.
  const { byProject: subprojectsByProject, subprojectById } = useAllSubprojects(
    open ? projects.map((project) => project.id) : []
  )
  const features = useFeatures()
  const activity = useAgentActivity()
  const quickAdd = useQuickAdd()
  const { toast } = useToast()
  const askOstler = useAskOstler()
  const openDemoProject = useOpenDemoProject()
  const removeDemoProjects = useRemoveDemoProjects()
  const printMyWeek = usePrintMyWeek()
  const printYearInReview = usePrintYearInReview()
  const showProgress = useShowProgress()
  const help = useOptionalHelp()
  const tips = useOptionalTips()
  const navigate = useNavigate()
  const location = useLocation()
  const setOpen = onOpenChange
  // "Find something with Ctrl+K" on Home's getting-started checklist (P8.1).
  useEffect(() => {
    if (open) recordGettingStarted('usedSearch')
  }, [open])
  const [query, setQuery] = useState('')
  // "Start timer on…" (R2.3) turns the palette into a task picker.
  // "New task from template…" (N2.1) turns it into a task template picker.
  // "Pin…" (N5.2a) turns it into a picker of things to pin to the sidebar.
  const [mode, setMode] = useState<'all' | 'timer' | 'focus' | 'template' | 'pin'>('all')
  const [taskTemplates, setTaskTemplates] = useState<TaskTemplate[]>([])
  const timer = useTimer()
  const focus = useFocus()
  const pins = usePins()
  const openPin = useOpenPin()
  const [activeIndex, setActiveIndex] = useState(0)
  const [savedViews, setSavedViews] = useState<SavedView[]>([])
  const [found, setFound] = useState<{ query: string; results: SearchResult[] }>({
    query: '',
    results: []
  })
  useRenderedMark(PERF_MARKS.searchResultsShown, open && found.query !== '', found.query)
  const inputRef = useRef<HTMLInputElement>(null)
  const activeRef = useRef<HTMLLIElement>(null)
  const listId = useId()

  // Saved views are fetched when the palette opens rather than kept in sync:
  // the palette is short-lived, and a stale list is worse than a quick query.
  useEffect(() => {
    if (!open) return
    setQuery('')
    setMode('all')
    setActiveIndex(0)
    setFound({ query: '', results: [] })
    let cancelled = false
    void window.ostlerAPI.listSavedViews().then((result) => {
      if (!cancelled) setSavedViews(result.ok ? result.value : [])
    })
    return () => {
      cancelled = true
    }
  }, [open, projects])

  // Content search, once typing settles.
  const trimmed = query.trim()
  useEffect(() => {
    if (!open || !trimmed || mode === 'template') return
    let cancelled = false
    const timer = setTimeout(() => {
      markPerf(PERF_MARKS.searchStarted, { key: trimmed })
      void window.ostlerAPI
        .search(trimmed, {
          limit: CONTENT_LIMIT,
          ...(mode === 'timer' || mode === 'focus' ? { types: ['task' as const] } : {}),
          ...(mode === 'pin'
            ? {
                types: [
                  'task' as const,
                  'milestone' as const,
                  'decision' as const,
                  'library' as const
                ]
              }
            : {})
        })
        .then((result) => {
          if (!cancelled) setFound({ query: trimmed, results: result.ok ? result.value : [] })
        })
    }, SEARCH_DELAY_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [open, trimmed, mode])

  const close = () => setOpen(false)

  const here = parseAppPath(location.pathname)
  const currentProjectId = here && 'projectId' in here ? here.projectId : null
  const currentProject = projects.find((project) => project.id === currentProjectId) ?? null
  const currentView = here?.kind === 'project' ? here.view : null
  const openInNewWindow = useOpenInNewWindow()

  // Built only while the palette is open: closed, it still re-renders on every
  // project and view switch (it reads the route), and building every
  // project's views and settings then cost each switch tens of milliseconds.
  const commands = useMemo<Command[]>(() => {
    if (!open) return []
    const go = (to: string) => () => {
      navigate(to)
      setOpen(false)
    }
    const list: Command[] = []

    // Pins first (N5.2a): the sidebar's, then the current project's shortcuts.
    const seen = new Set<string>()
    const pinned = [
      ...pins.sidebar,
      ...(currentProject ? pins.overview(currentProject.id) : [])
    ].filter((pin) => {
      const key = `${pin.kind}:${pin.projectId}:${pin.targetId}`
      if (seen.has(key) || !pinExists(pin)) return false
      seen.add(key)
      return pinShown(pin, new Set(projects.map((project) => project.id)))
    })
    for (const pin of pinned) {
      list.push({
        id: `pin:${pin.id}`,
        group: t('common:pins.pinned'),
        label: pinTitle(pin),
        icon: pinIcon(pin),
        hint: projects.find((project) => project.id === pin.projectId)?.name,
        keywords: [pinKindLabel(pin.kind)],
        run: () => {
          setOpen(false)
          void openPin(pin)
        }
      })
    }
    if (pins.available) {
      list.push({
        id: 'pin:pick',
        group: t('navigation:commandPalette.create'),
        label: t('common:pins.palettePin'),
        icon: Pin,
        hint: t('common:pins.palettePinHint'),
        keywords: keywordList('common:pins.paletteKeywords'),
        run: () => {
          setMode('pin')
          setQuery('')
          setFound({ query: '', results: [] })
          setActiveIndex(0)
          inputRef.current?.focus()
        }
      })
    }

    if (currentProject) {
      const ctx = viewContext(features, currentProject)
      const tabs = projectViews(ctx)
      for (const view of allProjectViews(ctx)) {
        list.push({
          id: `current:${view.id}`,
          group: currentProject.name,
          label: view.label,
          icon: view.icon,
          keys: projectViewKeys(tabs.findIndex((tab) => tab.id === view.id)),
          keywords: view.keywords,
          run: go(projectPath(currentProject.id, view.id))
        })
      }
      list.push({
        id: 'current:new-task',
        group: currentProject.name,
        label: t('navigation:commandPalette.newTask'),
        icon: Plus,
        keywords: keywordList('navigation:commandPalette.keywords.create'),
        run: go(projectPath(currentProject.id, undefined, { newTask: '1' }))
      })
      list.push({
        id: 'current:new-task-from-template',
        group: currentProject.name,
        label: t('navigation:commandPalette.newTaskFromTemplate'),
        icon: LayoutTemplate,
        keywords: keywordList('navigation:commandPalette.keywords.taskTemplate'),
        run: () => {
          const projectId = currentProject.id
          setMode('template')
          setQuery('')
          setActiveIndex(0)
          setTaskTemplates([])
          void window.ostlerAPI.getTaskTemplates(projectId).then((result) => {
            setTaskTemplates(result.ok ? result.value : [])
          })
          inputRef.current?.focus()
        }
      })
      // Run playbook (N9.6b): only while agents are on; the dialog says why it can't run.
      if (features.agents)
        list.push({
          id: 'current:run-playbook',
          group: currentProject.name,
          label: t('navigation:commandPalette.runPlaybook'),
          icon: Bot,
          hint: runPlaybookBlocker(true, currentProject) ?? undefined,
          keywords: keywordList('navigation:commandPalette.keywords.playbook'),
          run: go(projectPath(currentProject.id, undefined, { runPlaybook: '1' }))
        })
      list.push({
        id: 'current:plan-tasks',
        group: currentProject.name,
        label: t('navigation:commandPalette.planTasks'),
        icon: Plus,
        keywords: keywordList('navigation:commandPalette.keywords.create'),
        run: go(projectPath(currentProject.id, undefined, { planTasks: '1' }))
      })
      list.push({
        id: 'current:find-replace',
        group: currentProject.name,
        label: t('navigation:commandPalette.findReplace'),
        icon: Replace,
        keywords: keywordList('navigation:commandPalette.keywords.findReplace'),
        keys: shortcut('find-replace').keys,
        run: go(projectPath(currentProject.id, undefined, { findReplace: '1' }))
      })
      list.push({
        id: 'current:post-update',
        group: currentProject.name,
        label: t('navigation:commandPalette.postUpdate'),
        icon: Megaphone,
        keywords: keywordList('navigation:commandPalette.keywords.statusUpdate'),
        run: go(statusUpdatePath(currentProject.id))
      })
      list.push({
        id: 'current:export-calendar-file',
        group: currentProject.name,
        label: t('navigation:commandPalette.exportCalendarFile'),
        icon: CalendarDays,
        keywords: keywordList('navigation:commandPalette.keywords.calendarFile'),
        run: go(projectPath(currentProject.id, 'calendar', { exportCalendar: '1' }))
      })
    }

    list.push({
      id: 'quick-add',
      group: t('navigation:commandPalette.create'),
      label: t('navigation:commandPalette.quickAddTask'),
      icon: Plus,
      keys: shortcut('quick-add').keys,
      keywords: keywordList('navigation:commandPalette.keywords.quickAdd'),
      run: () => {
        setOpen(false)
        quickAdd.open({ projectId: currentProject?.id ?? null })
      }
    })
    // Snip to task (N4.2a): main hides this window first and waits for it to go.
    list.push({
      id: 'snip-to-task',
      group: t('navigation:commandPalette.create'),
      label: t('navigation:commandPalette.snipToTask'),
      icon: Camera,
      keywords: keywordList('navigation:commandPalette.keywords.snip'),
      run: () => {
        setOpen(false)
        void window.ostlerAPI.startSnip().then((result) => {
          if (!result.ok)
            toast({
              title: t('tasks:quickAddForm.couldntSnip', { error: result.error }),
              tone: 'danger'
            })
        })
      }
    })
    if (askOstler.available) {
      list.push({
        id: 'ask-ostler',
        group: t('navigation:commandPalette.create'),
        label: t('ai:askOstler.paletteAsk'),
        icon: Sparkles,
        keywords: keywordList('ai:askOstler.keywords'),
        run: () => {
          setOpen(false)
          askOstler.open()
        }
      })
    }
    list.push({
      id: 'timer:start',
      group: t('navigation:commandPalette.create'),
      label: t('tasks:time.startTimerOn'),
      icon: Timer,
      keywords: keywordList('tasks:time.keywords'),
      run: () => {
        setMode('timer')
        setQuery('')
        setFound({ query: '', results: [] })
        setActiveIndex(0)
        inputRef.current?.focus()
      }
    })
    // "Focus on…" (N3.5): the same task picker, then the length.
    list.push({
      id: 'focus:start',
      group: t('navigation:commandPalette.create'),
      label: t('tasks:focus.focusOn'),
      icon: Target,
      keywords: keywordList('tasks:focus.keywords'),
      run: () => {
        setMode('focus')
        setQuery('')
        setFound({ query: '', results: [] })
        setActiveIndex(0)
        inputRef.current?.focus()
      }
    })
    if (focus.focus && focus.focus.phase !== 'ended') {
      list.push({
        id: 'focus:stop',
        group: t('navigation:commandPalette.create'),
        label:
          focus.focus.phase === 'break' ? t('tasks:focus.endBreak') : t('tasks:focus.stopFocus'),
        icon: Square,
        keywords: keywordList('tasks:focus.keywords'),
        run: () => {
          setOpen(false)
          void focus.stop()
        }
      })
    }
    if (timer.running) {
      const running = timer.running
      list.push({
        id: 'timer:stop',
        group: t('navigation:commandPalette.create'),
        label: t('tasks:time.stopTimerOn', { task: running.workItemTitle }),
        icon: Square,
        keywords: keywordList('tasks:time.keywords'),
        run: () => {
          setOpen(false)
          void timer.stop()
        }
      })
    }
    list.push({
      id: 'new-project',
      group: t('navigation:commandPalette.create'),
      label: t('navigation:commandPalette.newProject'),
      icon: Plus,
      keywords: keywordList('navigation:commandPalette.keywords.create'),
      run: () => {
        setOpen(false)
        onNewProject()
      }
    })
    list.push({
      id: 'open-sample-project',
      group: t('navigation:commandPalette.create'),
      label: t('navigation:commandPalette.openSampleProject'),
      icon: Sparkles,
      keywords: keywordList('navigation:commandPalette.keywords.sampleProject'),
      run: () => {
        setOpen(false)
        void openDemoProject()
      }
    })
    list.push({
      id: 'open-advanced-demo',
      group: t('navigation:commandPalette.create'),
      label: t('navigation:commandPalette.openAdvancedDemo'),
      icon: Sparkles,
      keywords: keywordList('navigation:commandPalette.keywords.sampleProject'),
      run: () => {
        setOpen(false)
        void openDemoProject('advanced')
      }
    })
    if (projects.some((project) => project.demo))
      list.push({
        id: 'remove-demo-projects',
        group: t('navigation:commandPalette.create'),
        label: t('projects:demoRemoval.menu'),
        icon: Trash2,
        keywords: keywordList('navigation:commandPalette.keywords.sampleProject'),
        run: () => {
          setOpen(false)
          void removeDemoProjects()
        }
      })

    for (const output of ['printer', 'pdf'] as const) {
      list.push({
        id: `print-my-week:${output}`,
        group: t('navigation:commandPalette.print'),
        label: t(output === 'printer' ? 'views:myWeek.print' : 'views:myWeek.savePdf'),
        icon: output === 'printer' ? Printer : FileDown,
        keywords: keywordList('navigation:commandPalette.keywords.printMyWeek'),
        run: () => {
          setOpen(false)
          void printMyWeek(output)
        }
      })
    }

    // Your year (N3.6), this year, while Show my progress is on.
    if (showProgress) {
      for (const output of ['printer', 'pdf'] as const) {
        list.push({
          id: `print-year-in-review:${output}`,
          group: t('navigation:commandPalette.print'),
          label: t(
            output === 'printer' ? 'views:yearInReview.print' : 'views:yearInReview.savePdf'
          ),
          icon: output === 'printer' ? Printer : FileDown,
          keywords: keywordList('navigation:commandPalette.keywords.printYearInReview'),
          run: () => {
            setOpen(false)
            void printYearInReview(new Date().getFullYear(), output)
          }
        })
      }
    }

    // Open in new window (N5.8a): Home, and the project view on show.
    const popOuts: { route: string; view: string }[] = [
      { route: homePath(), view: t('navigation:popOut.home') }
    ]
    if (currentProject && currentView) {
      popOuts.push({
        route: projectPath(currentProject.id, currentView),
        view: describePopOutRoute(projectPath(currentProject.id, currentView), projects)
      })
    }
    for (const popOut of popOuts) {
      list.push({
        id: `pop-out:${popOut.route}`,
        group: t('navigation:commandPalette.go'),
        label: t('navigation:popOut.paletteOpen', { view: popOut.view }),
        icon: AppWindow,
        keywords: keywordList('navigation:popOut.paletteKeywords'),
        run: () => {
          setOpen(false)
          void openInNewWindow(popOut.route)
        }
      })
    }

    const globalCtx = viewContext(features, null)
    for (const view of globalViews(globalCtx, 'all')) {
      const to =
        view.id === 'home'
          ? homePath()
          : view.id === 'inbox'
            ? inboxPath()
            : view.id === 'my-work'
              ? myWorkPath()
              : view.id === 'settings'
                ? settingsPath()
                : view.id === 'search'
                  ? searchPath()
                  : view.id === 'timesheet'
                    ? timesheetPath()
                    : view.id === 'workload'
                      ? workloadPath()
                      : view.id === 'team'
                        ? teamPath()
                        : view.id === 'weekly-review'
                          ? weeklyReviewPath()
                          : view.id === 'timeline-overview'
                            ? timelineOverviewPath()
                            : view.id === 'contacts'
                              ? contactsPath()
                              : view.id === 'goals'
                                ? goalsPath()
                                : view.id === 'undo-history'
                                  ? undoHistoryPath()
                                  : view.id === 'help'
                                    ? helpPath()
                                    : agentsDestination(
                                        projects,
                                        currentProject?.id ?? null,
                                        activity.byProject
                                      )
      const keys = 'shortcut' in view && view.shortcut ? shortcut(view.shortcut) : undefined
      list.push({
        id: `global:${view.id}`,
        group: t('navigation:commandPalette.go'),
        label: view.label,
        icon: view.icon,
        // A shortcut a later package builds is not offered yet.
        keys: keys && !keys.since ? keys.keys : undefined,
        keywords: view.keywords,
        run: go(to)
      })
    }

    if (help) {
      const helpCommands: [string, string, LucideIcon, string[], () => void, string?][] = [
        [
          'help:shortcuts',
          t('navigation:commandPalette.keyboardShortcuts'),
          Keyboard,
          keywordList('navigation:commandPalette.keywords.shortcuts'),
          help.showShortcuts,
          shortcut('shortcut-help').keys
        ],
        [
          'help:whats-new',
          t('navigation:commandPalette.whatSNew'),
          Gift,
          keywordList('navigation:commandPalette.keywords.whatsNew'),
          help.showWhatsNew
        ],
        [
          'help:report',
          t('navigation:commandPalette.reportProblem'),
          Bug,
          keywordList('navigation:commandPalette.keywords.report'),
          () => void help.reportProblem()
        ],
        [
          'help:diagnostics',
          t('navigation:commandPalette.copyDiagnostics'),
          Copy,
          keywordList('navigation:commandPalette.keywords.diagnostics'),
          () => void help.copyDiagnostics()
        ],
        ...(tips
          ? [
              [
                'help:tour',
                t('navigation:commandPalette.takeTheTour'),
                Signpost,
                keywordList('navigation:commandPalette.keywords.tour'),
                tips.startTour
              ] as [string, string, LucideIcon, string[], () => void]
            ]
          : [])
      ]
      for (const [id, label, icon, keywords, run, keys] of helpCommands) {
        list.push({
          id,
          group: t('navigation:commandPalette.help'),
          label,
          icon,
          keys,
          keywords,
          run: () => {
            setOpen(false)
            run()
          }
        })
      }
    }

    // In the one grouping (N5.1): each area's projects under its own heading.
    for (const group of groupProjectsByArea(projects, areas ?? [])) {
      const areaName = group.area?.name ?? t('projects:areas.noArea')
      for (const project of group.projects) {
        list.push({
          id: `project:${project.id}`,
          group:
            (areas ?? []).length > 0
              ? t('navigation:commandPalette.projectsInArea', { area: areaName })
              : t('navigation:commandPalette.projects'),
          label: project.name,
          icon: isProjectIcon(project.icon) ? PROJECT_ICON_GLYPHS[project.icon] : FolderKanban,
          keywords: (areas ?? []).length > 0 ? [areaName] : undefined,
          hint: projectFolder(project) ?? t('navigation:commandPalette.noFolder'),
          run: go(projectPath(project.id))
        })
      }
    }

    // Workstreams (sub-projects), below the projects: each opens its project scoped to it.
    for (const project of projects) {
      for (const sub of subprojectsByProject.get(project.id) ?? []) {
        if (sub.archivedAt !== null) continue
        list.push({
          id: `subproject:${sub.id}`,
          group: t('projects:subprojects.workstreams'),
          label: sub.name,
          icon: Layers,
          hint: project.name,
          run: go(subprojectPath(project.id, sub.id))
        })
      }
    }

    for (const project of projects) {
      if (project.id === currentProject?.id) continue
      const projectCtx = viewContext(features, project)
      for (const view of allProjectViews(projectCtx)) {
        list.push({
          id: `view:${project.id}:${view.id}`,
          group: t('navigation:commandPalette.projectViews'),
          label: `${project.name}: ${view.label}`,
          icon: view.icon,
          keywords: view.keywords,
          searchOnly: true,
          run: go(projectPath(project.id, view.id))
        })
      }
      list.push(
        {
          id: `new-task:${project.id}`,
          group: t('navigation:commandPalette.create'),
          label: t('navigation:commandPalette.newTask2', { projectName: project.name }),
          icon: Plus,
          searchOnly: true,
          run: go(projectPath(project.id, undefined, { newTask: '1' }))
        },
        {
          id: `note:${project.id}`,
          group: t('navigation:commandPalette.create'),
          label: t('navigation:commandPalette.newNote', { projectName: project.name }),
          icon: Plus,
          searchOnly: true,
          run: go(projectPath(project.id, 'library', { new: 'note' }))
        }
      )
    }

    const sections = settingsSections(globalCtx)
    for (const section of sections) {
      list.push({
        id: `settings:${section.id}`,
        group: t('navigation:commandPalette.settings'),
        label: t('navigation:commandPalette.settings2', { sectionLabel: section.label }),
        icon: Settings,
        keywords: section.keywords,
        run: go(settingsPath(section.id))
      })
    }

    // A group inside a section ("Connections › Email server"), from the same
    // list the group's own heading comes from.
    for (const entry of paletteSettingsGroups(globalCtx)) {
      const sectionLabel = sections.find((candidate) => candidate.id === entry.section)?.label ?? ''
      list.push({
        id: `settings-group:${entry.id}`,
        group: t('navigation:commandPalette.settings'),
        label: t('navigation:commandPalette.settingsGroup', {
          sectionLabel,
          groupLabel: entry.label
        }),
        icon: Settings,
        keywords: entry.keywords,
        run: () => {
          openSettingsGroup(entry.id)
          navigate(settingsPath(entry.section))
          setOpen(false)
        }
      })
    }

    // Development builds only: the route does not exist in production.
    if (import.meta.env.DEV) {
      list.push({
        id: 'dev:ui',
        group: t('navigation:commandPalette.developer'),
        label: t('navigation:commandPalette.developerUiGallery'),
        icon: Settings,
        run: go('/dev/ui')
      })
    }

    for (const view of savedViews) {
      const project = projects.find((candidate) => candidate.id === view.projectId)
      if (!project) continue
      list.push({
        id: `saved-view:${view.id}`,
        group: t('navigation:commandPalette.savedViews'),
        label: t('navigation:commandPalette.openView', {
          viewName: view.name,
          projectName: project.name
        }),
        icon: Layers,
        hint: SAVED_VIEW_TYPE_LABELS[view.viewType],
        keywords: keywordList('navigation:commandPalette.keywords.savedView'),
        searchOnly: true,
        run: go(projectPath(project.id, view.viewType, { view: view.id }))
      })
    }
    return list
  }, [
    open,
    projects,
    subprojectsByProject,
    areas,
    savedViews,
    navigate,
    features,
    currentProject,
    currentView,
    openInNewWindow,
    activity.byProject,
    openDemoProject,
    removeDemoProjects,
    printMyWeek,
    printYearInReview,
    showProgress,
    help,
    tips,
    timer,
    focus,
    askOstler,
    pins,
    openPin
  ])

  /** Content results, grouped by type in the order search ranks the types' best. */
  const contentCommands = useMemo<Command[]>(() => {
    if (!trimmed || found.query !== trimmed) return []
    const groups = new Map<string, Command[]>()
    for (const result of found.results) {
      const kind = SEARCH_TYPES[result.type]
      const project = projects.find((candidate) => candidate.id === result.projectId)
      const place = project
        ? projectAndSubprojectName(project.name, subprojectById(result.subprojectId)?.name ?? null)
        : ''
      const entry: Command = {
        id: `found:${result.type}:${result.id}`,
        group: kind.group,
        label:
          result.type === 'comment'
            ? t('navigation:commandPalette.comment', { resultTitle: result.title })
            : result.title,
        icon: kind.icon,
        // A task's ID (N9.8a) beside its project's name.
        hint: joinSentences([
          result.inTriage && t('tasks:triage.badge'),
          result.key
            ? t('tasks:taskId.withProject', {
                id: taskIdLabel(result.key),
                project: place
              })
            : place || undefined
        ]),
        snippet: result.snippet,
        run: () => {
          navigate(searchResultPath(result))
          setOpen(false)
        }
      }
      groups.set(kind.group, [...(groups.get(kind.group) ?? []), entry])
    }
    return [
      ...[...groups.values()].flat(),
      {
        id: 'see-all',
        group: t('navigation:commandPalette.search'),
        label: t('navigation:commandPalette.seeAllResults', { trimmed }),
        icon: Search,
        run: () => {
          navigate(searchPath(trimmed))
          setOpen(false)
        }
      },
      // What was typed, as a question for Ostler AI (N8.3a).
      ...(askOstler.available
        ? [
            {
              id: 'ask-ostler:typed',
              group: t('navigation:commandPalette.search'),
              label: t('ai:askOstler.paletteAskAbout', { question: trimmed }),
              icon: Sparkles,
              run: () => {
                setOpen(false)
                askOstler.open(trimmed)
              }
            }
          ]
        : [])
    ]
  }, [trimmed, found, projects, subprojectById, navigate, setOpen, askOstler])

  /** The task picker's results: starting a timer on one closes the palette. */
  const timerCommands = useMemo<Command[]>(() => {
    if (mode !== 'timer' || !trimmed || found.query !== trimmed) return []
    return found.results
      .filter((result) => result.type === 'task')
      .map((result) => ({
        id: `timer-task:${result.id}`,
        group: t('tasks:time.startTimerOn'),
        label: result.title,
        icon: Timer,
        hint: projects.find((candidate) => candidate.id === result.projectId)?.name,
        run: () => {
          setOpen(false)
          void timer.start(result.projectId, result.id)
        }
      }))
  }, [mode, trimmed, found, projects, setOpen, timer])

  /** "Focus on…" (N3.5): picking a task closes the palette and asks for the length. */
  const focusCommands = useMemo<Command[]>(() => {
    if (mode !== 'focus' || !trimmed || found.query !== trimmed) return []
    return found.results
      .filter((result) => result.type === 'task')
      .map((result) => ({
        id: `focus-task:${result.id}`,
        group: t('tasks:focus.focusOn'),
        label: result.title,
        icon: Target,
        hint: projects.find((candidate) => candidate.id === result.projectId)?.name,
        run: () => {
          setOpen(false)
          focus.ask({ projectId: result.projectId, workItemId: result.id, title: result.title })
        }
      }))
  }, [mode, trimmed, found, projects, setOpen, focus])

  /** The task template picker (N2.1): choosing one opens New task, filled from it. */
  const templateCommands = useMemo<Command[]>(() => {
    if (mode !== 'template' || !currentProject) return []
    const needle = trimmed.toLowerCase()
    return taskTemplates
      .filter((template) => !needle || template.name.toLowerCase().includes(needle))
      .map((template) => ({
        id: `task-template:${template.id}`,
        group: t('navigation:commandPalette.newTaskFromTemplate'),
        label: template.name,
        icon: LayoutTemplate,
        hint:
          template.projectId === null ? t('tasks:taskTemplates.everyProject') : currentProject.name,
        run: () => {
          navigate(
            projectPath(currentProject.id, undefined, { newTask: '1', taskTemplate: template.id })
          )
          setOpen(false)
        }
      }))
  }, [mode, trimmed, taskTemplates, currentProject, navigate, setOpen])

  /** The "Pin…" picker (N5.2a): an item or view to pin to the sidebar. */
  const pinPickCommands = useMemo<Command[]>(() => {
    if (mode !== 'pin') return []
    const needle = trimmed.toLowerCase()
    const group = t('common:pins.pinToSidebar')
    const projectName = (id: string | null) => projects.find((p) => p.id === id)?.name
    const pinIt = (target: PinTarget) => () => {
      setOpen(false)
      void pins.pin('sidebar', target)
    }
    const fromSearch: Command[] =
      trimmed && found.query === trimmed
        ? found.results.flatMap((result): Command[] =>
            result.type === 'task' ||
            result.type === 'milestone' ||
            result.type === 'decision' ||
            result.type === 'library'
              ? [
                  {
                    id: `pin-pick:${result.type}:${result.id}`,
                    group,
                    label: result.title,
                    icon: SEARCH_TYPES[result.type].icon,
                    hint: projectName(result.projectId),
                    run: pinIt({
                      kind: result.type,
                      targetId: result.id,
                      projectId: result.projectId,
                      title: result.title
                    })
                  }
                ]
              : []
          )
        : []
    const views: Command[] = savedViews
      .filter((view) => view.projectId && (!needle || view.name.toLowerCase().includes(needle)))
      .map((view) => ({
        id: `pin-pick:saved-view:${view.id}`,
        group,
        label: view.name,
        icon: Layers,
        hint: projectName(view.projectId),
        run: pinIt({
          kind: 'saved-view',
          targetId: view.id,
          projectId: view.projectId!,
          title: view.name
        })
      }))
    const tabs: Command[] = currentProject
      ? allProjectViews(viewContext(features, currentProject))
          .filter((view) => !needle || view.label.toLowerCase().includes(needle))
          .map((view) => ({
            id: `pin-pick:project-view:${view.id}`,
            group,
            label: `${currentProject.name}: ${view.label}`,
            icon: view.icon,
            run: pinIt({
              kind: 'project-view',
              targetId: view.id,
              projectId: currentProject.id,
              title: view.label
            })
          }))
      : []
    return [...fromSearch, ...views, ...tabs]
  }, [mode, trimmed, found, savedViews, currentProject, features, projects, pins, setOpen])

  const results = useMemo(() => {
    if (mode === 'pin') return pinPickCommands
    if (mode === 'timer') return timerCommands
    if (mode === 'focus') return focusCommands
    if (mode === 'template') return templateCommands
    const needle = query.trim().toLowerCase()
    // No query: navigation only; records and every project's views would
    // otherwise bury it.
    if (!needle) return commands.filter((command) => !command.searchOnly).slice(0, 40)
    const matches = commands.filter((command) =>
      [command.label, command.hint ?? '', ...(command.keywords ?? [])]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
    // A typed task ID (N9.8a) puts its task first, so Enter opens it.
    const typedKey = parseTaskKey(trimmed)
    const keyHit = typedKey
      ? contentCommands.find(
          (command) =>
            command.id === `found:task:${keyResultId(found.results, typedKey)}` &&
            found.query === trimmed
        )
      : undefined
    if (keyHit)
      return [keyHit, ...matches.slice(0, 25), ...contentCommands.filter((c) => c !== keyHit)]
    return [...matches.slice(0, 25), ...contentCommands]
  }, [
    trimmed,
    found,
    commands,
    contentCommands,
    query,
    mode,
    timerCommands,
    focusCommands,
    templateCommands,
    pinPickCommands
  ])

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, results])

  const onInputKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => (results.length ? (index + 1) % results.length : 0))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) =>
        results.length ? (index - 1 + results.length) % results.length : 0
      )
    } else if (event.key === 'Enter') {
      event.preventDefault()
      results[activeIndex]?.run()
    }
  }

  const optionId = (index: number) => `${listId}-option-${index}`
  const needle = query.trim()

  let lastGroup = ''
  return (
    <Dialog
      open={open}
      onClose={close}
      title={t('navigation:commandPalette.commandPalette')}
      className="palette"
      initialFocusRef={inputRef}
      footer={
        <div className="palette__keys" aria-hidden="true">
          <span>
            <Kbd shortcut="↑" /> <Kbd shortcut="↓" /> {t('navigation:commandPalette.move')}
          </span>
          <span>
            <Kbd shortcut="Enter" /> {t('navigation:commandPalette.open')}
          </span>
          <span>
            <Kbd shortcut="Esc" /> {t('navigation:commandPalette.close')}
          </span>
        </div>
      }
    >
      <SearchField
        ref={inputRef}
        label={t('navigation:commandPalette.commandPaletteSearch')}
        placeholder={
          mode === 'focus'
            ? t('tasks:focus.findTask')
            : mode === 'timer'
              ? t('tasks:time.findTaskToTime')
              : mode === 'template'
                ? t('navigation:commandPalette.findTaskTemplate')
                : mode === 'pin'
                  ? t('common:pins.paletteFindToPin')
                  : t('navigation:commandPalette.goProjectViewSetting')
        }
        value={query}
        role="combobox"
        aria-expanded
        aria-controls={listId}
        aria-activedescendant={results[activeIndex] ? optionId(activeIndex) : undefined}
        onChange={(event) => {
          setQuery(event.target.value)
          setActiveIndex(0)
        }}
        onKeyDown={onInputKeyDown}
      />
      <ul
        id={listId}
        className="palette__results"
        role="listbox"
        aria-label={t('navigation:commandPalette.results')}
      >
        {results.length === 0 && (
          <li className="palette__empty" role="presentation">
            {(mode === 'timer' || mode === 'focus') && !trimmed
              ? t('tasks:time.typeTaskName')
              : mode === 'template' && !trimmed
                ? t('navigation:commandPalette.noTaskTemplates')
                : t('navigation:commandPalette.noMatches')}
          </li>
        )}
        {results.map((command, index) => {
          const heading = command.group === lastGroup ? null : command.group
          lastGroup = command.group
          return (
            <Fragment key={command.id}>
              {heading && (
                <li className="palette__group" role="presentation">
                  {heading}
                </li>
              )}
              <li
                id={optionId(index)}
                ref={index === activeIndex ? activeRef : undefined}
                role="option"
                aria-selected={index === activeIndex}
                className="palette__item"
                onMouseMove={() => setActiveIndex(index)}
                onClick={command.run}
              >
                <Icon icon={command.icon} className="palette__icon" />
                {command.snippet ? (
                  <span className="palette__found">
                    <span className="palette__label">
                      <Highlight text={command.label} needle={needle} />
                    </span>
                    {command.snippet.length > 0 && (
                      <span className="palette__snippet">
                        <Snippet parts={command.snippet} />
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="palette__label">
                    <Highlight text={command.label} needle={needle} />
                  </span>
                )}
                {command.hint && <span className="palette__hint">{command.hint}</span>}
                {command.keys && <Kbd shortcut={command.keys} className="palette__kbd" />}
              </li>
            </Fragment>
          )
        })}
      </ul>
    </Dialog>
  )
}

/** The text with each case-insensitive match of the search marked. */
export function Highlight({ text, needle }: { text: string; needle: string }) {
  if (!needle) return <>{text}</>
  // Lowercasing can change a character's length ("İ" becomes two), so each
  // position in the lowercased text keeps where its character starts and ends in `text`.
  let lower = ''
  const starts: number[] = []
  const ends: number[] = []
  let index = 0
  for (const char of text) {
    const lowered = char.toLowerCase()
    lower += lowered
    for (let unit = 0; unit < lowered.length; unit++) {
      starts.push(index)
      ends.push(index + char.length)
    }
    index += char.length
  }
  const target = needle.toLowerCase()
  const parts: Array<{ text: string; match: boolean }> = []
  let from = 0
  let fromLower = 0
  for (let at = lower.indexOf(target); at !== -1; at = lower.indexOf(target, fromLower)) {
    const start = Math.max(starts[at], from)
    const end = ends[at + target.length - 1]
    if (start > from) parts.push({ text: text.slice(from, start), match: false })
    if (end > start) parts.push({ text: text.slice(start, end), match: true })
    from = Math.max(end, from)
    fromLower = at + target.length
  }
  if (from < text.length) parts.push({ text: text.slice(from), match: false })
  return (
    <>
      {parts.map((part, index) =>
        part.match ? (
          <mark key={index}>{part.text}</mark>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        )
      )}
    </>
  )
}
