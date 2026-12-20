# Hooks (optional)

`user-prompt-submit.cjs` is an opt-in helper for harnesses that expose a
UserPromptSubmit hook. It classifies a prompt and prints nothing for `//raw`,
questions or simple requests. For a multi-action or risky request it prints one
JSON object with an `additionalContext` hint pointing at `/forge-kit:compile-directive`.

Wiring depends on the host harness; configure the hook there to pass the user
prompt on stdin as JSON (`{"prompt": "..."}`) or plain text, and forward stdout
`additionalContext` into the prompt context. The helper performs no network
calls and writes no files.
