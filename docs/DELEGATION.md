# Delegation for harnesses without subagents

The rule: the agent that verifies is never the agent that did the work.
Reason: self-review repeats the executor's blind spots and turns a report into
a self-certificate.

## Two-agent harnesses

For `full` missions, run the executor and an independent verifier. `advise.cjs`
prints the plan, agent count and approval questions before any agent starts.
Spawn nothing until the user answers the questions. The verifier reads the
directive, report and diff, runs `verify.cjs`, and returns `VERIFIED` or
`REJECTED` with failing checks.

## Single-agent harnesses

Where the harness cannot spawn a second agent:

- `verify.cjs` is the only completion authority. Exit 0 marks the mission done;
  a non-zero exit is a failure even if the executor believes the work is done.
- The report records that no independent agent was available and labels the
  completion source as `script`.
- The human preview and report review cover judgment criteria that scripts
  cannot express, such as root-cause quality or visual layout.
- State the limitation in the report. Do not call the result independently
  verified by an agent when only the script checked it.

## Labels for findings and results

Every verdict names its source:

- `script`: `lint-directive.cjs`, `verify.cjs`, `validate-skills.cjs`,
  `lint-tone.cjs`, or a re-run acceptance command.
- `agent`: reviewer or verifier persona, or the executor's own report.
- `human`: preview approval, advise approval, or human review of judgment
  criteria.

## Worktrees

`full` missions work in `git worktree add ../.forge-kit-wt/<id>`. One writer per
worktree. Merge only after `verify.cjs` exits 0 and the human approves the
merge. Cleanup happens only after the mission reaches a terminal state.

## Dirty trees

If context reports `dirty: true`, ask the user to commit or stash before a
`standard` or `full` write mission. Reason: the claimed-vs-actual file check
compares against the working tree and needs a known start state.

## Audit findings

The agent that verifies a finding is never the agent that found it. When the
harness cannot spawn a second agent, mark the finding verdict `unverified` and
say so. `scripts/gate.cjs` rejects a verified finding without a verifier and
rejects an agent-verified finding where the verifier label equals the finder
label. Findings are leads, not proof.

## Regression evidence

`write-tests-first` records `regression.test_cmd`, `regression.base_ref` and
optional `regression.test_path` in the report. `verify.cjs` runs the command in
a temporary worktree at `base_ref` (with the test path copied in) and requires
a non-zero exit, then requires exit 0 in the working tree. Cleanup removes the
worktree even when the check fails.
