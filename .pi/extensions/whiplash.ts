import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const REMINDER_MARKER = "whiplash:pi-adapter reminder";
const REMINDER = `${REMINDER_MARKER}
whiplash is installed as a Pi package.
Use /whiplash:compile-directive for multi-action, vague or risky coding requests: compile, lint, preview, then execute after approval.
Use /whiplash:preview-directive to compile and show only, /whiplash:show-last-directive to reprint the last saved directive, and /whiplash:setup-project once per repository.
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

export default function whiplashPiExtension(pi: ExtensionAPI) {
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
