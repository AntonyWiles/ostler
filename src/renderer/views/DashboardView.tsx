import React, { useEffect, useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useNexus } from '../context/NexusContext'
import { GitProjectState, HarnessProjectState } from '@shared/nexus-api'
import { ProjectCard } from '../components/ProjectCard'
import { ActivityFeed } from '../components/ActivityFeed'
import { SparklineChart } from '../components/SparklineChart'
import './DashboardView.css'

export const DashboardView: React.FC = () => {
  const { projects, recentEvents } = useNexus()
  const navigate = useNavigate()

  const [gitStates, setGitStates] = useState<Record<string, GitProjectState | null>>({})
  const [harnessStates, setHarnessStates] = useState<Record<string, HarnessProjectState | null>>({})

  useEffect(() => {
    const fetchStates = async () => {
      for (const project of projects) {
        try {
          const gitRes = await window.nexusAPI.getGitState(project.id)
          if (gitRes.ok) {
            setGitStates((prev) => ({ ...prev, [project.id]: gitRes.value }))
          }

          const harnessRes = await window.nexusAPI.getHarnessState(project.id)
          if (harnessRes.ok) {
            setHarnessStates((prev) => ({ ...prev, [project.id]: harnessRes.value }))
          }
        } catch (error) {
          console.error(`Failed to fetch state for project ${project.id}:`, error)
        }
      }
    }

    fetchStates()
    const interval = setInterval(fetchStates, 30000) // refresh every 30 seconds
    return () => clearInterval(interval)
  }, [projects])

  useEffect(
    () =>
      window.nexusAPI.onProjectStateChange((update) => {
        if (update.field !== 'harness') return
        setHarnessStates((previous) => ({
          ...previous,
          [update.projectId]: update.data as HarnessProjectState
        }))
      }),
    []
  )

  const sparklineData = useMemo(() => {
    const data = new Array(24).fill(0)
    const now = Date.now()
    recentEvents.forEach((event) => {
      const diffMs = now - event.timestamp
      const hoursAgo = Math.floor(diffMs / (1000 * 60 * 60))
      if (hoursAgo >= 0 && hoursAgo < 24) {
        data[23 - hoursAgo]++
      }
    })
    return data
  }, [recentEvents])

  const eventsToday = useMemo(() => {
    const startOfDay = new Date().setHours(0, 0, 0, 0)
    return recentEvents.filter((e) => e.timestamp >= startOfDay).length
  }, [recentEvents])

  return (
    <div className="nexus-dashboard-view">
      <header className="dashboard-header">
        <div className="dashboard-header-title">
          <h1>Dashboard</h1>
          <div className="dashboard-event-rate">
            <SparklineChart data={sparklineData} />
            <span className="rate-text">{eventsToday} events today</span>
          </div>
        </div>
      </header>

      <section className="dashboard-projects-section">
        <h2>Monitored Projects</h2>
        <div className="projects-grid">
          {projects.map((project) => {
            const projectEvents = recentEvents.filter((e) => e.projectId === project.id)
            const eventsLast24h = projectEvents.filter(
              (e) => Date.now() - e.timestamp < 24 * 60 * 60 * 1000
            ).length

            return (
              <ProjectCard
                key={project.id}
                project={project}
                gitState={gitStates[project.id]}
                harnessState={harnessStates[project.id]}
                eventCount={eventsLast24h}
                onOpen={() => navigate(`/project/${project.id}`)}
                onPlan={() => navigate(`/planning?project=${project.id}`)}
              />
            )
          })}
          {projects.length === 0 && (
            <div className="no-projects">No projects monitored yet. Add one from the Settings.</div>
          )}
        </div>
      </section>

      <section className="dashboard-activity-section">
        <h2>Recent Activity</h2>
        <div className="activity-container">
          <ActivityFeed events={recentEvents} projects={projects} maxItems={50} />
        </div>
      </section>

      <footer className="dashboard-footer">
        <div className="stat-item">
          <span className="stat-label">Total Projects:</span>
          <span className="stat-value">{projects.length}</span>
        </div>
        <div className="stat-item">
          <span className="stat-label">Active Watchers:</span>
          <span className="stat-value">{projects.filter((p) => p.enabled).length}</span>
        </div>
        <div className="stat-item">
          <span className="stat-label">Total Events Today:</span>
          <span className="stat-value">{eventsToday}</span>
        </div>
      </footer>
    </div>
  )
}
