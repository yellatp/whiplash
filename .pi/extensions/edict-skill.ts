import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const REMINDER_MARKER = "edict-skill:pi-adapter reminder";
const REMINDER = `${REMINDER_MARKER}
edict-skill is installed as a Pi package.
Use /edict-skill for multi-action, vague or risky coding requests: compile, lint, preview, then execute after approval.
Use /edict-skill-preview to compile and show only, /edict-skill-last to reprint the last saved directive, and /edict-skill-setup once per repository.
A message starting with //raw bypasses compilation.`;

function messageHasReminder(message: unknown): boolean {
  if (!message || typeof message !== "object") return false;
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") return content.includes(REMINDER_MARKER);
  if (Array.isArray(content)) {
    return content.some(
      (part) =>
        part &&
        typeof part === "object" &&
        typeof (part as { text?: unknown }).text === "string" &&
        (part as { text: string }).text.includes(REMINDER_MARKER)
    );
  }
  return false;
}

export default function edictSkillPiExtension(pi: ExtensionAPI) {
  let reminderTimestamp = Date.now();

  pi.on("session_start", async () => {
    reminderTimestamp = Date.now();
  });

  pi.on("context", async (event) => {
    if (event.messages.some(messageHasReminder)) return;
    return {
      messages: [
        ...event.messages,
        {
          role: "user" as const,
          content: [{ type: "text" as const, text: REMINDER }],
          timestamp: reminderTimestamp,
        },
      ],
    };
  });
}
