// Demo projects for the store screenshots, written through the phone's own edit functions so the
// rows are the ones the app writes. Every name here is made up.
import { shiftIsoDate } from '@shared/dates'
import type { PlanningPriority, PlanningWorkItemStatus } from '@shared/ostler-api'
import type { OstlerDatabase } from '../src/db/database'
import {
  addTask,
  addTaskComment,
  addTaskToMyDay,
  setChecklistTick,
  setTaskAssignee,
  setTaskDueDate,
  setTaskStatus
} from '../src/data/edits'
import { today } from '../src/data/queries'

const HOUR = 3_600_000
const DAY = 24 * HOUR

const PEOPLE = [
  { id: 'person-sam', name: 'Sam Taylor', initials: 'ST', color: '#2563eb', me: true },
  { id: 'person-priya', name: 'Priya Shah', initials: 'PS', color: '#db2777', me: false },
  { id: 'person-leo', name: 'Leo Martin', initials: 'LM', color: '#16a34a', me: false },
  { id: 'person-aroha', name: 'Aroha Ngata', initials: 'AN', color: '#d97706', me: false }
]

interface DemoTask {
  title: string
  status?: PlanningWorkItemStatus
  priority?: PlanningPriority
  /** Days from today; negative is overdue. */
  due?: number
  who?: string
  myDay?: boolean
  milestone?: boolean
  labels?: string[]
  description?: string
  checklist?: { text: string; done: boolean }[]
  comments?: { who: string; hoursAgo: number; body: string }[]
  /** Marks the task the screenshots open. */
  featured?: boolean
}

interface DemoProject {
  id: string
  name: string
  color: string
  milestone?: { name: string; due: number }
  tasks: DemoTask[]
}

const PROJECTS: DemoProject[] = [
  {
    id: 'demo-website',
    name: 'Website relaunch',
    color: '#2563eb',
    milestone: { name: 'Launch v2', due: 9 },
    tasks: [
      {
        title: 'Write the launch announcement',
        status: 'active',
        priority: 'high',
        due: 2,
        who: 'person-sam',
        myDay: true,
        milestone: true,
        labels: ['copy', 'launch'],
        featured: true,
        description:
          '## Goal\nOne short post for the blog and the newsletter that says **what changed** and why it matters.\n\n- Lead with the new pricing page\n- Link the changelog\n- Keep it under 400 words',
        checklist: [
          { text: 'Outline agreed with Priya', done: true },
          { text: 'First draft', done: true },
          { text: 'Screenshots of the new pages', done: false },
          { text: 'Final read-through', done: false }
        ],
        comments: [
          {
            who: 'person-priya',
            hoursAgo: 26,
            body: 'Outline looks good. Can we open with the customer quote?'
          },
          {
            who: 'person-leo',
            hoursAgo: 5,
            body: 'New screenshots are in the **shared folder**, ready to use.'
          }
        ]
      },
      { title: 'Redesign the pricing page', status: 'review', priority: 'high', due: 1, who: 'person-priya', milestone: true },
      { title: 'Fix broken links in the footer', status: 'done', who: 'person-leo', milestone: true },
      { title: 'Move the blog to the new theme', status: 'done', who: 'person-leo', milestone: true },
      { title: 'Set up redirects from old URLs', status: 'active', priority: 'medium', due: 4, who: 'person-leo', myDay: true, milestone: true },
      { title: 'Compress hero images', status: 'done', who: 'person-sam' },
      { title: 'Cookie banner copy', status: 'blocked', priority: 'medium', due: -1, who: 'person-aroha', milestone: true },
      { title: 'Accessibility check on forms', status: 'ready', priority: 'high', due: 6, who: 'person-aroha', milestone: true },
      { title: 'Update the sitemap', status: 'ready', priority: 'low', due: 8 },
      { title: 'Analytics dashboard for launch week', status: 'backlog', priority: 'medium' }
    ]
  },
  {
    id: 'demo-kitchen',
    name: 'Kitchen renovation',
    color: '#16a34a',
    milestone: { name: 'Cabinets fitted', due: 21 },
    tasks: [
      { title: 'Get three quotes for worktops', status: 'active', priority: 'high', due: 0, who: 'person-sam', myDay: true },
      { title: 'Choose tiles', status: 'done', who: 'person-sam' },
      { title: 'Book the electrician', status: 'ready', priority: 'medium', due: 3, who: 'person-sam', myDay: true },
      { title: 'Order the extractor hood', status: 'backlog', priority: 'low' },
      { title: 'Measure for the new sink', status: 'done', who: 'person-sam' },
      { title: 'Paint samples on the wall', status: 'review', priority: 'low', due: 5 }
    ]
  },
  {
    id: 'demo-marketing',
    name: 'Q4 marketing plan',
    color: '#d97706',
    milestone: { name: 'Plan signed off', due: 14 },
    tasks: [
      { title: 'Draft the campaign brief', status: 'done', who: 'person-priya' },
      { title: 'Budget review with finance', status: 'active', priority: 'critical', due: 1, who: 'person-sam', myDay: true },
      { title: 'Pick the three hero channels', status: 'review', priority: 'high', due: 2, who: 'person-priya' },
      { title: 'Book the November webinar', status: 'ready', priority: 'medium', due: 10, who: 'person-aroha' },
      { title: 'Customer case study interviews', status: 'active', priority: 'medium', due: 7, who: 'person-aroha' },
      { title: 'Refresh the email templates', status: 'backlog', priority: 'low' },
      { title: 'Competitor pricing sweep', status: 'done', who: 'person-leo' }
    ]
  },
  {
    id: 'demo-beta',
    name: 'Mobile app beta',
    color: '#7c3aed',
    tasks: [
      { title: 'Invite the first 20 testers', status: 'done', who: 'person-sam' },
      { title: 'Collect feedback from week one', status: 'active', priority: 'high', due: 3, who: 'person-sam' },
      { title: 'Crash on rotate in settings', status: 'blocked', priority: 'critical', due: -2, who: 'person-leo' },
      { title: 'Write the store description', status: 'ready', priority: 'medium', due: 5, who: 'person-sam', myDay: true },
      { title: 'Plan the public release', status: 'backlog', priority: 'medium' }
    ]
  },
  {
    id: 'demo-offsite',
    name: 'Team offsite',
    color: '#db2777',
    tasks: [
      { title: 'Shortlist three venues', status: 'done', who: 'person-aroha' },
      { title: 'Agenda for day one', status: 'active', priority: 'medium', due: 6, who: 'person-aroha', myDay: true },
      { title: 'Book travel', status: 'ready', priority: 'medium', due: 12, who: 'person-priya' }
    ]
  },
  {
    id: 'demo-garden',
    name: 'Garden makeover',
    color: '#0891b2',
    tasks: [
      { title: 'Order raised beds', status: 'done', who: 'person-sam' },
      { title: 'Plant the spring bulbs', status: 'ready', priority: 'low', due: 9, who: 'person-sam' },
      { title: 'Fix the side gate', status: 'backlog', priority: 'medium' },
      { title: 'Pick a shed', status: 'review', priority: 'low', due: 15, who: 'person-leo' }
    ]
  }
]

/** The task the screenshots open, found again by the capture script by its title. */
export const FEATURED_TASK = 'Write the launch announcement'

export function seedDemo(db: OstlerDatabase): void {
  const now = Date.now()
  const day = today(now)
  const at = (hoursAgo: number) => now - hoursAgo * HOUR

  for (const person of PEOPLE) {
    db.prepare(
      `INSERT INTO people (id, name, initials, color, is_me, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(person.id, person.name, person.initials, person.color, person.me ? 1 : 0, at(900), at(900))
  }

  for (const project of PROJECTS) {
    localStorage.setItem(`ostler-project-name-${project.id}`, project.name)
    localStorage.setItem(`ostler-project-color-${project.id}`, project.color)
    let milestoneId: string | null = null
    if (project.milestone) {
      milestoneId = `${project.id}-milestone`
      db.prepare(
        `INSERT INTO planning_milestones
          (id, project_id, name, outcome, target_date, success_criteria, status, created_at, updated_at)
         VALUES (?, ?, ?, '', ?, '[]', 'active', ?, ?)`
      ).run(
        milestoneId,
        project.id,
        project.milestone.name,
        shiftIsoDate(day, project.milestone.due),
        at(700),
        at(700)
      )
    }

    project.tasks.forEach((task, index) => {
      // Older tasks first, so the history reads like a project that has been running a while.
      const made = now - (30 - index) * DAY
      const id = addTask(db, project.id, task.title, { now: made, personId: 'person-sam' })
      const extras: string[] = []
      const values: unknown[] = []
      if (task.priority) extras.push('priority = ?') && values.push(task.priority)
      if (task.labels) extras.push('labels = ?') && values.push(JSON.stringify(task.labels))
      if (task.description) extras.push('description = ?') && values.push(task.description)
      if (task.checklist) {
        extras.push('acceptance_criteria = ?')
        values.push(JSON.stringify(task.checklist.map((line) => line.text)))
      }
      if (task.milestone && milestoneId) extras.push('milestone_id = ?') && values.push(milestoneId)
      if (extras.length > 0) {
        db.prepare(`UPDATE planning_work_items SET ${extras.join(', ')} WHERE id = ?`).run(
          ...values,
          id
        )
      }
      const later = { now: made + 2 * HOUR, personId: 'person-sam' }
      if (task.who) setTaskAssignee(db, id, task.who, later)
      if (task.due !== undefined) setTaskDueDate(db, id, shiftIsoDate(day, task.due), later)
      if (task.status && task.status !== 'backlog') {
        // Walk the Board the way a task would, so the status history is believable.
        const path: PlanningWorkItemStatus[] = ['ready', 'active', 'review', 'done']
        const steps =
          task.status === 'blocked' ? ['ready', 'active', 'blocked'] : path.slice(0, path.indexOf(task.status) + 1)
        steps.forEach((status, step) =>
          setTaskStatus(db, id, status as PlanningWorkItemStatus, {
            now: made + (step + 1) * 3 * DAY,
            personId: task.who ?? 'person-sam'
          })
        )
      }
      for (const line of task.checklist ?? []) {
        if (line.done) setChecklistTick(db, id, line.text, true, { now: at(30), personId: 'person-sam' })
      }
      for (const comment of task.comments ?? []) {
        addTaskComment(db, id, comment.body, { now: at(comment.hoursAgo), personId: comment.who })
      }
      if (task.myDay) addTaskToMyDay(db, id, day, { now: at(2) })
    })
  }
}
