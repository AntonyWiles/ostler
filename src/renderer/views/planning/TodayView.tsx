import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { BlockersPanel } from './BlockersPanel'
import { AgentQuestionsPanel } from './AgentQuestionsPanel'

/** A brief older than this describes a project state the board has likely left behind. */
const BRIEF_STALE_AFTER_MS = 24 * 60 * 60 * 1000

export function TodayView({ ws }: { ws: PlanningWorkspace }) {
  // A brief is a snapshot, but it reads as a live statement of fact. One left
  // for a day claimed the project had no goals or work items, and that every
  // agent slot was idle, while the same screen showed otherwise.
  const briefStale = ws.projectBrief
    ? Date.now() - new Date(ws.projectBrief.generatedAt).getTime() > BRIEF_STALE_AFTER_MS
    : false

  return (
    <section className="nexus-planning-today" aria-label="Today coordinator view">
      <div className="nexus-planning-today-grid">
        <article className="nexus-planning-focus nexus-planning-focus--attention">
          <header>
            <div>
              <span className="nexus-planning-eyebrow">HUMAN ATTENTION</span>
              <h2>Needs a decision</h2>
            </div>
            <strong>
              {ws.blockedNow.length + ws.pendingQuestions.length + ws.reviewSessions.length}
            </strong>
          </header>
          <div className="nexus-planning-focus-list">
            {ws.blockedNow.map((item) => (
              <button key={item.id} onClick={() => ws.openWorkItem(item)}>
                <span className="nexus-planning-focus-signal nexus-planning-focus-signal--blocked" />
                <span>
                  <strong>{item.title}</strong>
                  <small>Blocked planning work</small>
                </span>
              </button>
            ))}
            {ws.pendingQuestions.map((question) => (
              <div key={question.id} className="nexus-planning-focus-static">
                <span className="nexus-planning-focus-signal nexus-planning-focus-signal--question" />
                <span>
                  <strong>{question.question}</strong>
                  <small>Answer below</small>
                </span>
              </div>
            ))}
            {ws.reviewSessions.map((session) => (
              <button
                key={session.id}
                type="button"
                onClick={() => ws.openSessionWorkItem(session)}
              >
                <span className="nexus-planning-focus-signal nexus-planning-focus-signal--review" />
                <span>
                  <strong>{session.title}</strong>
                  <small>Review workspace: merge or discard →</small>
                </span>
              </button>
            ))}
            {ws.blockedNow.length + ws.pendingQuestions.length + ws.reviewSessions.length === 0 && (
              <p>No blockers, questions, or agent workspaces need attention.</p>
            )}
          </div>
        </article>

        <AgentQuestionsPanel ws={ws} />

        <BlockersPanel ws={ws} projectId={ws.projectId} />

        <article className="nexus-planning-focus nexus-planning-focus--ready">
          <header>
            <div>
              <span className="nexus-planning-eyebrow">EXECUTION READY</span>
              <h2>Ready to run</h2>
            </div>
            <strong>{ws.readyNow.length}</strong>
          </header>
          <div className="nexus-planning-focus-list">
            {ws.readyNow.map((item) => {
              const waiting = ws.unmetDependencies(item).length
              return (
                <button key={item.id} onClick={() => ws.openWorkItem(item)}>
                  <span className="nexus-planning-focus-signal nexus-planning-focus-signal--ready" />
                  <span>
                    <strong>{item.title}</strong>
                    <small>
                      {item.priority} priority ·{' '}
                      {waiting === 0
                        ? 'dependencies clear'
                        : `queue it now — starts on its own after ${waiting} ${
                            waiting === 1 ? 'dependency' : 'dependencies'
                          }`}
                    </small>
                  </span>
                </button>
              )
            })}
            {ws.readyNow.length === 0 && <p>Nothing is ready to queue.</p>}
          </div>
        </article>

        <article className="nexus-planning-focus nexus-planning-focus--active">
          <header>
            <div>
              <span className="nexus-planning-eyebrow">IN MOTION</span>
              <h2>Active work</h2>
            </div>
            <strong>{ws.activeNow.length}</strong>
          </header>
          <div className="nexus-planning-focus-list">
            {ws.activeNow.map((item) => (
              <button key={item.id} onClick={() => ws.openWorkItem(item)}>
                <span className="nexus-planning-focus-signal nexus-planning-focus-signal--active" />
                <span>
                  <strong>{item.title}</strong>
                  <small>{ws.executionLabel(item) ?? 'In progress'}</small>
                </span>
              </button>
            ))}
            {ws.activeNow.length === 0 && <p>No planning work is currently active.</p>}
          </div>
        </article>
      </div>

      <article className="nexus-planning-brief">
        <header>
          <div>
            <span className="nexus-planning-eyebrow">
              NEXUS AI
              {briefStale && <span className="nexus-brief-stale-badge">OUT OF DATE</span>}
            </span>
            <h2>Project brief</h2>
            <p>Planning and harness evidence distilled into risks and next actions.</p>
          </div>
          <button
            className="btn btn-primary"
            disabled={ws.busy}
            onClick={() => void ws.generateProjectBrief()}
          >
            {ws.busy ? 'Generating…' : ws.projectBrief ? 'Refresh brief' : 'Generate brief'}
          </button>
        </header>
        {ws.projectBrief ? (
          <div className="nexus-planning-brief-content">
            <div
              className="nexus-planning-brief-tabs"
              role="tablist"
              aria-label="Project brief sections"
            >
              <button
                type="button"
                role="tab"
                aria-selected={ws.briefTab === 'overview'}
                className={ws.briefTab === 'overview' ? 'active' : ''}
                onClick={() => ws.setBriefTab('overview')}
              >
                Overview
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={ws.briefTab === 'recommendations'}
                className={ws.briefTab === 'recommendations' ? 'active' : ''}
                onClick={() => ws.setBriefTab('recommendations')}
              >
                Action items <span>{ws.projectBrief.nextActions.length}</span>
              </button>
            </div>
            {ws.briefTab === 'overview' && (
              <>
                <div
                  className={`nexus-planning-brief-health nexus-planning-brief-health--${ws.projectBrief.health}`}
                >
                  {ws.projectBrief.health.replace('-', ' ')}
                </div>
                <h3>{ws.projectBrief.headline}</h3>
                <p>{ws.projectBrief.summary}</p>
                <div className="nexus-planning-brief-columns">
                  <div className="nexus-planning-brief-overview-actions">
                    <h4>Action items</h4>
                    <p>
                      {ws.projectBrief.nextActions.length > 0 &&
                      ws.projectBrief.nextActions.every(
                        (action) => action.reviewStatus === 'approved' && action.creation
                      )
                        ? 'All AI recommendations have been approved and created.'
                        : `${ws.projectBrief.nextActions.length} AI recommendations are ready for review.`}
                    </p>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => ws.setBriefTab('recommendations')}
                    >
                      Review action items
                    </button>
                    {ws.projectBrief.nextActions.map((action, index) => (
                      <article key={`${action.title}-${index}`}>
                        <strong>
                          {index + 1}. {action.title}
                        </strong>
                        <p>{action.rationale}</p>
                        {action.evidence.length > 0 && <small>{action.evidence.join(' · ')}</small>}
                      </article>
                    ))}
                  </div>
                  <div>
                    <h4>Risks and caveats</h4>
                    <ul>
                      {ws.projectBrief.risks.map((risk) => (
                        <li key={risk}>{risk}</li>
                      ))}
                      {ws.projectBrief.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </>
            )}
            {ws.briefTab === 'recommendations' && (
              <div className="nexus-planning-brief-actions-panel">
                {ws.projectBrief.nextActions.length > 0 &&
                  ws.projectBrief.nextActions.every(
                    (action) => action.reviewStatus === 'approved' && action.creation
                  ) && (
                    <div className="nexus-planning-brief-complete" role="status">
                      <span aria-hidden="true">✓</span>
                      <div>
                        <strong>All action items created</strong>
                        <p>Every recommendation in this brief has been approved and added.</p>
                      </div>
                    </div>
                  )}
                <p className="nexus-planning-brief-actions-intro">
                  Review each recommendation independently. Approve one before creating a planning
                  record from it.
                </p>
                {ws.projectBrief.nextActions.map((action, index) => (
                  <article
                    className="nexus-planning-brief-action"
                    key={action.id || `${action.title}-${index}`}
                  >
                    <header>
                      <div>
                        <span className="nexus-planning-eyebrow">ACTION {index + 1}</span>
                        <h4>{action.title}</h4>
                      </div>
                      <span
                        className={`nexus-planning-brief-action-status nexus-planning-brief-action-status--${action.creation ? 'created' : action.reviewStatus || 'pending'}`}
                      >
                        {action.creation ? 'created' : action.reviewStatus || 'pending'}
                      </span>
                    </header>
                    <p>{action.rationale}</p>
                    {action.evidence.length > 0 && (
                      <small>Evidence: {action.evidence.join(' · ')}</small>
                    )}
                    <label>
                      Notes for Nexus AI
                      <textarea
                        value={ws.briefActionNotes[action.id] ?? action.reviewNotes ?? ''}
                        onChange={(event) =>
                          ws.setBriefActionNotes((current) => ({
                            ...current,
                            [action.id]: event.target.value
                          }))
                        }
                        placeholder="Add constraints or feedback before regenerating"
                        rows={2}
                      />
                    </label>
                    <div className="nexus-planning-brief-review-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={ws.busy || Boolean(action.creation)}
                        onClick={() => void ws.reviewBriefAction(action, 'approved')}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={ws.busy || Boolean(action.creation)}
                        onClick={() => void ws.reviewBriefAction(action, 'rejected')}
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={ws.busy || Boolean(action.creation)}
                        onClick={() => void ws.regenerateBriefAction(action)}
                      >
                        ↻ Regenerate
                      </button>
                    </div>
                    <div
                      className="nexus-planning-brief-create-actions"
                      aria-label={`Create planning record from ${action.title}`}
                    >
                      {action.creation ? (
                        <>
                          <span>
                            Created as{' '}
                            {action.creation.type === 'work-item' ? 'task' : action.creation.type}
                          </span>
                          <button
                            type="button"
                            className="nexus-planning-brief-undo"
                            disabled={ws.busy}
                            onClick={() => void ws.undoBriefActionCreation(action)}
                          >
                            Undo creation
                          </button>
                        </>
                      ) : (
                        <>
                          <span>Create as</span>
                          <button
                            type="button"
                            title="Create a goal"
                            disabled={ws.busy || action.reviewStatus !== 'approved'}
                            onClick={() => void ws.createFromBriefAction(action, 'goal')}
                          >
                            ◎ Goal
                          </button>
                          <button
                            type="button"
                            title="Create a milestone"
                            disabled={ws.busy || action.reviewStatus !== 'approved'}
                            onClick={() => void ws.createFromBriefAction(action, 'milestone')}
                          >
                            ◇ Milestone
                          </button>
                          <button
                            type="button"
                            title="Create and queue a task, then show its agent prompt"
                            disabled={ws.busy || action.reviewStatus !== 'approved'}
                            onClick={() => void ws.createFromBriefAction(action, 'work-item')}
                          >
                            ▣ Task + prompt
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
            <footer>
              {briefStale && (
                <strong>
                  This brief is a snapshot from{' '}
                  {new Date(ws.projectBrief.generatedAt).toLocaleString()} and may not match the
                  board above. Refresh before acting on it.{' '}
                </strong>
              )}
              {ws.projectBrief.provider} · {ws.projectBrief.model} ·{' '}
              {new Date(ws.projectBrief.generatedAt).toLocaleString()}
            </footer>
          </div>
        ) : (
          <div className="nexus-planning-brief-empty">
            Generate an evidence-bounded status brief. Nexus AI cannot queue work or control agents.
          </div>
        )}
      </article>
    </section>
  )
}
