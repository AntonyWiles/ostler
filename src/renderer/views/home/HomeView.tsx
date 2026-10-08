import { useEffect, useState } from 'react'
import type { RendererProject } from '@shared/nexus-api'
import { projectFolder } from '@shared/project-folder'
import { useNexus } from '../../context/NexusContext'
import { useFeatures } from '../../navigation/features'
import { projectPath, taskPath } from '../../navigation/paths'
import { PortfolioView } from '../planning/PortfolioView'
import { EmptyState, Section, Skeleton } from '../../ui'
import { FolderKanban } from '../../ui/icons'
import { NeedsYouList, type NeedsYouItem } from '../../components/NeedsYouList'
import './HomeView.css'

/**
 * Home, the start page (information-architecture.md, "Home and Inbox"): a
 * greeting with the date, what needs you across every project, and the
 * projects. A placeholder that P5.6 completes with Today and Upcoming; it is
 * built from the calls that already exist.
 */
export function HomeView() {
  const { projects, loading } = useNexus()
  const features = useFeatures()
  const needsYou = useNeedsYou(projects, features.agents)

  return (
    <div className="nexus-home">
      <header className="nexus-home-header">
        <h1>{greeting(new Date())}</h1>
        <p>
          {new Date().toLocaleDateString(undefined, {
            weekday: 'long',
            day: 'numeric',
            month: 'long'
          })}
        </p>
      </header>

      {!loading && projects.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="Add a project to begin"
          description="A project holds tasks, milestones, decisions and documents. Use New project in the sidebar to create one."
        />
      ) : (
        <>
          <Section title="Needs you">
            {needsYou === null ? (
              <Skeleton lines={3} />
            ) : needsYou.length === 0 ? (
              <p className="nexus-home-quiet">Nothing is waiting for you.</p>
            ) : (
              <NeedsYouList items={needsYou} />
            )}
          </Section>

          <Section title="Projects">
            <PortfolioView projects={projects} />
          </Section>
        </>
      )}
    </div>
  )
}

/** "Good morning" and so on, by the hour. */
export function greeting(now: Date): string {
  const hour = now.getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

/**
 * Blocked tasks in every project, and, while agents are on, agent questions
 * and sessions waiting for review. Reloaded when planning or agent state
 * changes. Null until the first load.
 */
function useNeedsYou(projects: RendererProject[], agents: boolean): NeedsYouItem[] | null {
  const [items, setItems] = useState<NeedsYouItem[] | null>(null)

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const load = async () => {
      const batches = await Promise.all(
        projects.map((project) => needsYouFor(project, agents && projectFolder(project) !== null))
      )
      if (!cancelled) setItems(batches.flat())
    }
    void load()
    const unsubscribe = window.nexusAPI.onProjectStateChange((update) => {
      if (update.field !== 'planning' && update.field !== 'harness') return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void load(), 500)
    })
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      unsubscribe()
    }
  }, [projects, agents])

  return items
}

async function needsYouFor(project: RendererProject, agents: boolean): Promise<NeedsYouItem[]> {
  const base = { context: project.name, color: project.color }
  const [itemsResult, harnessResult] = await Promise.all([
    window.nexusAPI.getPlanningWorkItems(project.id),
    agents ? window.nexusAPI.getHarnessState(project.id) : Promise.resolve(null)
  ])
  const found: NeedsYouItem[] = []
  if (itemsResult.ok) {
    for (const item of itemsResult.value) {
      if (item.status !== 'blocked') continue
      found.push({
        ...base,
        id: `blocked:${item.id}`,
        kind: 'blocked',
        title: item.title,
        to: taskPath(project.id, item.id)
      })
    }
  }
  if (harnessResult?.ok) {
    const agentsView = projectPath(project.id, 'agents')
    for (const question of harnessResult.value.questions) {
      if (question.status !== 'pending') continue
      found.push({
        ...base,
        id: `question:${question.id}`,
        kind: 'question',
        title: question.question,
        to: agentsView
      })
    }
    for (const session of harnessResult.value.reviewSessions) {
      found.push({
        ...base,
        id: `review:${session.id}`,
        kind: 'review',
        title: session.title,
        to: agentsView
      })
    }
  }
  return found
}
