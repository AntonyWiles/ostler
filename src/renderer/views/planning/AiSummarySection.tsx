import { formatDistanceToNow } from 'date-fns'
import { BRAND } from '@shared/brand'
import { plural } from '@shared/plural'
import type { AIProjectBrief } from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { useFeatures } from '../../navigation/features'
import { AiWarnings } from '../../components/AiByline'
import { Badge, Button, Card, InlineAlert, Section, TextArea } from '../../ui'
import { ChevronRight, Icon } from '../../ui/icons'
import { HealthBadge } from './HealthBadge'

/** A summary older than this describes a project state the board has likely left behind. */
export const SUMMARY_STALE_AFTER_MS = 24 * 60 * 60 * 1000

export function summaryIsStale(generatedAt: string, now: number = Date.now()): boolean {
  return now - new Date(generatedAt).getTime() > SUMMARY_STALE_AFTER_MS
}

type BriefAction = AIProjectBrief['nextActions'][number]

/**
 * The Overview's AI summary: Nexus AI's read of the plan and agent activity,
 * labelled with its age. A summary is a snapshot that reads as a live
 * statement of fact; one left for a day claimed the project had no goals or
 * work items while the board showed thirty, so past a day it says loudly
 * that it is out of date.
 */
export function AiSummarySection({ ws }: { ws: PlanningWorkspace }) {
  const brief = ws.projectBrief
  const stale = brief ? summaryIsStale(brief.generatedAt) : false

  return (
    <Section
      title="AI summary"
      description={
        brief ? (
          <span title={new Date(brief.generatedAt).toLocaleString()}>
            Summary from {formatDistanceToNow(new Date(brief.generatedAt), { addSuffix: true })} ·{' '}
            {brief.model}
          </span>
        ) : undefined
      }
      actions={
        <Button variant="ai" loading={ws.busy} onClick={() => void ws.generateProjectBrief()}>
          {brief ? 'Refresh summary' : 'Write a summary'}
        </Button>
      }
    >
      {!brief ? (
        <Card>
          <p className="overview-quiet">
            {BRAND.aiName} can sum up your plan and agent activity as risks and next steps. It
            can&apos;t queue tasks or control agents.
          </p>
        </Card>
      ) : (
        <Card className="overview-summary">
          {stale && (
            <InlineAlert tone="warning" title="Out of date">
              This summary describes the project as it was{' '}
              {formatDistanceToNow(new Date(brief.generatedAt), { addSuffix: true })}, not as it is
              now. Refresh it before acting on it.
            </InlineAlert>
          )}
          <div className="overview-summary__head">
            <h3>{brief.headline}</h3>
            <HealthBadge
              verdict={{ health: brief.health, reason: `${BRAND.aiName}'s view of the project` }}
            />
          </div>
          <p>{brief.summary}</p>
          {brief.risks.length > 0 && (
            <div>
              <h4 className="overview-summary__label">Risks</h4>
              <ul className="overview-summary__list">
                {brief.risks.map((risk) => (
                  <li key={risk}>{risk}</li>
                ))}
              </ul>
            </div>
          )}
          <AiWarnings warnings={brief.warnings} />
          {brief.nextActions.length > 0 && <BriefActions ws={ws} brief={brief} />}
        </Card>
      )}
    </Section>
  )
}

/** The summary's recommendations, each reviewed on its own before anything is created. */
function BriefActions({ ws, brief }: { ws: PlanningWorkspace; brief: AIProjectBrief }) {
  const allCreated = brief.nextActions.every(
    (action) => action.reviewStatus === 'approved' && action.creation
  )
  return (
    <details
      className="overview-disclosure"
      open={ws.briefTab === 'recommendations'}
      onToggle={(event) =>
        ws.setBriefTab(
          (event.currentTarget as HTMLDetailsElement).open ? 'recommendations' : 'overview'
        )
      }
    >
      <summary>
        <Icon icon={ChevronRight} className="overview-disclosure__chevron" />
        Recommendations <Badge>{brief.nextActions.length}</Badge>
      </summary>
      {allCreated ? (
        <InlineAlert tone="success" title="All recommendations created">
          Every recommendation in this summary was approved and added.
        </InlineAlert>
      ) : (
        <p className="overview-muted">
          {plural(brief.nextActions.length, 'recommendation')}. Approve one before you create a
          goal, milestone or task from it.
        </p>
      )}
      <ol className="overview-actions">
        {brief.nextActions.map((action, index) => (
          <BriefActionItem key={action.id || `${action.title}-${index}`} ws={ws} action={action} />
        ))}
      </ol>
    </details>
  )
}

const REVIEW_BADGE = {
  created: { tone: 'success', label: 'Created' },
  approved: { tone: 'info', label: 'Approved' },
  rejected: { tone: 'neutral', label: 'Rejected' },
  pending: { tone: 'neutral', label: 'Not reviewed' }
} as const

function BriefActionItem({ ws, action }: { ws: PlanningWorkspace; action: BriefAction }) {
  const features = useFeatures()
  const state = action.creation ? 'created' : (action.reviewStatus ?? 'pending')
  const badge = REVIEW_BADGE[state as keyof typeof REVIEW_BADGE] ?? REVIEW_BADGE.pending
  const locked = ws.busy || Boolean(action.creation)
  const approved = action.reviewStatus === 'approved'
  return (
    <li className="overview-action">
      <div className="overview-action__head">
        <strong>{action.title}</strong>
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </div>
      <p>{action.rationale}</p>
      {action.evidence.length > 0 && (
        <p className="overview-muted">Evidence: {action.evidence.join(' · ')}</p>
      )}
      <TextArea
        label={`Notes for ${BRAND.aiName}`}
        rows={2}
        value={ws.briefActionNotes[action.id] ?? action.reviewNotes ?? ''}
        onChange={(event) =>
          ws.setBriefActionNotes((current) => ({ ...current, [action.id]: event.target.value }))
        }
        placeholder="Constraints or feedback before you regenerate it"
      />
      <div className="overview-action__buttons">
        <Button
          size="sm"
          disabled={locked}
          onClick={() => void ws.reviewBriefAction(action, 'approved')}
        >
          Approve
        </Button>
        <Button
          size="sm"
          disabled={locked}
          onClick={() => void ws.reviewBriefAction(action, 'rejected')}
        >
          Reject
        </Button>
        <Button
          size="sm"
          variant="ai"
          disabled={locked}
          onClick={() => void ws.regenerateBriefAction(action)}
        >
          Regenerate
        </Button>
      </div>
      <div className="overview-action__buttons" aria-label={`Create from ${action.title}`}>
        {action.creation ? (
          <>
            <span className="overview-muted">
              Created as a {action.creation.type === 'work-item' ? 'task' : action.creation.type}
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={ws.busy}
              onClick={() => void ws.undoBriefActionCreation(action)}
            >
              Undo creation
            </Button>
          </>
        ) : (
          <>
            <span className="overview-muted">Create as</span>
            <Button
              size="sm"
              disabled={ws.busy || !approved}
              disabledReason={approved ? undefined : 'Approve it first'}
              onClick={() => void ws.createFromBriefAction(action, 'goal')}
            >
              Goal
            </Button>
            <Button
              size="sm"
              disabled={ws.busy || !approved}
              disabledReason={approved ? undefined : 'Approve it first'}
              onClick={() => void ws.createFromBriefAction(action, 'milestone')}
            >
              Milestone
            </Button>
            {features.agents && (
              <Button
                size="sm"
                disabled={ws.busy || !approved}
                disabledReason={approved ? undefined : 'Approve it first'}
                title="Create a task, queue it for an agent and show its prompt"
                onClick={() => void ws.createFromBriefAction(action, 'work-item')}
              >
                Task for an agent
              </Button>
            )}
          </>
        )}
      </div>
    </li>
  )
}
