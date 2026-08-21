import * as fs from 'fs';
import * as path from 'path';
import type { HarnessProjectState, HarnessSession, HarnessTask, HarnessFilePresence, WatchedProject } from '@shared/nexus-api';

interface HarnessServiceState {
  interval: NodeJS.Timeout | null;
  lastState: HarnessProjectState | null;
}

/**
 * Service for reading Agent Collaboration Harness state from projects (read-only).
 * This service NEVER writes to, modifies, or creates any files in watched project directories.
 */
export class HarnessReaderService {
  private projects: Map<string, HarnessServiceState> = new Map();

  constructor() {}

  /**
   * Starts monitoring a project's harness state for changes.
   */
  public startMonitoring(
    project: WatchedProject,
    pollIntervalMs: number,
    onStateChange: (projectId: string, state: HarnessProjectState) => void
  ): void {
    const initialState = this.getState(project);
    this.projects.set(project.id, { interval: null, lastState: initialState });

    const interval = setInterval(() => {
      try {
        const currentState = this.getState(project);
        const stateEntry = this.projects.get(project.id);

        if (stateEntry) {
          const lastStateStr = JSON.stringify(stateEntry.lastState);
          const currentStateStr = JSON.stringify(currentState);

          if (lastStateStr !== currentStateStr) {
            stateEntry.lastState = currentState;
            onStateChange(project.id, currentState);
          }
        }
      } catch (_err) {
        // Handle read errors gracefully
      }
    }, pollIntervalMs);

    const stateEntry = this.projects.get(project.id);
    if (stateEntry) {
      stateEntry.interval = interval;
    }
  }

  /** Stops monitoring a specific project. */
  public stopMonitoring(projectId: string): void {
    const state = this.projects.get(projectId);
    if (state && state.interval) {
      clearInterval(state.interval);
      state.interval = null;
    }
  }

  /** Stops monitoring all projects. */
  public stopAll(): void {
    for (const projectId of this.projects.keys()) {
      this.stopMonitoring(projectId);
    }
  }

  /** Gets the current Harness state of a project. */
  public getState(project: WatchedProject): HarnessProjectState {
    const stateJson = this.readStateJson(project.path);

    if (!stateJson) {
      return {
        projectId: project.id,
        hasHarness: false,
        activeSessions: [],
        taskQueue: [],
        filePresence: [],
        watcherRunning: false
      };
    }

    const activeSessions = this.readSessionStatuses(project.path);

    const taskQueue: HarnessTask[] = Array.isArray(stateJson.tasks)
      ? (stateJson.tasks as Record<string, unknown>[]).map((t) => ({
          id: (t.id as string) || '',
          title: (t.title as string) || '',
          status: (t.status as 'pending' | 'claimed' | 'complete') || 'pending',
          claimedBy: (t.claimed_by as string) || null,
          details: (t.details as string) || '',
        }))
      : [];

    const filePresence: HarnessFilePresence[] = [];
    if (stateJson.files) {
      for (const [filePath, fileData] of Object.entries(stateJson.files)) {
        const data = fileData as Record<string, unknown>;
        filePresence.push({
          path: filePath,
          agentSession: (data.session as string) || '',
          type: (data.type as 'checkout' | 'lock') || 'checkout'
        });
      }
    }

    return {
      projectId: project.id,
      hasHarness: true,
      activeSessions,
      taskQueue,
      filePresence,
      watcherRunning: this.checkWatcherRunning(project.path)
    };
  }

  /** Reads and parses .agent-harness/state.json */
  private readStateJson(projectPath: string): Record<string, unknown> | null {
    try {
      const statePath = path.join(projectPath, '.agent-harness', 'state.json');
      if (fs.existsSync(statePath)) {
        const content = fs.readFileSync(statePath, 'utf8');
        return JSON.parse(content);
      }
    } catch (_e) {
      // Ignore missing or parse errors
    }
    return null;
  }

  // Reads session statuses from temp-agents session directories.
  private readSessionStatuses(projectPath: string): HarnessSession[] {
    const sessions: HarnessSession[] = [];
    try {
      const tempAgentsPath = path.join(projectPath, 'temp-agents');
      if (!fs.existsSync(tempAgentsPath)) {
        return sessions;
      }

      const dirs = fs.readdirSync(tempAgentsPath, { withFileTypes: true });
      for (const dir of dirs) {
        if (dir.isDirectory()) {
          const statusPath = path.join(tempAgentsPath, dir.name, 'STATUS.md');
          if (fs.existsSync(statusPath)) {
            const content = fs.readFileSync(statusPath, 'utf8');
            const lines = content.split('\n');
            const titleLine = lines.find((l) => l.startsWith('# ')) || `# Session ${dir.name}`;

            sessions.push({
              id: dir.name,
              title: titleLine.replace(/^#\s*/, '').trim(),
              startedAt: '',
              lastUpdate: '',
              statusNote: ''
            });
          }
        }
      }
    } catch (_e) {
      // Ignore read errors
    }
    return sessions;
  }

  /** Checks if a harness watcher process lock exists. */
  private checkWatcherRunning(projectPath: string): boolean {
    try {
      const lockPath = path.join(projectPath, '.agent-harness', 'watcher.lock');
      return fs.existsSync(lockPath);
    } catch (_e) {
      return false;
    }
  }
}
