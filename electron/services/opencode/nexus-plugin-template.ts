/**
 * Vendored template code for the Nexus OpenCode plugin.
 * This plugin is written into the session slot at `.opencode/plugins/nexus-plugin.js`
 * and loaded automatically by opencode serve via the slot's config.
 *
 * Hooks:
 * 1. `event`: Dispatches session.created/status/idle/error/updated and file.edited
 *    events to the Nexus runner bridge on loopback HTTP.
 * 2. `tool.execute.before`: Defense-in-depth path validation ensuring tool target
 *    arguments stay strictly within the designated workspace slot directory,
 *    and reports the call -- with its arguments -- to the runner bridge.
 * 3. `tool.execute.after`: Reports what the call returned, so the transcript
 *    shows the command and its output rather than just a tool name.
 */
export function generateNexusPluginJs(
  slotPath: string,
  bridgePort: number,
  bridgeSecret: string,
  sessionId: string,
  projectId: string
): string {
  // Normalize slot path forward slashes
  const normalizedSlot = slotPath.replace(/\\/g, '/')
  return `
import * as path from 'path';

function isWithinSlot(slotPath, targetPath) {
  if (!targetPath || !slotPath) return false;
  const absSlot = path.resolve(slotPath);
  const absTarget = path.resolve(slotPath, targetPath);
  const lowerSlot = absSlot.toLowerCase();
  const lowerTarget = absTarget.toLowerCase();
  if (lowerTarget === lowerSlot) return true;
  const rel = path.relative(absSlot, absTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return false;
  }
  const prefix = lowerSlot.endsWith(path.sep) ? lowerSlot : lowerSlot + path.sep;
  return lowerTarget.startsWith(prefix);
}

export const NexusPlugin = async (ctx) => {
  const slotPath = process.env.NEXUS_SLOT_PATH || ${JSON.stringify(normalizedSlot)};
  const bridgePort = process.env.NEXUS_BRIDGE_PORT || ${bridgePort};
  const bridgeSecret = process.env.NEXUS_BRIDGE_SECRET || ${JSON.stringify(bridgeSecret)};
  const sessionId = process.env.NEXUS_SESSION_ID || ${JSON.stringify(sessionId)};
  const projectId = process.env.NEXUS_PROJECT_ID || ${JSON.stringify(projectId)};

  function summarizeValue(value, limit) {
    if (value === null || value === undefined) return '';
    let text;
    if (typeof value === 'string') text = value;
    else {
      try {
        text = JSON.stringify(value);
      } catch (e) {
        text = String(value);
      }
    }
    if (typeof text !== 'string') return '';
    return text.length > limit ? text.slice(0, limit) + '… (truncated)' : text;
  }

  function summarizeArgs(args) {
    if (!args || typeof args !== 'object') return {};
    const summary = {};
    for (const key of Object.keys(args)) {
      const value = summarizeValue(args[key], 600);
      if (value) summary[key] = value;
    }
    return summary;
  }

  async function postBridge(endpoint, body) {
    if (!bridgePort) return;
    try {
      await fetch('http://127.0.0.1:' + bridgePort + endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + bridgeSecret
        },
        body: JSON.stringify(body)
      });
    } catch (e) {
      // Best-effort callback dispatch
    }
  }

  return {
    event: async ({ event }) => {
      await postBridge('/event', {
        sessionId,
        projectId,
        event
      });
    },
    'tool.execute.before': async (input, output) => {
      const args = output?.args || {};
      const candidates = [
        args.filePath,
        args.path,
        args.file,
        args.directory,
        args.targetPath,
        args.destination,
        args.source
      ].filter((p) => typeof p === 'string' && p.trim().length > 0);

      for (const target of candidates) {
        if (!isWithinSlot(slotPath, target)) {
          await postBridge('/security-violation', {
            sessionId,
            projectId,
            tool: input?.tool,
            targetPath: target,
            reason: 'Path escapes workspace slot directory'
          });
          throw new Error('Nexus defense-in-depth: Tool execution outside workspace slot is blocked (' + target + ')');
        }
      }

      // Record tool call and enforce turn/tool-call cap
      if (bridgePort) {
        try {
          const res = await fetch('http://127.0.0.1:' + bridgePort + '/tool-call', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer ' + bridgeSecret
            },
            body: JSON.stringify({
              sessionId,
              projectId,
              tool: input?.tool,
              args: summarizeArgs(args)
            })
          });
          if (res.ok) {
            const data = await res.json();
            if (data.blocked) {
              throw new Error('Nexus cost limit: ' + (data.error || 'Turn/tool-call cap reached'));
            }
          }
        } catch (e) {
          if (e.message && e.message.startsWith('Nexus cost limit:')) {
            throw e;
          }
        }
      }
    },
    'tool.execute.after': async (input, output) => {
      await postBridge('/tool-result', {
        sessionId,
        projectId,
        tool: input?.tool,
        title: summarizeValue(output?.title, 300),
        output: summarizeValue(output?.output ?? output?.result ?? output?.metadata, 2000)
      });
    }
  };
};

export default NexusPlugin;
`
}

/**
 * Vendored template code for the custom question tool.
 * Written into the slot's opencode config dir at `config/opencode/tool/nexus_ask_question.ts`.
 */
export function generateNexusAskQuestionToolTs(
  bridgePort: number,
  bridgeSecret: string,
  sessionId: string,
  projectId: string
): string {
  return `
import { tool } from "@opencode-ai/plugin";

export default tool({
  description: "Ask the human user a question when you need clarification, a decision, or approval on ambiguous requirements.",
  args: {
    question: {
      type: "string",
      description: "The question to ask the human user."
    }
  },
  async execute(args, context) {
    const bridgePort = process.env.NEXUS_BRIDGE_PORT || ${bridgePort};
    const bridgeSecret = process.env.NEXUS_BRIDGE_SECRET || ${JSON.stringify(bridgeSecret)};
    const sessionId = process.env.NEXUS_SESSION_ID || ${JSON.stringify(sessionId)};
    const projectId = process.env.NEXUS_PROJECT_ID || ${JSON.stringify(projectId)};

    if (!bridgePort) {
      return "Error: Question bridge is not available.";
    }

    try {
      const res = await fetch("http://127.0.0.1:" + bridgePort + "/ask", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + bridgeSecret
        },
        body: JSON.stringify({
          sessionId,
          projectId,
          question: args.question
        })
      });

      if (!res.ok) {
        return "Error asking question: HTTP " + res.status;
      }

      const body = (await res.json());
      return "Human answered: " + (body.answer ?? "(no answer provided)");
    } catch (error) {
      return "Error communicating with question bridge: " + (error instanceof Error ? error.message : String(error));
    }
  }
});
`
}

/** Vendored template for the agent's required structured completion report. */
export function generateNexusCompleteTaskToolTs(
  bridgePort: number,
  bridgeSecret: string,
  sessionId: string,
  projectId: string
): string {
  return `
import { tool } from "@opencode-ai/plugin";

export default tool({
  description: "Submit the required final Nexus completion report after all work and commits are complete.",
  args: {
    summary: { type: "string", description: "Concise summary of the completed work." },
    filesChanged: { type: "array", items: { type: "string" }, description: "Relative project files changed; use an empty list for no code changes." },
    verification: { type: "string", description: "Verification run, or Not run with the reason." },
    blockers: { type: "string", description: "Remaining blocker or unfinished work, or None." }
  },
  async execute(args) {
    const bridgePort = process.env.NEXUS_BRIDGE_PORT || ${bridgePort};
    const bridgeSecret = process.env.NEXUS_BRIDGE_SECRET || ${JSON.stringify(bridgeSecret)};
    const sessionId = process.env.NEXUS_SESSION_ID || ${JSON.stringify(sessionId)};
    const projectId = process.env.NEXUS_PROJECT_ID || ${JSON.stringify(projectId)};
    try {
      const res = await fetch("http://127.0.0.1:" + bridgePort + "/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + bridgeSecret },
        body: JSON.stringify({ sessionId, projectId, summary: args.summary, filesChanged: args.filesChanged, verification: args.verification, blockers: args.blockers })
      });
      if (!res.ok) return "Error submitting completion report: HTTP " + res.status;
      return "Nexus completion report submitted.";
    } catch (error) {
      return "Error submitting completion report: " + (error instanceof Error ? error.message : String(error));
    }
  }
});
`
}
