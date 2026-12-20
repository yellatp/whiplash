# Routing evals

`compile-directive.json` holds should-trigger and should-not-trigger prompts for the
core skill. Shape follows the positive/negative trigger split from the
agent-skills reference:

- `skill_name`: skill under test.
- `trigger.positive[]`: { prompt, top_k }; each prompt should select the
  skill within `top_k`.
- `trigger.negative[]`: { prompt, owner }; each prompt should pass through
  (`direct-answer`), become a direct edit (`direct-edit`), honor `//raw`
  (`raw-bypass`), or stay in conversation.

Case count: one JSON file per skill, each with at least 5 positive and 5
negative cases (18 skills). The core `compile-directive.json` keeps its 12
positive and 12 negative cases. No routing results are measured yet; these
files are the deterministic case set for harness-level routing checks.
