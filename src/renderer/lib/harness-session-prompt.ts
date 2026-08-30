import { buildHarnessBaseUrl } from './harness-url'

export interface HarnessSessionPromptTarget {
  id: string
  token: string
  workspace: { worktreePath: string; baseBranch: string; baseCommit: string } | null
}

export function buildHarnessSessionPrompt(
  port: number,
  projectId: string,
  session: HarnessSessionPromptTarget,
  task: { title: string; details: string | null }
): string {
  return (
    (session.workspace
      ? ''
      : 'This project is not a Git repo, so there is no isolated workspace - use the Code tab, working directly in the project.\n\n') +
    `Base URL: ${buildHarnessBaseUrl(port, projectId)}\n` +
    `\nAuthorization header:\nBearer ${session.token}\n\n` +
    `You are session ${session.id}. Your assigned task is reserved for you:\n` +
    `Task: ${task.title}\n` +
    (task.details ? `Details: ${task.details}\n` : '') +
    `\nFIRST ACTION — REQUIRED BEFORE STARTING WORK:\n` +
    `Run this command now:\n` +
    `curl.exe -fsS -H "Authorization: Bearer ${session.token}" "${buildHarnessBaseUrl(port, projectId)}/help"\n\n` +
    `Do not inspect files or begin the task until that request succeeds. The successful request claims your reserved task and returns the harness API contract. If it fails, stop and report the connection error instead of working outside Nexus.\n\n` +
    `This session already exists. Never call POST /session/start, and do not create or claim a task yourself.\n` +
    `Work only on the assigned task. REQUIRED HANDOFF DOCUMENTATION: before reporting completion, update the appropriate project documentation with what you changed, verification performed, issues or risks found, work that remains incomplete, and clear instructions or context for the next agent. Commit that documentation with your work. Then report completion through the documented session update route. If you need a human decision, use the documented question route.\n\n` +
    (session.workspace
      ? `You are already in the isolated working directory. Your executable baseline is ${session.workspace.baseBranch} at ${session.workspace.baseCommit}. Do all work here, not in the human project checkout; human-only Git activity may be newer but is unavailable to you until Nexus explicitly imports it.`
      : `Work in the project directory directly.`)
  )
}
