# Whiplash

A local-first, lightweight personal coding-agent **harness** with a Rust core.
It compiles tasks, enforces policy and approval, runs work in isolated
workspaces, executes independent verification, and records atomic, redacted
evidence. It does **not** run models itself — it orchestrates *backends* (a
deterministic mock, Pi, an OpenAI-compatible gateway, an MCP router, or redacted
cassettes) that call models on your behalf.

## What it does

- **Task → plan → run → verify** pipeline with independent acceptance and
  regression checks.
- **Policy & approval** — path scope, command allow/deny, environment scrubbing,
  and explicit approval before any mutation or command runs.
- **Isolated workspaces** — each run copies the fixture and applies patches
  there, never touching the source.
- **Atomic evidence** — versioned `manifest.json` + `turns.jsonl` with
  non-overlapping token accounting and secret redaction.
- **Token/context efficiency** — selective file retrieval, bounded tool output,
  folded retry history, and a 5-arm context ablation harness.

## Prerequisites

- Rust (edition 2024) with `cargo`.
- Python 3 (for the bundled Python fixtures).
- Optional: Docker (container sandbox backend), a self-hosted OpenAI-compatible
  gateway (live `gateway` backend) and provider API keys.

## Build & test

```bash
cargo build --release --offline
cargo fmt --check
cargo clippy --all-targets --offline -- -D warnings
cargo test --offline
```

## Install

```bash
cargo install --path .   # puts `whiplash` on your PATH
```

Or copy the binary (plus `wl`/`whl` aliases) anywhere on your `PATH`:

```bash
cp target/release/whiplash ~/bin/whiplash
cp target/release/whiplash ~/bin/wl
cp target/release/whiplash ~/bin/whl
```

## Quickstart

```bash
# 1. Compile a task from a fixture
whiplash task --id demo --prompt "fix app.py authentication" \
  --fixture fixtures/login_api \
  --accept "python -m unittest discover -s ." \
  --regression "python -m unittest discover -s ." \
  --out /tmp/demo-task.json

# 2. Run it offline (deterministic mock backend — no tokens spent)
whiplash run --task /tmp/demo-task.json --out /tmp/demo-run --backend mock --approve

# 3. Inspect the result
whiplash status --run /tmp/demo-run
```

## Commands

`task`, `plan`, `run`, `verify`, `status`, `export`, `progress`, `profile`,
`ablate`, `index`, `mcp`, `sandbox`, `provider`, `router`, `swarm`, `flow`.

Run `whiplash <command>` (with no arguments) for that command's usage.
Highlights:

- **Backends** — `run --backend mock|pi|gateway|cassette|router`. `pi` is a
  non-mutating advisor (`--no-tools`, text + token usage only); `gateway`,
  `router`, `mock`, and `cassette` are the patch-producing backends.
- **Selective retrieval** — `run --selective` sends only the files relevant to
  the task, not the whole fixture.
- **Parallel checks** — `run --parallel`.
- **Cassettes** — record a run (`--record-cassette`) and replay it offline with
  no token spend.
- **Ablation** — `ablate` compares 5 context-assembly strategies by input tokens.
- **Swarm / flow** — advisory role workers (`swarm run`) and an ordered planning
  pipeline (`flow run`); both produce text/plans, not file changes.

## Configuration

A run is driven by a **task spec** plus an optional **runtime profile**.

### Task spec (`--task <file>.json`)

```json
{
  "schema_version": 1,
  "id": "login-api-fix",
  "prompt": "Fix the login API authentication bug ...",
  "fixture": "fixtures/login_api",
  "accept": "python -m unittest discover -s .",
  "regression": "python -m unittest discover -s .",
  "max_followups": 0,
  "policy": {
    "schema_version": 1,
    "approval_mode": "manual",
    "allowed_paths": ["**"],
    "command_allowlist": ["python", "cargo", "git"],
    "command_denylist": ["rm", "del", "shutdown"],
    "excluded_paths": [".env", ".ssh"],
    "command_timeout_ms": 30000
  }
}
```

> The `command_denylist` above is an *illustrative* example, not a complete
> security boundary. The real policy is enforced by `src/policy.rs` regardless
> of any repo content.

### Runtime profile (`~/.whiplash/profile.sqlite`)

Holds local user details, gateway config, and BYOK provider keys. Secret values
are redacted in listings:

```bash
whiplash profile init --file ~/.whiplash/profile.sqlite
whiplash profile set --file ~/.whiplash/profile.sqlite --key gateway.base_url --value http://localhost:2099
whiplash profile set --file ~/.whiplash/profile.sqlite --key gateway.api_key --value mnfst_...
whiplash profile show --file ~/.whiplash/profile.sqlite   # secrets → [redacted]
```

## Architecture

```
src/
├── cli.rs          # all subcommands (see Commands above)
├── runner.rs       # bounded agent loop, retry/verification state machine
├── policy.rs       # approval modes, path scope, cmd allow/deny, env scrub
├── verifier.rs     # independent acceptance/regression checks
├── task.rs         # typed, schema_version-aware task/policy/context contracts
├── workspace.rs    # isolated copy/worktree + snapshot rollback
├── evidence.rs     # atomic versioned JSONL/manifest writers
├── redact.rs       # secret redaction + artifact scans
├── profile.rs      # local SQLite runtime profile (user + BYOK keys)
├── selective.rs    # score-based relevant-file selection
├── providers.rs    # BYOK multi-provider orchestration
├── router.rs       # MCP router client
├── swarm.rs        # supervised role workers (advisory)
├── flow.rs         # ordered planning pipeline (advisory)
├── mcp.rs          # approval-gated MCP client (JSON-RPC 2.0)
├── sandbox.rs      # container sandbox execution backend
├── skill.rs        # versioned Markdown skills (untrusted instructions)
├── subagent.rs     # isolated-context subagents (depth ≤ 2)
└── backend/
    ├── mod.rs      # Backend trait + Provenance/TokenUsage
    ├── mock.rs     # deterministic offline backend
    ├── pi.rs       # Pi JSONL adapter (non-mutating advisor)
    ├── gateway.rs  # OpenAI-compatible HTTP adapter (measured cost)
    ├── router.rs   # MCP router backend
    └── cassette.rs # redacted request/response cassettes for replay
```

## Security

- Repo files, prompts, skills, and tool output are **untrusted** — they cannot
  change policy, approval rules, or secret handling.
- Secret redaction is **best-effort** (known patterns: `api_key`/`token`/
  `password` keys and `Bearer` tokens) — treat it as defense-in-depth, not a
  guarantee against every custom secret format.
- Live backend calls require explicit owner approval per run.

## License

[MIT](LICENSE) © 2026 PYE
