# Glossary

## Terms

| Term | Definition | Defined in |
|---|---|---|
| directive | One compiled work order stored as JSON and validated against the directive schema. | skills/compile-directive/schemas/directive.md |
| preview | The rendered directive shown to the human before execution. | skills/compile-directive/schemas/directive.md |
| RAW_INTENT | The user message kept verbatim with the directive; it wins on conflict. | skills/compile-directive/SKILL.md |
| SPEC_REFS | Optional JSON Pointers in a directive that cite saved spec fields. | skills/compile-directive/schemas/directive.md |
| spec_refs | The JSON field that carries SPEC_REFS. | skills/compile-directive/schemas/directive.md |
| spec | A JSON design export under .whiplash/specs such as ui-spec.json. | docs/design.md |
| studio | An offline HTML design tool built from a catalog and schema. | docs/design.md |
| catalog | The JSON options a studio builds itself from. | skills/design-ui-studio/SKILL.md |
| token | A named design value such as a color, spacing or radius. | docs/design-vocabulary-sources.md |
| tokens | The token object stored in a UI spec and compared with CSS. | skills/compile-directive/schemas/directive.md |
| blueprint | The offline feature-by-layer overview and gap report built from specs. | skills/view-blueprint/SKILL.md |
| gap | A deterministic inconsistency reported by check-blueprint.cjs. | skills/view-blueprint/SKILL.md |
| heuristic | A recommendation or derivation from a catalog rule or mapping that the human confirms. | skills/design-data-studio/SKILL.md |
| baseline | A content-id record of changed or audited files used for later comparison. | skills/compile-directive/schemas/report.md |
| mission | One stored record of a directive, its status, scope and history. | agents/verifier.md |
| role | One of investigator, builder or qa with a fixed authority level. | SCOPE.md |
| scope | The in and out path contract for a directive, enforced by verify.cjs. | SCOPE.md |
| budget | The file limit and retry limit in a directive. | skills/compile-directive/schemas/directive.md |
| acceptance | Binary conditions and exact commands that define done. | skills/compile-directive/schemas/directive.md |
| acceptance_commands | The exact commands verify.cjs re-runs for a directive. | skills/compile-directive/schemas/directive.md |
| gate | A script checkpoint that exits non-zero when a rule fails. | skills/audit-project/SKILL.md |
| human | A result or approval confirmed by a person. | docs/DELEGATION.md |
| agent | A result or finding produced by an agent, not by a script. | docs/DELEGATION.md |
| script | A deterministic zero-dependency Node program whose exit code is evidence. | docs/DELEGATION.md |
| investigator | The read-only role for finding and proving causes. | docs/reference-notes.md |
| builder | The scoped-write role for fixes, features and refactors. | docs/design.md |
| qa | The test-only role for verification and regression tests. | evals/run-eval.md |
| compiled | Mission status after a directive passes lint. | skills/compile-directive/scripts/state.cjs |
| approved | Mission status after human approval of the preview. | skills/compile-directive/scripts/state.cjs |
| running | Mission status while the executor works. | skills/compile-directive/scripts/state.cjs |
| verified | Terminal mission status after verify.cjs passes. | skills/compile-directive/scripts/state.cjs |
| failed | Mission status after verification fails. | skills/compile-directive/scripts/state.cjs |
| blocked | Mission status when a human rejection, conflict or refusal stops work. | skills/compile-directive/scripts/state.cjs |
| done | Report status that allows verification to pass. | skills/compile-directive/schemas/report.md |
| unverified | Finding or browser verdict with no independent verification. | skills/audit-project/SKILL.md |
| refuted | Finding verdict after verification contradicts the lead. | schemas/findings.schema.json |
| finding | One audit lead with id, severity, location, evidence, impact, fix, verdict and source. | schemas/findings.schema.json |
| source | The label naming where a finding or result came from: script, agent or human. | docs/DELEGATION.md |
| verdict | The verification state of a finding: unverified, verified or refuted. | schemas/findings.schema.json |
| red | The first test step: the regression test fails before the fix. | skills/write-tests-first/SKILL.md |
| green | The second test step: the fix makes the test and relevant suite pass. | skills/write-tests-first/SKILL.md |
| refactor | The clean-up step after green while tests stay passing. | skills/write-tests-first/SKILL.md |
| test_cmd | Report field for the regression command verify.cjs runs. | skills/compile-directive/schemas/report.md |
| base_ref | Report field for the pre-change commit the regression test runs against. | skills/compile-directive/schemas/report.md |
| test_path | Report field for the test file copied into the base_ref worktree. | skills/compile-directive/schemas/report.md |
| event | One analytics occurrence with trigger screen, properties, PII and consent flags. | schemas/analytics-spec.schema.json |
| PII | Personal data that requires consent and minimization rules. | skills/embed-analytics/SKILL.md |
| consent | The permission flag required before sending PII events or properties. | skills/embed-analytics/SKILL.md |
| dashboard | One analytics metric definition with chart type, placement and refresh. | schemas/analytics-spec.schema.json |
| placement | Where analytics appears: dedicated page, embedded cards, drawer or widget. | skills/embed-analytics/SKILL.md |
| vendor_neutral | Spec property requiring no provider SDK or network call. | schemas/analytics-spec.schema.json |
| schema_version | The first field of every schema, directive, report and spec; always 1. | skills/compile-directive/schemas/directive.md |
| created_at | Creation timestamp field on a directive or spec. | evals/studio-specs/analytics/invalid.json |
| selections | The chosen option ids and state stored in a studio spec. | evals/studio-specs/analytics/invalid.json |
| search | A catalog feature option for query input, results and empty state. | studios/flow/catalog/features.json |
| plain-language | A definition written without jargon so vocabulary teaches itself. | skills/design-ui-studio/SKILL.md |
| go | The literal preview reply that allows execution. | skills/compile-directive/SKILL.md |
| not measured | The honest estimate value when no measured run data exists. | skills/compile-directive/scripts/advise.cjs |
| BLOCKED | Refusal prefix that stops work and states what is missing or conflicting. | skills/compile-directive/SKILL.md |
| REJECTED | Refusal prefix for an illegal status transition. | agents/verifier.md |
| VERIFIED | Verifier verdict when verify.cjs exits 0 and findings match the diff. | agents/verifier.md |
| CLEAN | Reviewer verdict with no issues found. | agents/reviewer.md |
| NEEDS_EDIT | Reviewer verdict when the directive or report needs changes. | agents/reviewer.md |
| HEAD | Git reference for the commit before the current change. | skills/write-tests-first/SKILL.md |
| //raw | Message prefix that bypasses compilation and passes the rest through verbatim. | skills/compile-directive/SKILL.md |
| specs | The gather-context object holding validated ui, flow, data and analytics entries. | docs/design.md |
| context | The JSON facts emitted by gather-context.cjs for a compile. | skills/compile-directive/SKILL.md |
| finding | One audit lead with evidence, impact, fix, verdict and source. | schemas/findings.schema.json |
| blueprint-gaps.json | The gap report written by check-blueprint.cjs. | skills/view-blueprint/SKILL.md |
| scope_sha256 | The hash column of docs/scope-log.md matched against SCOPE.md. | docs/scope-log.md |
| window | The review window of scope changes; the scope log records approval. | docs/design.md |
| scope log | The table in docs/scope-log.md recording each scope change and its hash. | CHANGELOG.md |
| heuristic label | The visible marker that a recommendation is heuristic, not a measured guarantee. | skills/design-data-studio/SKILL.md |
| module | A code unit the builder may change inside scope. | docs/design.md |
| service | An application component inside the repository. | docs/skill-catalog.md |
| viewport widths | The screen widths checked for a UI change. | skills/compile-directive/roles/builder.md |
| UI spec | The ui-spec.json export from the UI studio. | skills/design-ui-studio/SKILL.md |
| visual direction | The art direction preset and overrides chosen in the UI studio. | skills/design-ui-studio/SKILL.md |
| design token | A named design value exported by the UI studio. | skills/design-ui-studio/SKILL.md |
| vocabulary panel | The studio panel that shows plain-language option definitions on focus. | skills/design-ui-studio/SKILL.md |
| live preview | The studio sample application re-rendered after every change. | docs/design.md |
| compare | The studio mode showing two directions side by side. | skills/design-ui-studio/SKILL.md |
| shuffle | The studio action randomizing unlocked fields. | skills/design-ui-studio/SKILL.md |
| lock | The studio control that holds a field during shuffle. | skills/design-ui-studio/SKILL.md |
| baseline.json | The file verify.cjs writes after a pass with changed files and hashes. | skills/compile-directive/schemas/report.md |
| blueprint.html | The offline overview HTML built by build-blueprint.cjs. | skills/view-blueprint/SKILL.md |
| context.json | The saved gather-context output file. | skills/compile-directive/SKILL.md |
| directive.json | The saved directive file validated by lint-directive.cjs. | skills/compile-directive/SKILL.md |
| report.json | The executor report checked by verify.cjs. | skills/compile-directive/schemas/report.md |
| last-directive.json | The copy of the most recent passing directive. | skills/show-last-directive/SKILL.md |
| scope-log.md | The scope approval log file. | SCOPE.md |
| check-scope.cjs | The script that checks SCOPE.md structure, coverage and hash. | SCOPE.md |
| lint-terms.cjs | The script that checks banned terms and backticked token resolution. | SCOPE.md |
| lint-tone.cjs | The script that checks commandship register rules. | SCOPE.md |
| validate-skills.cjs | The script that checks skill anatomy, frontmatter and manifests. | SCOPE.md |
| skill | A prebuilt app-building playbook loaded into a benchmark arm; its token cost counts toward that arm's total. | benchmark/README.md |
| thinking | Hidden reasoning tokens emitted by a model, logged separately and included in total tokens. | benchmark/README.md |
| state.cjs | The mission state script with transitions, scope amendments and atomic writes. | SCOPE.md |
| advise.cjs | The pre-spawn advisor that prints plan, agent count and questions. | SCOPE.md |
| gather-context.cjs | The script that emits repo facts and validated specs as JSON. | SCOPE.md |
| verify.cjs | The completion verifier for report, scope, budget, commands and evidence. | SCOPE.md |
| lint-directive.cjs | The directive gate for schema, grounding, spec pointers and secrets. | SCOPE.md |
| gate.cjs | The fail-closed findings validator for audits. | SCOPE.md |
| check-tokens.cjs | The script that compares CSS custom properties with UI spec tokens. | SCOPE.md |
| check-blueprint.cjs | The script that writes the deterministic blueprint gap report. | SCOPE.md |
| handoff note | The short state and next-command note for the next session. | evals/routing/audit-project.json |
| test plan | The JSON plan of behaviors, levels, reasons and coverage mappings. | skills/plan-tests/SKILL.md |
| tracking plan | The analytics events, properties, triggers, PII and consent definitions. | skills/embed-analytics/SKILL.md |
| read-only | Authority that permits no file changes except artifacts under .whiplash. | SCOPE.md |
| test-only | Authority that permits test files only when the directive names them. | SCOPE.md |
| user-invoked | A skill marked disable-model-invocation and run by the user. | docs/design.md |
| model-invoked | A skill or role loaded by the host or another skill without a slash command. | AGENTS.md |
| command wrapper | The Markdown file under commands/ that points at a user-invoked skill. | docs/adapters/codex.md |
| dirty | Context flag that the working tree has uncommitted changes. | docs/DELEGATION.md |
| project_id | The first root commit hash, remote URL fallback or resolved root path. | docs/technical-guide.md |
| retry | One re-run after verify.cjs fails, capped by budget.max_retries. | skills/compile-directive/SKILL.md |
| worktree | A separate git checkout at ../.whiplash-wt for full missions. | skills/compile-directive/SKILL.md |
| whiplash | The project and package name. | .claude-plugin/marketplace.json |
| whiplash/whiplash | The repository name. | docs/design.md |
| .whiplash/ | The local artifact directory ignored by git. | agents/reviewer.md |
| .whiplash/specs/ | The directory holding user-authored JSON specs. | docs/design.md |
| .whiplash/last-directive.json |  | skills/show-last-directive/SKILL.md |
| .whiplash/report.json | The executor report file verified by verify.cjs. | agents/reviewer.md |
| .whiplash/directive.json | The current compiled directive file. | agents/reviewer.md |
| .whiplash/baseline.json | The verification baseline file with changed file hashes. | docs/technical-guide.md |
| .whiplash/specs/ui-spec.json | The saved UI studio spec path. | docs/design.md |
| .whiplash/blueprint-gaps.json | The default blueprint gap report path. | docs/design.md |
| .whiplash/blueprint.html | The default blueprint overview HTML path. | docs/technical-guide.md |
| .whiplash/context.json | The saved gather-context output path. | skills/compile-directive/SKILL.md |
| .whiplash/audit-baseline.json | The default audit baseline path. | skills/audit-project/SKILL.md |
| ui-spec.json | The UI studio spec file name. | docs/design-vocabulary-sources.md |
| flow-spec.json | The flow studio spec file name. | docs/design.md |
| data-spec.json | The data studio spec file name. | docs/design.md |
| analytics-spec.json | The analytics spec file name. | docs/design.md |
| test-plan.json | The test plan file name written by plan-tests. | docs/design.md |
| tokens.css | The optional CSS custom properties file exported from the UI studio. | docs/design.md |
| ui-spec | The short alias for ui-spec.json in spec_refs pointers. | docs/design-vocabulary-sources.md |
| ui_spec | The eval task field naming the UI spec fixture. | docs/design.md |
| ui | The UI studio key in context specs. | .github/workflows/ci.yml |
| flow | The flow studio key in context specs. | CHANGELOG.md |
| data | The data studio key in context specs. | CHANGELOG.md |
| .cjs | The CommonJS script file extension used by shipped zero-dependency scripts. | .github/workflows/ci.yml |
| node:test | The Node built-in test runner used for unit tests. | CONTRIBUTING.md |
| file:line | The evidence format naming a file and line number. | agents/reviewer.md |
| disable-model-invocation | Frontmatter field marking a user-invoked skill. | CONTRIBUTING.md |

| .whiplash/specs/flow-spec.json | The saved flow spec path. | docs/technical-guide.md |
| .whiplash/specs/data-spec.json | The saved data spec path. | docs/technical-guide.md |
| .whiplash/specs/analytics-spec.json | The saved analytics spec path. | docs/technical-guide.md |
| .whiplash/specs/test-plan.json | The saved test plan path. | docs/design.md |
| flow-spec | Short alias for flow-spec.json in spec_refs pointers. | docs/design.md |
| data-spec | Short alias for data-spec.json in spec_refs pointers. | docs/design.md |
| analytics-spec | Short alias for analytics-spec.json in spec_refs pointers. | CHANGELOG.md |
| unit | Test level for pure logic with no external boundary. | CONTRIBUTING.md |
| integration | Test level for module, storage or routing boundaries. | docs/design.md |
| end-to-end | Test level for a user journey across screens or services. | evals/routing/plan-tests.json |
| covers | Test plan field listing feature ids, spec refs or criteria a test covers. | docs/adapters/pi.md |
| items[].covers | The test plan coverage field read by the blueprint viewer. | docs/design.md |
| proposed | ADR status before the user accepts the decision. | skills/compile-directive/scripts/state.cjs |
| stack | The detected language and tool stack from gather-context.cjs. | docs/design-vocabulary-sources.md |
| not detected | Setup report value when no test command is found. | skills/setup-project/SKILL.md |
| pip-audit | Example ecosystem audit command for Python projects. | skills/audit-project/SKILL.md |
| $API_KEY | Example environment variable name referenced instead of a literal credential. | skills/compile-directive/schemas/directive.md |
| Features x screens | The flow studio tab crossing features against screens. | skills/design-flow-studio/SKILL.md |
| Reply "go" to execute, or edit/reject. | The literal preview closing line that asks for approval. | skills/compile-directive/schemas/directive.md |
| Preview only. No files changed. Run /whiplash:compile-directive to execute. | The literal preview-only closing line. | skills/preview-directive/SKILL.md |
| skill_name | Routing case field naming the skill under test. | evals/routing/audit-project.json |
| trigger | Routing case object holding positive and negative cases. | docs/design.md |
| positive | Routing case list of prompts that should select the skill. | docs/reference-notes.md |
| negative | Routing case list of prompts that should not select the skill. | docs/reference-notes.md |
| owner | Routing case field naming the skill or direct answer that should win. | .claude-plugin/marketplace.json |
| top_k | Routing case field for the accepted ranking position. | evals/routing/audit-project.json |
| raw_prompt | Eval task field holding the user prompt given to every arm. | evals/run-eval.md |
| category | Eval task field naming the task type. | .codex-plugin/plugin.json |
| repo_fixture | Eval task field naming the fixture repository or empty directory. | evals/run-eval.md |
| expected_acceptance_command | Eval task field naming the command that decides success. | evals/run-eval.md |
| direct-answer | Routing owner for prompts answered directly. | evals/routing/compile-directive.json |
| direct-edit | Routing owner for prompts answered with one direct edit. | evals/routing/compile-directive.json |
| raw-bypass | Routing owner for prompts using the //raw prefix. | evals/routing/compile-directive.json |
| none | Eval expected command value when no command applies. | evals/run-eval.md |
| empty-directory | Eval fixture value for a clean-slate empty folder. | evals/run-eval.md |
| must | Grammar word reserved for hard rules with a reason. | .github/workflows/ci.yml |
| must not | Grammar phrase reserved for hard prohibitions with a reason. | skills/compile-directive/scripts/lint-directive.cjs |
| report | The executor report verified against git reality. | agents/reviewer.md |
| prefers-reduced-motion | CSS media query honored by studio and sample transitions. | docs/design-vocabulary-sources.md |
| border-radius | CSS property used for the border radius scale. | docs/design-vocabulary-sources.md |
| box-shadow | CSS property used for elevation tokens. | docs/design-vocabulary-sources.md |
| font-family | CSS property used for typography font stacks. | docs/design-vocabulary-sources.md |
| font-size | CSS property used for the type scale. | docs/design-vocabulary-sources.md |
| flex | Flexbox layout vocabulary used by the layout system catalog. | docs/design-vocabulary-sources.md |
| grid | CSS grid layout vocabulary used by the layout system catalog. | docs/design-vocabulary-sources.md |
| toCssVariables | Token helper that renders CSS custom properties from UI tokens. | docs/design-vocabulary-sources.md |
| pi | The Pi coding agent host adapter target. | .claude-plugin/marketplace.json |
| ExtensionAPI | Pi extension type imported by the Pi adapter. | .pi/extensions/whiplash.ts |
| session_start | Pi extension event handled by the Pi adapter. | .pi/extensions/whiplash.ts |
| pi.extensions | Root package.json field listing Pi extension entry points. | docs/reference-notes.md |
| pi.skills | Root package.json field listing Pi skill directories. | docs/reference-notes.md |
| .env* | Environment files never read unless the directive names them. | skills/compile-directive/references/injection-and-secrets.md |
| specs_dir | project.json field naming the specs directory under .whiplash. | docs/design.md |
| state_dir | project.json field naming the local state directory .whiplash. | docs/design.md |
| verify-result.json | The file verify.cjs writes with pass, failures and mission_id. | docs/design.md |
| approve-scope | The state.cjs command that approves a pending scope amendment after human confirmation. | docs/design.md |
| propose-scope | The state.cjs command that records a pending scope amendment. | docs/design.md |
| reject-scope | The state.cjs command that rejects a pending scope amendment. | docs/design.md |
## Command verbs

| Verb | Use |
|---|---|
| INSPECT | Read a file or area before editing. |
| TRACE | Follow data or calls to an origin. |
| PROFILE | Measure where time or resources go. |
| IDENTIFY | Name a confirmed cause or finding with evidence. |
| REPRODUCE | Prove a failure with a command or test. |
| FIX | Change the smallest cause so the failure passes. |
| IMPLEMENT | Build the requested behavior. |
| REFACTOR | Restructure without changing behavior. |
| ADD | Create the named file, test or behavior. |
| REMOVE | Delete the named code or file. |
| PRESERVE | Keep the named behavior, API or data intact. |
| REJECT | Refuse the named out-of-scope change. |
| VERIFY | Run the check that proves the result. |
| RUN | Execute the named command and report its exit code. |
| REPORT | Return the result with evidence. |
| TRIAGE | Classify the request as question, fast edit or compiled task. |
| GATHER | Collect repository facts and specs with gather-context.cjs. |
| COMPILE | Turn the request and context into one directive. |
| PREVIEW | Show the directive and wait for approval. |
| EXECUTE | Perform the approved directive inside scope and budget. |
| STOP | End the skill at this point. |
| WAIT | Pause for a required human answer. |
| SHOW | Display the named artifact to the human. |
| CONFIRM | Ask the human to accept or reject a decision. |
| OPEN | Open the named file, studio or page. |
| READ | Read the named inputs before acting. |
| WRITE | Create the named artifact. |
| PICK | Choose one option using the stated rule. |
| RECORD | Store the named evidence or decision. |
| SAVE | Write the named artifact to disk. |
| EXPORT | Copy or download the spec JSON from a studio or skill. |
| VALIDATE | Run the validator or gate that proves the artifact. |
| ROUTE | Map the situation to one skill and state why. |
| LIST | Enumerate the named items. |
| ASK | Put one question to the user with a proposed default. |
| DEFINE | State the named questions or terms. |
| MAP | Connect items across two lists. |
| UPDATE | Change the named state or artifact. |
| CHECK | Inspect the named condition against its evidence. |
| APPLY | Put the named rule or change into effect. |
| SELECT | Choose the named options in a studio. |
| EDIT | Change the named artifact inside scope. |
| REVIEW | Read the named artifact for problems. |
| TEST | Run or write the named test check. |

| MINIMIZE | Reduce a reproduction to the smallest failing input. |
| HYPOTHESIZE | List candidate causes with confirming evidence. |
| INSTRUMENT | Probe or log to confirm or refute a hypothesis. |
| GUARD | Add a regression test that fails before the fix. |
## Banned terms

| Term | Reason |
|---|---|
| ministry, ministries, minister, ministerial | Not part of this project. Removed from all files |
| council | Not part of this project |
| chief of staff | Not part of this project |
| roadmap, coming soon, planned, future work, not implemented | The project states what it does and what it refuses. It makes no promises |
| v0.1, v0.2, v0.x, version 0. | Release labels do not appear in prose |
| v1 reader, schema version 2 | Compatibility prose removed. Every schema carries schema_version: 1 |

