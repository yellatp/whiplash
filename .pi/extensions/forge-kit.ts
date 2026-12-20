import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const REMINDER_MARKER = "forge-kit:pi-adapter reminder";
const REMINDER = `${REMINDER_MARKER}
forge-kit is installed as a Pi package.
Use /forge-kit:compile-directive for multi-action, vague or risky coding requests: compile, lint, preview, then execute after approval.
Use /forge-kit:preview-directive to compile and show only, /forge-kit:show-last-directive to reprint the last saved directive, and /forge-kit:setup-project once per repository.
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

export default function forgeKitPiExtension(pi: ExtensionAPI) {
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
