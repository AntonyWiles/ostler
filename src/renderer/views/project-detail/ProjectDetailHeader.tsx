import React, { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { WatchedProject } from '@shared/nexus-api'

interface ProjectDetailHeaderProps {
  id: string
  project: WatchedProject
  setProject: React.Dispatch<React.SetStateAction<WatchedProject | null>>
  refreshProjects: () => void
}

export function ProjectDetailHeader({
  id,
  project,
  setProject,
  refreshProjects
}: ProjectDetailHeaderProps) {
  const navigate = useNavigate()
  const [notes, setNotes] = useState('')
  const [isEditingNotes, setIsEditingNotes] = useState(false)

  useEffect(() => {
    if (project) {
      setNotes(project.notes || '')
    }
  }, [project])

  const handleSaveNotes = async () => {
    if (!id) return
    const result = await window.nexusAPI.updateProject(id, { notes })
    if (result.ok) {
      setProject(result.value)
      setIsEditingNotes(false)
      refreshProjects()
    }
  }

  const handleOpenInExplorer = async () => {
    if (project?.path) {
      await window.nexusAPI.openInExplorer(project.path)
    }
  }

  return (
    <div className="nexus-project-detail-header">
      <button className="nexus-project-detail-back" onClick={() => navigate('/projects')}>
        ← Back to Projects
      </button>
      <div className="nexus-project-detail-title-row">
        <div className="nexus-project-detail-title-wrapper">
          <span
            className="nexus-project-detail-color-badge"
            style={{ backgroundColor: project.color }}
          />
          <h1 className="nexus-project-detail-title">{project.name}</h1>
          {project.tags && project.tags.length > 0 && (
            <div className="nexus-project-detail-tags">
              {project.tags.map((tag) => (
                <span key={tag} className="nexus-project-detail-tag">
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="nexus-project-detail-path-row">
        <span className="nexus-project-detail-path" title={project.path}>
          {project.path}
        </span>
        <button
          className="nexus-project-detail-path-button"
          onClick={handleOpenInExplorer}
          title="Open folder in File Explorer"
        >
          📂 Open in Explorer
        </button>
      </div>

      <div className="nexus-project-detail-notes-section">
        {isEditingNotes ? (
          <div className="nexus-project-detail-notes-edit">
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add notes about this project..."
              rows={3}
            />
            <div className="nexus-project-detail-notes-actions">
              <button
                className="nexus-project-detail-btn-secondary"
                onClick={() => {
                  setNotes(project.notes || '')
                  setIsEditingNotes(false)
                }}
              >
                Cancel
              </button>
              <button className="nexus-project-detail-btn-primary" onClick={handleSaveNotes}>
                Save Notes
              </button>
            </div>
          </div>
        ) : (
          <div
            className="nexus-project-detail-notes-display"
            onClick={() => setIsEditingNotes(true)}
          >
            <span className="nexus-project-detail-notes-icon">📝</span>
            <span className="nexus-project-detail-notes-text">
              {project.notes ? (
                project.notes
              ) : (
                <span className="nexus-project-detail-notes-placeholder">
                  Click to add notes...
                </span>
              )}
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
