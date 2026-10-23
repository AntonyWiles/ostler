/**
 * The tables a shared project sends to the others (docs/plans/integrations/shared-folder-sync.md,
 * "What is shared"). Left out for now: the `projects` row (it holds this PC's
 * folder path), people, contacts and task contacts, and everything personal.
 */

/** How a shared table's row finds its project. */
export type ProjectLink = { column: string } | { via: { column: string; table: string } }

export interface SyncedTable {
  project: ProjectLink
  /** The columns that identify a row, for a table with no primary key. */
  keyColumns?: readonly string[]
  /** Rows that are not shared, as an SQL test on `ROW.` (as in change-history/tables.ts). */
  skipRow?: string
}

const P: ProjectLink = { column: 'project_id' }

export const SYNCED_TABLES: Readonly<Record<string, SyncedTable>> = {
  planning_work_items: { project: P },
  planning_milestones: { project: P },
  planning_goals: { project: P },
  planning_decisions: { project: P },
  planning_iterations: { project: P },
  planning_labels: { project: P },
  planning_fields: { project: P },
  planning_task_types: { project: P },
  planning_task_templates: { project: P },
  planning_rules: { project: P },
  planning_column_settings: { project: P },
  planning_wip_limits: { project: P },
  planning_comments: { project: P },
  planning_checklist_checks: { project: P },
  planning_checklist_details: { project: P },
  planning_recurrences: { project: P },
  planning_task_links: { project: P },
  planning_time_entries: { project: P },
  planning_time_blocks: { project: P },
  planning_field_values: { project: P, keyColumns: ['work_item_id', 'field_id'] },
  planning_dependencies: {
    project: { via: { column: 'work_item_id', table: 'planning_work_items' } }
  },
  planning_blockers: { project: { via: { column: 'work_item_id', table: 'planning_work_items' } } },
  goal_check_ins: { project: P },
  library_items: { project: P },
  library_item_revisions: { project: P },
  library_work_item_sources: { project: P },
  library_work_item_attachments: { project: P },
  project_budgets: { project: P },
  costs: { project: P },
  billings: { project: P },
  status_updates: { project: P },
  saved_views: { project: P, skipRow: 'ROW.is_default = 1' },
  planning_baselines: { project: P },
  planning_baseline_entries: { project: P }
}
