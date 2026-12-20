# Routing evals

`edict-skill.json` holds should-trigger and should-not-trigger prompts for the
core skill. Shape follows the positive/negative trigger split from the
agent-skills reference:

- `skill_name`: skill under test.
- `trigger.positive[]`: `{ prompt, top_k }`; each prompt should select the
  skill within `top_k`.
- `trigger.negative[]`: `{ prompt, owner }`; each prompt should pass through
  (`direct-answer`), become a direct edit (`direct-edit`), honor `//raw`
  (`raw-bypass`), or stay in conversation.

Case count: 12 positive + 12 negative = 24 cases. No routing results are
measured yet; this file is the deterministic case set for harness-level
routing checks.
