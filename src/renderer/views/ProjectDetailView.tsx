import React, { useState, useEffect, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { format, formatDistanceToNow } from 'date-fns';
import {
  WatchedProject,
  GitProjectState,
  HarnessProjectState,
  WatchEvent,
  GitCommit,
} from '@shared/nexus-api';
import { useNexus } from '../context/NexusContext';
import './ProjectDetailView.css';

export function ProjectDetailView() {
  const { id } = useParams<{ id: string }>();
  const { projects, refreshProjects } = useNexus();

  const [project, setProject] = useState<WatchedProject | null>(null);
  const [gitState, setGitState] = useState<GitProjectState | null>(null);
  const [recentCommits, setRecentCommits] = useState<GitCommit[]>([]);
  const [harnessState, setHarnessState] = useState<HarnessProjectState | null>(null);
  const [activities, setActivities] = useState<WatchEvent[]>([]);

  const [notes, setNotes] = useState('');
  const [isEditingNotes, setIsEditingNotes] = useState(false);

  const loadProjectData = useCallback(async () => {
    if (!id) return;
    const found = projects.find((p) => p.id === id);
    if (found) {
      setProject(found);
      if (!isEditingNotes) {
        setNotes(found.notes || '');
      }
    }

    try {
      const gitRes = await window.nexusAPI.getGitState(id);
      if (gitRes.ok) {
        setGitState(gitRes.value);
        setRecentCommits(gitRes.value.recentCommits || []);
      }

      const harnessRes = await window.nexusAPI.getHarnessState(id);
      if (harnessRes.ok) {
        setHarnessState(harnessRes.value);
      }

      const eventsRes = await window.nexusAPI.getRecentEvents({ projectId: id, limit: 50 });
      if (eventsRes.ok) {
        setActivities(eventsRes.value);
      }
    } catch (e) {
      console.error('Failed to load project details', e);
    }
  }, [id, projects, isEditingNotes]);

  useEffect(() => {
    if (id) {
      loadProjectData();
      const interval = setInterval(loadProjectData, 15000);
      return () => clearInterval(interval);
    }
  }, [id, loadProjectData]);

  const handleSaveNotes = async () => {
    if (project) {
      const res = await window.nexusAPI.updateProject(project.id, { notes });
      if (res.ok) {
        setProject(res.value);
        refreshProjects();
      }
      setIsEditingNotes(false);
    }
  };

  const handleOpenInExplorer = () => {
    if (project) {
      window.nexusAPI.openInExplorer(project.path);
    }
  };

  if (!project) return <div className="nexus-project-detail-loading">Loading project...</div>;

  return (
    <div className="nexus-project-detail-container">
      <header className="nexus-project-detail-header">
        <div className="nexus-project-detail-title-row">
          <span
            className="nexus-project-detail-dot"
            style={{ backgroundColor: project.color || '#3b82f6' }}
          ></span>
          <h1>{project.name}</h1>
          <div className="nexus-project-detail-badges">
            {project.tags?.map((t: string) => (
              <span key={t} className="nexus-project-detail-badge">
                {t}
              </span>
            ))}
          </div>
        </div>

        <div
          className="nexus-project-detail-path"
          onClick={handleOpenInExplorer}
          title="Click to open in Explorer"
        >
          {project.path}
        </div>

        <div className="nexus-project-detail-notes">
          {isEditingNotes ? (
            <div className="nexus-project-detail-notes-edit">
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Add project notes here..."
              />
              <div className="nexus-project-detail-notes-actions">
                <button onClick={handleSaveNotes} className="nexus-project-detail-btn-primary">
                  Save
                </button>
                <button
                  onClick={() => {
                    setNotes(project.notes || '');
                    setIsEditingNotes(false);
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="nexus-project-detail-notes-display" onClick={() => setIsEditingNotes(true)}>
              {project.notes ? (
                <p>{project.notes}</p>
              ) : (
                <p className="nexus-project-detail-empty-notes">Click to add notes...</p>
              )}
            </div>
          )}
        </div>
      </header>

      <div className="nexus-project-detail-grid">
        <div className="nexus-project-detail-col-left">
          <div className="nexus-project-detail-card">
            <h2>Git Status</h2>
            {gitState && gitState.isGitRepo ? (
              <div className="nexus-project-detail-git">
                <div className="nexus-project-detail-git-branch">
                  <span className="nexus-project-detail-icon">ᚠ</span> {gitState.currentBranch || 'N/A'}
                </div>

                <div className="nexus-project-detail-git-stats">
                  <div className="nexus-project-detail-git-stat">
                    <span className="label">Modified</span>
                    <span
                      className={`value ${gitState.workingTreeStatus.modified > 0 ? 'warning' : ''}`}
                    >
                      {gitState.workingTreeStatus.modified}
                    </span>
                  </div>
                  <div className="nexus-project-detail-git-stat">
                    <span className="label">Untracked</span>
                    <span
                      className={`value ${gitState.workingTreeStatus.untracked > 0 ? 'info' : ''}`}
                    >
                      {gitState.workingTreeStatus.untracked}
                    </span>
                  </div>
                  <div className="nexus-project-detail-git-stat">
                    <span className="label">Staged</span>
                    <span
                      className={`value ${gitState.workingTreeStatus.staged > 0 ? 'success' : ''}`}
                    >
                      {gitState.workingTreeStatus.staged}
                    </span>
                  </div>
                  <div className="nexus-project-detail-git-stat">
                    <span className="label">Conflicted</span>
                    <span
                      className={`value ${gitState.workingTreeStatus.conflicted > 0 ? 'danger' : ''}`}
                    >
                      {gitState.workingTreeStatus.conflicted}
                    </span>
                  </div>
                </div>

                {recentCommits.length > 0 && (
                  <div className="nexus-project-detail-commits">
                    <h3>Recent Commits</h3>
                    <ul className="nexus-project-detail-commit-list">
                      {recentCommits.map((c) => (
                        <li key={c.hash}>
                          <span className="nexus-project-detail-commit-hash">
                            {c.abbreviatedHash || c.hash.substring(0, 7)}
                          </span>
                          <span className="nexus-project-detail-commit-msg" title={c.message}>
                            {c.message}
                          </span>
                          <span className="nexus-project-detail-commit-time">
                            {c.date ? formatDistanceToNow(new Date(c.date)) + ' ago' : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <p className="nexus-project-detail-empty">No Git repository detected.</p>
            )}
          </div>

          {harnessState && harnessState.hasHarness ? (
            <div className="nexus-project-detail-card">
              <h2>Agent Harness</h2>

              <div className="nexus-project-detail-agent-section">
                <h3>Active Sessions</h3>
                {harnessState.activeSessions.length > 0 ? (
                  <ul className="nexus-project-detail-session-list">
                    {harnessState.activeSessions.map((s) => (
                      <li key={s.id}>
                        <div className="nexus-project-detail-session-info">
                          <strong>{s.title}</strong>
                          <span className="nexus-project-detail-session-status">{s.statusNote || 'Running'}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="nexus-project-detail-empty">No active sessions.</p>
                )}
              </div>

              <div className="nexus-project-detail-agent-section">
                <h3>Task Queue</h3>
                {harnessState.taskQueue.length > 0 ? (
                  <ul className="nexus-project-detail-task-list">
                    {harnessState.taskQueue.map((t) => (
                      <li key={t.id} className={`nexus-project-detail-task-${t.status}`}>
                        <span className="nexus-project-detail-task-desc">{t.title}</span>
                        <div className="nexus-project-detail-task-meta">
                          <span className={`nexus-project-detail-task-badge ${t.status}`}>
                            {t.status}
                          </span>
                          {t.claimedBy && (
                            <span className="nexus-project-detail-task-owner">
                              by {t.claimedBy}
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="nexus-project-detail-empty">Queue is empty.</p>
                )}
              </div>

              <div className="nexus-project-detail-agent-section">
                <h3>File Presence</h3>
                {harnessState.filePresence.length > 0 ? (
                  <ul className="nexus-project-detail-file-list">
                    {harnessState.filePresence.map((f) => (
                      <li key={f.path}>
                        <span className="nexus-project-detail-file-path">{f.path}</span>
                        <span className={`nexus-project-detail-file-type ${f.type}`}>{f.type}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="nexus-project-detail-empty">No locked or checked out files.</p>
                )}
              </div>
            </div>
          ) : (
            <div className="nexus-project-detail-card">
              <h2>Agent Harness</h2>
              <p className="nexus-project-detail-empty">
                No agent harness configured for this project.
              </p>
            </div>
          )}
        </div>

        <div className="nexus-project-detail-col-right">
          <div className="nexus-project-detail-card">
            <h2>Project Statistics</h2>
            <div className="nexus-project-detail-stats">
              <div className="nexus-project-detail-stat-box">
                <span className="label">Events (Recent)</span>
                <span className="value">{activities.length}</span>
              </div>
              <div className="nexus-project-detail-stat-box">
                <span className="label">Watcher Status</span>
                <span className="value status-active">
                  {project.enabled ? 'Active' : 'Paused'}
                </span>
              </div>
            </div>

            <div className="nexus-project-detail-category-stats">
              <h3>Events by Category</h3>
              <table className="nexus-project-detail-table">
                <tbody>
                  <tr>
                    <td>Source</td>
                    <td>{activities.filter((a) => a.category === 'source').length}</td>
                  </tr>
                  <tr>
                    <td>Config</td>
                    <td>{activities.filter((a) => a.category === 'config').length}</td>
                  </tr>
                  <tr>
                    <td>Documentation</td>
                    <td>{activities.filter((a) => a.category === 'documentation').length}</td>
                  </tr>
                  <tr>
                    <td>Build</td>
                    <td>{activities.filter((a) => a.category === 'build').length}</td>
                  </tr>
                  <tr>
                    <td>Other</td>
                    <td>
                      {
                        activities.filter(
                          (a) =>
                            !['source', 'config', 'documentation', 'build'].includes(a.category)
                        ).length
                      }
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="nexus-project-detail-card">
            <h2>Recent File Activity</h2>
            {activities.length > 0 ? (
              <div className="nexus-project-detail-activity-feed">
                {activities.map((a, i) => (
                  <div key={a.id || i} className="nexus-project-detail-activity-item">
                    <div
                      className={`nexus-project-detail-activity-icon type-${a.type}`}
                    ></div>
                    <div className="nexus-project-detail-activity-content">
                      <div
                        className="nexus-project-detail-activity-path"
                        title={a.relativePath}
                      >
                        {a.relativePath}
                      </div>
                      <div className="nexus-project-detail-activity-meta">
                        <span className="nexus-project-detail-activity-type">{a.type}</span>
                        <span className="nexus-project-detail-activity-time">
                          {format(new Date(a.timestamp), 'HH:mm:ss')}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="nexus-project-detail-empty">No recent activity.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
