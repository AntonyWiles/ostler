import { BRAND } from '@shared/brand'
import { plural } from '@shared/plural'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { useFeatures } from '../../navigation/features'
import { BlockersPanel } from './BlockersPanel'
import { AgentQuestionsPanel } from './AgentQuestionsPanel'

/** A brief older than this describes a project state the board has likely left behind. */
const BRIEF_STALE_AFTER_MS = 24 * 60 * 60 * 1000

export function TodayView({ ws }: { ws: PlanningWorkspace }) {
  const features = useFeatures()
  // Agent questions and agent workspaces only exist while agents are on.
  const pendingQuestions = features.agents ? ws.pendingQuestions : []
  const reviewSessions = features.agents ? ws.reviewSessions : []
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
              <span className="nexus-planning-eyebrow">Your attention</span>
              <h2>Needs a decision</h2>
            </div>
            <strong>
              {ws.blockedNow.length + pendingQuestions.length + reviewSessions.length}
            </strong>
          </header>
          <div className="nexus-planning-focus-list">
            {ws.blockedNow.map((item) => (
              <button key={item.id} onClick={() => ws.openWorkItem(item)}>
                <span className="nexus-planning-focus-signal nexus-planning-focus-signal--blocked" />
                <span>
                  <strong>{item.title}</strong>
                  <small>Blocked task</small>
                </span>
              </button>
            ))}
            {pendingQuestions.map((question) => (
              <div key={question.id} className="nexus-planning-focus-static">
                <span className="nexus-planning-focus-signal nexus-planning-focus-signal--question" />
                <span>
                  <strong>{question.question}</strong>
                  <small>Answer below</small>
                </span>
              </div>
            ))}
            {reviewSessions.map((session) => (
              <button
                key={session.id}
                type="button"
                onClick={() => ws.openSessionWorkItem(session)}
              >
                <span className="nexus-planning-focus-signal nexus-planning-focus-signal--review" />
                <span>
                  <strong>{session.title}</strong>
                  <small>Review changes: accept or discard →</small>
                </span>
              </button>
            ))}
            {ws.blockedNow.length + pendingQuestions.length + reviewSessions.length === 0 && (
              <p>
                {features.agents
                  ? 'No blocked tasks, agent questions or agent changes need you.'
                  : 'No blocked tasks need you.'}
              </p>
            )}
          </div>
        </article>

        {features.agents && <AgentQuestionsPanel ws={ws} />}

        <BlockersPanel ws={ws} projectId={ws.projectId} />

        <article className="nexus-planning-focus nexus-planning-focus--ready">
          <header>
            <div>
              <span className="nexus-planning-eyebrow">Ready</span>
              <h2>{features.agents ? 'Ready to run' : 'Ready to start'}</h2>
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
                        ? 'nothing it depends on is open'
                        : features.agents
                          ? `queue it now — it starts on its own once ${plural(waiting, 'task')} it depends on ${waiting === 1 ? 'is' : 'are'} done`
                          : `waiting on ${plural(waiting, 'task')} it depends on`}
                    </small>
                  </span>
                </button>
              )
            })}
            {ws.readyNow.length === 0 && (
              <p>{features.agents ? 'Nothing is ready to queue.' : 'Nothing is ready to start.'}</p>
            )}
          </div>
        </article>

        <article className="nexus-planning-focus nexus-planning-focus--active">
          <header>
            <div>
              <span className="nexus-planning-eyebrow">In motion</span>
              <h2>In progress</h2>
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
            {ws.activeNow.length === 0 && <p>No tasks are in progress.</p>}
          </div>
        </article>
      </div>

      {features.ai && (
        <article className="nexus-planning-brief">
          <header>
            <div>
              <span className="nexus-planning-eyebrow">
                {BRAND.aiName}
                {briefStale && <span className="nexus-brief-stale-badge">Out of date</span>}
              </span>
              <h2>Project brief</h2>
              <p>Your plan and agent activity, summed up as risks and next steps.</p>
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
                          : `${plural(ws.projectBrief.nextActions.length, 'AI recommendation')} ready for you to review.`}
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
                          {action.evidence.length > 0 && (
                            <small>{action.evidence.join(' · ')}</small>
                          )}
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
                    Review each recommendation on its own. Approve one before you create a goal,
                    milestone or task from it.
                  </p>
                  {ws.projectBrief.nextActions.map((action, index) => (
                    <article
                      className="nexus-planning-brief-action"
                      key={action.id || `${action.title}-${index}`}
                    >
                      <header>
                        <div>
                          <span className="nexus-planning-eyebrow">Action {index + 1}</span>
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
                        Notes for {BRAND.aiName}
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
                        aria-label={`Create from ${action.title}`}
                      >
                        {action.creation ? (
                          <>
                            <span>
                              Created as a{' '}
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
                            {features.agents && (
                              <button
                                type="button"
                                title="Create a task, queue it for an agent and show its prompt"
                                disabled={ws.busy || action.reviewStatus !== 'approved'}
                                onClick={() => void ws.createFromBriefAction(action, 'work-item')}
                              >
                                ▣ Task + prompt
                              </button>
                            )}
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
              Generate a status brief from what is on your board. {BRAND.aiName} can't queue tasks
              or control agents.
            </div>
          )}
        </article>
      )}
    </section>
  )
}
