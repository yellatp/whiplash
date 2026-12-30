use crate::backend::Backend;
use crate::backend::cassette::{RecordingBackend, ReplayBackend};
use crate::backend::gateway::{GatewayBackend, GatewayConfig};
use crate::backend::mock::MockBackend;
use crate::backend::pi::{PiBackend, PiConfig};
use crate::backend::router::RouterBackend;
use crate::cancellation::CancellationToken;
use crate::context::{JsonContextSource, MarkdownContextSource};
use crate::diagnostics;
use crate::error::WhiplashError;
use crate::evidence::{Manifest, read_manifest};
use crate::flow::{ProjectBrief, run_flow};
use crate::index::RunIndex;
use crate::mcp::{McpClient, McpGate, StdioMcpTransport};
use crate::policy::{self, Approval};
use crate::profile::RuntimeProfile;
use crate::progress::{
    self, ActivityInput, DevelopmentStatus, PhaseApproval, ProgressDocument, TestResult,
    VerificationStatus,
};
use crate::providers::ProviderManager;
use crate::router::Router;
use crate::runner;
use crate::subagent::SubagentLimits;
use crate::swarm::{Role, run_swarm, run_swarm_parallel};
use crate::task::{TaskSpec, compile};
use crate::verifier;
use serde::Serialize;
use serde_json::{Value, json};
use std::fs;
use std::path::{Path, PathBuf};

pub fn run() -> Result<(), WhiplashError> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Some(command) = args.first() else {
        return Err(WhiplashError::usage(usage()));
    };
    match command.as_str() {
        "task" => task_command(&args[1..]),
        "plan" => plan_command(&args[1..]),
        "run" => run_command(&args[1..]),
        "verify" => verify_command(&args[1..]),
        "status" => status_command(&args[1..]),
        "export" => export_command(&args[1..]),
        "progress" => progress_command(&args[1..]),
        "profile" => profile_command(&args[1..]),
        "ablate" => ablate_command(&args[1..]),
        "index" => index_command(&args[1..]),
        "mcp" => mcp_command(&args[1..]),
        "sandbox" => sandbox_command(&args[1..]),
        "provider" => provider_command(&args[1..]),
        "router" => router_command(&args[1..]),
        "swarm" => swarm_command(&args[1..]),
        "flow" => flow_command(&args[1..]),
        _ => Err(WhiplashError::usage(usage())),
    }
}

fn task_command(args: &[String]) -> Result<(), WhiplashError> {
    let mut task = TaskSpec::new(
        required(args, "--id")?,
        required(args, "--prompt")?,
        PathBuf::from(required(args, "--fixture")?),
        required(args, "--accept")?,
        required(args, "--regression")?,
    );
    if let Some(value) = optional(args, "--max-followups") {
        task.max_followups = value
            .parse()
            .map_err(|_| WhiplashError::usage("--max-followups must be a non-negative integer"))?;
    }
    if let Some(value) = optional(args, "--timeout-ms") {
        task.policy.command_timeout_ms = value
            .parse()
            .map_err(|_| WhiplashError::usage("--timeout-ms must be a positive integer"))?;
    }
    if let Some(path) = optional(args, "--context-json") {
        task.context.json = Some(JsonContextSource {
            path: PathBuf::from(path),
            select: list_option(args, "--context-json-select"),
        });
    }
    if let Some(path) = optional(args, "--context-markdown") {
        task.context.markdown = Some(MarkdownContextSource {
            path: PathBuf::from(path),
            sections: list_option(args, "--context-markdown-sections"),
        });
    }
    if optional(args, "--skills").is_some() {
        task.skills = list_option(args, "--skills")
            .into_iter()
            .map(PathBuf::from)
            .collect();
    }
    if has_flag(args, "--selective") {
        task.selective = true;
    }
    task.validate().map_err(WhiplashError::usage)?;
    let output = required(args, "--out")?;
    let json = serde_json::to_string_pretty(&task)
        .map_err(|error| WhiplashError::internal(error.to_string()))?;
    fs::write(&output, &json)
        .map_err(|error| WhiplashError::internal(format!("cannot write task {output}: {error}")))?;
    println!("{json}");
    Ok(())
}

fn plan_command(args: &[String]) -> Result<(), WhiplashError> {
    let task = read_task(&required(args, "--task")?)?;
    print_json(&compile(&task))
}

fn run_command(args: &[String]) -> Result<(), WhiplashError> {
    let mut task = read_task(&required(args, "--task")?)?;
    if has_flag(args, "--parallel") {
        task.policy.parallel_checks = true;
    }
    if has_flag(args, "--selective") {
        task.selective = true;
    }
    let run_dir = PathBuf::from(required(args, "--out")?);
    let approval = Approval {
        approved: has_flag(args, "--approve"),
        approver: "cli".to_string(),
    };
    let backend_name = optional(args, "--backend").unwrap_or_else(|| "mock".to_string());
    match backend_name.as_str() {
        "mock" => {
            let backend: Box<dyn Backend> = Box::new(MockBackend::login_api_fix());
            let manifest = run_with_optional_recording(&task, &run_dir, backend, approval, args)?;
            print_json(&manifest)
        }
        "pi" => {
            let timeout_ms = optional(args, "--pi-timeout-ms")
                .map(|value| {
                    value.parse().map_err(|_| {
                        WhiplashError::usage("--pi-timeout-ms must be a positive integer")
                    })
                })
                .transpose()?
                .unwrap_or(task.policy.command_timeout_ms);
            let allowed_tools = if optional(args, "--pi-tools").is_some() {
                list_option(args, "--pi-tools")
            } else {
                PiConfig::default().allowed_tools
            };
            let config = PiConfig {
                binary: PathBuf::from(
                    optional(args, "--pi-binary").unwrap_or_else(|| "pi".to_string()),
                ),
                timeout_ms,
                allow_inner_tools: has_flag(args, "--pi-allow-inner-tools"),
                allowed_tools,
                provider: optional(args, "--pi-provider"),
                model: optional(args, "--pi-model"),
            };
            config.validate().map_err(WhiplashError::usage)?;
            let backend: Box<dyn Backend> = Box::new(PiBackend::new(config));
            let manifest = run_with_optional_recording(&task, &run_dir, backend, approval, args)?;
            print_json(&manifest)
        }
        "gateway" => {
            let timeout_ms = optional(args, "--gateway-timeout-ms")
                .map(|value| {
                    value.parse().map_err(|_| {
                        WhiplashError::usage("--gateway-timeout-ms must be a positive integer")
                    })
                })
                .transpose()?
                .unwrap_or(task.policy.command_timeout_ms);
            let mut config = GatewayConfig {
                base_url: optional(args, "--gateway-base-url").unwrap_or_default(),
                api_key: optional(args, "--gateway-api-key").unwrap_or_default(),
                model: optional(args, "--gateway-model").unwrap_or_default(),
                run_id: optional(args, "--gateway-run-id").unwrap_or_else(|| task.id.clone()),
                agent_name: optional(args, "--gateway-agent-name"),
                admin_api_key: None,
                timeout_ms,
            };
            if let Some(profile_path) = optional(args, "--profile") {
                let profile = RuntimeProfile::open(&PathBuf::from(&profile_path))
                    .map_err(WhiplashError::internal)?;
                if config.base_url.is_empty() {
                    config.base_url = profile
                        .get("gateway.base_url")
                        .map_err(WhiplashError::internal)?
                        .unwrap_or_default();
                }
                if config.api_key.is_empty() {
                    config.api_key = profile
                        .get("gateway.api_key")
                        .map_err(WhiplashError::internal)?
                        .unwrap_or_default();
                }
                if config.model.is_empty() {
                    config.model = profile
                        .get("gateway.model")
                        .map_err(WhiplashError::internal)?
                        .unwrap_or_default();
                }
                if config.agent_name.is_none() {
                    config.agent_name = profile
                        .get("gateway.agent_name")
                        .map_err(WhiplashError::internal)?;
                }
                if config.admin_api_key.is_none() {
                    config.admin_api_key = profile
                        .get("gateway.admin_api_key")
                        .map_err(WhiplashError::internal)?;
                }
            }
            if config.base_url.is_empty() {
                config.base_url = GatewayConfig::default().base_url;
            }
            if config.model.is_empty() {
                config.model = GatewayConfig::default().model;
            }
            config.validate().map_err(WhiplashError::usage)?;
            let backend: Box<dyn Backend> = Box::new(GatewayBackend::new(config));
            let manifest = run_with_optional_recording(&task, &run_dir, backend, approval, args)?;
            print_json(&manifest)
        }
        "cassette" => {
            let path = PathBuf::from(required(args, "--cassette")?);
            let mut backend = ReplayBackend::load(&path).map_err(WhiplashError::internal)?;
            let manifest = runner::run_task_with_backend_and_approval(
                &task,
                &run_dir,
                &mut backend,
                approval,
            )?;
            print_json(&manifest)
        }
        "router" => {
            let command = required(args, "--server")?;
            let cmd_args = list_option(args, "--args");
            let allow = list_option(args, "--allow");
            let deny = list_option(args, "--deny");
            let model = optional(args, "--model").unwrap_or_else(|| "auto".to_string());
            let client = McpClient::new(
                Box::new(
                    StdioMcpTransport::spawn(&command, &cmd_args)
                        .map_err(WhiplashError::internal)?,
                ),
                McpGate {
                    allowed_tools: allow,
                    denied_tools: deny,
                },
            );
            let backend: Box<dyn Backend> =
                Box::new(RouterBackend::new(Router::new(client), model));
            let manifest = run_with_optional_recording(&task, &run_dir, backend, approval, args)?;
            print_json(&manifest)
        }
        _ => Err(WhiplashError::usage(format!(
            "unknown backend: {backend_name}; expected mock, pi, gateway, cassette, or router"
        ))),
    }
}

fn run_with_optional_recording(
    task: &TaskSpec,
    run_dir: &Path,
    backend: Box<dyn Backend>,
    approval: Approval,
    args: &[String],
) -> Result<Manifest, WhiplashError> {
    if let Some(cassette_path) = optional(args, "--record-cassette") {
        let mut recording = RecordingBackend::new(backend);
        let manifest =
            runner::run_task_with_backend_and_approval(task, run_dir, &mut recording, approval)?;
        recording
            .save(&PathBuf::from(cassette_path))
            .map_err(WhiplashError::internal)?;
        Ok(manifest)
    } else {
        let mut backend = backend;
        runner::run_task_with_backend_and_approval(task, run_dir, &mut *backend, approval)
    }
}

fn verify_command(args: &[String]) -> Result<(), WhiplashError> {
    let task = read_task(&required(args, "--task")?)?;
    let workspace = PathBuf::from(required(args, "--workspace")?);
    let approval = Approval::approved("cli-verify");
    policy::authorize(&task.policy, &approval, policy::PolicyAction::Command)
        .map_err(WhiplashError::policy)?;
    let cancellation = CancellationToken::new();
    let (acceptance, regression) = verifier::run_checks_with_control(
        &workspace,
        &task.accept,
        &task.regression,
        &task.policy,
        &cancellation,
    );
    let passed = acceptance.passed && regression.passed;
    print_json(&vec![acceptance.clone(), regression.clone()])?;
    runner::check_control_error(&acceptance)?;
    runner::check_control_error(&regression)?;
    if passed {
        Ok(())
    } else {
        Err(WhiplashError::verification("verification failed"))
    }
}

fn status_command(args: &[String]) -> Result<(), WhiplashError> {
    let run_dir = PathBuf::from(required(args, "--run")?);
    print_json(&read_manifest(&run_dir).map_err(WhiplashError::internal)?)
}

fn export_command(args: &[String]) -> Result<(), WhiplashError> {
    let run_dir = PathBuf::from(required(args, "--run")?);
    let output_dir = PathBuf::from(required(args, "--out")?);
    let path = diagnostics::export(&run_dir, &output_dir).map_err(WhiplashError::internal)?;
    println!("{}", path.display());
    Ok(())
}

fn progress_command(args: &[String]) -> Result<(), WhiplashError> {
    let Some(subcommand) = args.first() else {
        return Err(WhiplashError::usage(progress_usage()));
    };
    match subcommand.as_str() {
        "init" => progress_init(&args[1..]),
        "show" => progress_show(&args[1..]),
        "update" => progress_update(&args[1..]),
        "export" => progress_export(&args[1..]),
        _ => Err(WhiplashError::usage(progress_usage())),
    }
}

fn profile_command(args: &[String]) -> Result<(), WhiplashError> {
    let Some(subcommand) = args.first() else {
        return Err(WhiplashError::usage(profile_usage()));
    };
    match subcommand.as_str() {
        "init" => {
            let path = PathBuf::from(required(args, "--file")?);
            let profile = RuntimeProfile::open(&path).map_err(WhiplashError::internal)?;
            print_json(&json!({
                "profile": path.display().to_string(),
                "keys": profile.entries().map_err(WhiplashError::internal)?.len()
            }))
        }
        "set" => {
            let path = PathBuf::from(required(args, "--file")?);
            let key = required(args, "--key")?;
            let value = required(args, "--value")?;
            let profile = RuntimeProfile::open(&path).map_err(WhiplashError::internal)?;
            profile.set(&key, &value).map_err(WhiplashError::internal)?;
            print_json(&json!({ "set": key }))
        }
        "get" => {
            let path = PathBuf::from(required(args, "--file")?);
            let key = required(args, "--key")?;
            let profile = RuntimeProfile::open(&path).map_err(WhiplashError::internal)?;
            match profile.get(&key).map_err(WhiplashError::internal)? {
                Some(value) => println!("{value}"),
                None => {
                    return Err(WhiplashError::usage(format!(
                        "profile key not found: {key}"
                    )));
                }
            }
            Ok(())
        }
        "show" => {
            let path = PathBuf::from(required(args, "--file")?);
            let profile = RuntimeProfile::open(&path).map_err(WhiplashError::internal)?;
            print_json(
                &profile
                    .entries_redacted()
                    .map_err(WhiplashError::internal)?,
            )
        }
        "remove" => {
            let path = PathBuf::from(required(args, "--file")?);
            let key = required(args, "--key")?;
            let profile = RuntimeProfile::open(&path).map_err(WhiplashError::internal)?;
            profile.remove(&key).map_err(WhiplashError::internal)?;
            print_json(&json!({ "removed": key }))
        }
        _ => Err(WhiplashError::usage(profile_usage())),
    }
}

fn ablate_command(args: &[String]) -> Result<(), WhiplashError> {
    let fixture = PathBuf::from(required(args, "--fixture")?);
    let out_dir = PathBuf::from(optional(args, "--out").unwrap_or_else(|| "docs/eval".to_string()));
    let report = crate::ablation::run(&fixture).map_err(WhiplashError::internal)?;
    fs::create_dir_all(&out_dir).map_err(|error| WhiplashError::internal(error.to_string()))?;
    let json = serde_json::to_string_pretty(&report)
        .map_err(|error| WhiplashError::internal(error.to_string()))?;
    fs::write(out_dir.join("ablation.json"), &json)
        .map_err(|error| WhiplashError::internal(error.to_string()))?;
    let markdown = crate::ablation::render_markdown(&report);
    fs::write(out_dir.join("ablation.md"), &markdown)
        .map_err(|error| WhiplashError::internal(error.to_string()))?;
    println!("{json}");
    Ok(())
}

fn index_command(args: &[String]) -> Result<(), WhiplashError> {
    let Some(subcommand) = args.first() else {
        return Err(WhiplashError::usage(
            "usage: whiplash index <add|list> [options]\nadd: --file <db> --run <dir>\nlist: --file <db>",
        ));
    };
    match subcommand.as_str() {
        "add" => {
            let path = PathBuf::from(required(args, "--file")?);
            let run_dir = PathBuf::from(required(args, "--run")?);
            let index = RunIndex::open(&path).map_err(WhiplashError::internal)?;
            let summary = index.index_run(&run_dir).map_err(WhiplashError::internal)?;
            print_json(&summary)
        }
        "list" => {
            let path = PathBuf::from(required(args, "--file")?);
            let index = RunIndex::open(&path).map_err(WhiplashError::internal)?;
            print_json(&index.list().map_err(WhiplashError::internal)?)
        }
        _ => Err(WhiplashError::usage(
            "usage: whiplash index <add|list> [options]",
        )),
    }
}

fn mcp_command(args: &[String]) -> Result<(), WhiplashError> {
    let Some(subcommand) = args.first() else {
        return Err(WhiplashError::usage(
            "usage: whiplash mcp <tools|call> [options]\ntools: --server <cmd> [--args <a,b>] --allow <tools> [--deny <tools>]\ncall: --server <cmd> [--args <a,b>] --allow <tools> [--deny <tools>] --tool <name> [--arguments <json>]",
        ));
    };
    let command = required(args, "--server")?;
    let cmd_args = list_option(args, "--args");
    let allow = list_option(args, "--allow");
    let deny = list_option(args, "--deny");
    let mut client = McpClient::new(
        Box::new(StdioMcpTransport::spawn(&command, &cmd_args).map_err(WhiplashError::internal)?),
        McpGate {
            allowed_tools: allow,
            denied_tools: deny,
        },
    );
    client.initialize().map_err(WhiplashError::internal)?;
    match subcommand.as_str() {
        "tools" => print_json(&client.list_tools().map_err(WhiplashError::internal)?),
        "call" => {
            let tool = required(args, "--tool")?;
            let arguments: Value = optional(args, "--arguments")
                .map(|text| serde_json::from_str(&text))
                .transpose()
                .map_err(|error| {
                    WhiplashError::usage(format!("invalid --arguments JSON: {error}"))
                })?
                .unwrap_or_else(|| Value::Object(Default::default()));
            print_json(
                &client
                    .call_tool(&tool, arguments)
                    .map_err(WhiplashError::internal)?,
            )
        }
        _ => Err(WhiplashError::usage("unknown mcp subcommand")),
    }
}

fn sandbox_command(args: &[String]) -> Result<(), WhiplashError> {
    let Some(subcommand) = args.first() else {
        return Err(WhiplashError::usage(
            "usage: whiplash sandbox run --image <img> --workspace <dir> --command <cmd> [--args <a,b>] [--timeout-ms <ms>]",
        ));
    };
    match subcommand.as_str() {
        "run" => {
            let image = required(args, "--image")?;
            let workspace = PathBuf::from(required(args, "--workspace")?);
            let command = required(args, "--command")?;
            let cmd_args = list_option(args, "--args");
            let timeout_ms = optional(args, "--timeout-ms")
                .map(|value| value.parse::<u64>())
                .transpose()
                .map_err(|_| WhiplashError::usage("--timeout-ms must be a positive integer"))?
                .unwrap_or(30_000);
            let sandbox = crate::sandbox::ContainerSandbox::new(image);
            let output = sandbox
                .run(
                    &workspace,
                    &command,
                    &cmd_args,
                    timeout_ms,
                    &CancellationToken::new(),
                )
                .map_err(WhiplashError::internal)?;
            print_json(&output)
        }
        _ => Err(WhiplashError::usage("unknown sandbox subcommand")),
    }
}

fn provider_command(args: &[String]) -> Result<(), WhiplashError> {
    let Some(subcommand) = args.first() else {
        return Err(WhiplashError::usage(
            "usage: whiplash provider <add|list|remove|connect> [options]\nadd: --file <profile> --name <n> --api-key <k>\nlist: --file <profile>\nremove: --file <profile> --name <n>\nconnect: --file <profile> --name <n>",
        ));
    };
    let path = PathBuf::from(required(args, "--file")?);
    let manager = ProviderManager::open(&path).map_err(WhiplashError::internal)?;
    match subcommand.as_str() {
        "add" => {
            let name = required(args, "--name")?;
            let api_key = required(args, "--api-key")?;
            manager
                .add(&name, &api_key)
                .map_err(WhiplashError::internal)?;
            print_json(&json!({ "added": name }))
        }
        "list" => print_json(&manager.list().map_err(WhiplashError::internal)?),
        "remove" => {
            let name = required(args, "--name")?;
            manager.remove(&name).map_err(WhiplashError::internal)?;
            print_json(&json!({ "removed": name }))
        }
        "connect" => {
            let name = required(args, "--name")?;
            let response = manager.connect(&name).map_err(WhiplashError::internal)?;
            println!("{response}");
            Ok(())
        }
        _ => Err(WhiplashError::usage("unknown provider subcommand")),
    }
}

fn router_command(args: &[String]) -> Result<(), WhiplashError> {
    let Some(subcommand) = args.first() else {
        return Err(WhiplashError::usage(
            "usage: whiplash router <list-models|chat|usage> --server <cmd> [--args <a,b>] --allow <tools> [--model <m> --prompt <p>]",
        ));
    };
    let command = required(args, "--server")?;
    let cmd_args = list_option(args, "--args");
    let allow = list_option(args, "--allow");
    let deny = list_option(args, "--deny");
    let client = McpClient::new(
        Box::new(StdioMcpTransport::spawn(&command, &cmd_args).map_err(WhiplashError::internal)?),
        McpGate {
            allowed_tools: allow,
            denied_tools: deny,
        },
    );
    let mut router = Router::new(client);
    match subcommand.as_str() {
        "list-models" => print_json(&router.list_models().map_err(WhiplashError::internal)?),
        "chat" => {
            let model = required(args, "--model")?;
            let prompt = required(args, "--prompt")?;
            let result = router
                .chat(&model, &prompt)
                .map_err(WhiplashError::internal)?;
            print_json(&result)
        }
        "usage" => print_json(&router.get_usage().map_err(WhiplashError::internal)?),
        _ => Err(WhiplashError::usage("unknown router subcommand")),
    }
}

fn swarm_command(args: &[String]) -> Result<(), WhiplashError> {
    let coordinator = required(args, "--coordinator")?;
    let roles_text = required(args, "--roles")?;
    let mut roles = Vec::new();
    for pair in roles_text.split(',') {
        let (name, scope) = pair.split_once('=').ok_or_else(|| {
            WhiplashError::usage("--roles expects name=scope pairs separated by commas")
        })?;
        roles.push(Role {
            name: name.trim().to_string(),
            scope: scope.trim().to_string(),
            skills: vec![],
        });
    }
    if roles.is_empty() {
        return Err(WhiplashError::usage("--roles must list at least one role"));
    }
    if has_flag(args, "--parallel") {
        let backends: Vec<Box<dyn Backend + Send>> = (0..roles.len())
            .map(|_| Box::new(MockBackend::login_api_fix()) as Box<dyn Backend + Send>)
            .collect();
        let results = run_swarm_parallel(
            backends,
            &coordinator,
            &roles,
            Path::new("."),
            &SubagentLimits::default(),
            &CancellationToken::new(),
        )
        .map_err(WhiplashError::internal)?;
        print_json(&results)
    } else {
        let mut backend = MockBackend::login_api_fix();
        let results = run_swarm(
            &mut backend,
            &coordinator,
            &roles,
            PathBuf::from("."),
            &SubagentLimits::default(),
            &CancellationToken::new(),
        )
        .map_err(WhiplashError::internal)?;
        print_json(&results)
    }
}

fn flow_command(args: &[String]) -> Result<(), WhiplashError> {
    let Some(subcommand) = args.first() else {
        return Err(WhiplashError::usage(
            "usage: whiplash flow <requirements|run> [options]\nrequirements: --out <file>\nrun: --brief <file>",
        ));
    };
    match subcommand.as_str() {
        "requirements" => {
            let out = PathBuf::from(required(args, "--out")?);
            let brief = gather_brief()?;
            let json = serde_json::to_string_pretty(&brief)
                .map_err(|error| WhiplashError::internal(error.to_string()))?;
            fs::write(&out, &json).map_err(|error| WhiplashError::internal(error.to_string()))?;
            print_json(&brief)
        }
        "run" => {
            let brief_path = required(args, "--brief")?;
            let text = fs::read_to_string(&brief_path)
                .map_err(|error| WhiplashError::usage(format!("cannot read brief: {error}")))?;
            let brief: ProjectBrief = serde_json::from_str(&text)
                .map_err(|error| WhiplashError::usage(format!("invalid brief JSON: {error}")))?;
            let mut backend = MockBackend::login_api_fix();
            let results = run_flow(
                &mut backend,
                &brief,
                PathBuf::from("."),
                &SubagentLimits::default(),
                &CancellationToken::new(),
            )
            .map_err(WhiplashError::internal)?;
            print_json(&results)
        }
        _ => Err(WhiplashError::usage("unknown flow subcommand")),
    }
}

fn gather_brief() -> Result<ProjectBrief, WhiplashError> {
    let brief = ProjectBrief {
        overview: ask("Project overview (high-level goal): ")?,
        database: ask("Preferred database (name, or 'skip'): ")?,
        backend: ask("Backend language/framework (or 'skip'): ")?,
        frontend: ask("Frontend stack (or 'skip'): ")?,
        deployment: ask("Deployment target (hyperscaler name / VPC / 'agnostic'): ")?,
        ..Default::default()
    };
    let dep_lower = brief.deployment.to_lowercase();
    if dep_lower != "agnostic" && !brief.deployment.trim().is_empty() && dep_lower != "skip" {
        let services = ask("Hyperscaler/VPC services (comma-separated, or 'skip'): ")?;
        let hyperscaler_services = services
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty() && *s != "skip")
            .map(String::from)
            .collect();
        Ok(ProjectBrief {
            hyperscaler_services,
            ..brief
        })
    } else {
        Ok(brief)
    }
}

fn ask(prompt: &str) -> Result<String, WhiplashError> {
    use std::io::Write;
    // Prompts go to stderr so stdout stays clean for the JSON result.
    eprint!("{prompt}");
    std::io::stderr()
        .flush()
        .map_err(|error| WhiplashError::internal(error.to_string()))?;
    let mut line = String::new();
    std::io::stdin()
        .read_line(&mut line)
        .map_err(|error| WhiplashError::internal(error.to_string()))?;
    Ok(line.trim().to_string())
}

fn progress_init(args: &[String]) -> Result<(), WhiplashError> {
    let project = required(args, "--project")?;
    let output = PathBuf::from(required(args, "--out")?);
    let agent = optional(args, "--agent").unwrap_or_else(|| "unknown".to_string());
    let timestamp = optional(args, "--timestamp").unwrap_or_else(|| "not-recorded".to_string());
    let document = ProgressDocument::new(project, progress::default_phases(), agent, timestamp);
    document.write(&output).map_err(WhiplashError::internal)?;
    print_json(&document.redacted_value().map_err(WhiplashError::internal)?)
}

fn progress_show(args: &[String]) -> Result<(), WhiplashError> {
    let document = read_progress(&required(args, "--file")?)?;
    if optional(args, "--select").is_some() {
        let selectors = list_option(args, "--select");
        print_json(
            &document
                .scoped_value(&selectors)
                .map_err(WhiplashError::usage)?,
        )
    } else {
        print_json(&document.redacted_value().map_err(WhiplashError::internal)?)
    }
}

fn progress_export(args: &[String]) -> Result<(), WhiplashError> {
    let document = read_progress(&required(args, "--file")?)?;
    let output = PathBuf::from(required(args, "--out")?);
    if optional(args, "--sections").is_some() {
        document
            .export_markdown_sections(&output, &list_option(args, "--sections"))
            .map_err(WhiplashError::usage)?;
    } else {
        document
            .export_markdown(&output)
            .map_err(WhiplashError::internal)?;
    }
    println!("{}", output.display());
    Ok(())
}

fn progress_update(args: &[String]) -> Result<(), WhiplashError> {
    let path = required(args, "--file")?;
    let phase = required(args, "--phase")?;
    let status: DevelopmentStatus = required(args, "--status")?
        .parse()
        .map_err(|error| WhiplashError::usage(format!("invalid --status: {error}")))?;
    let action = required(args, "--action")?;
    let timestamp = required(args, "--timestamp")?;
    let verification = optional_parse::<VerificationStatus>(args, "--verification")?;
    let approval = optional_parse::<PhaseApproval>(args, "--approval")?;
    let test_result = optional_parse::<TestResult>(args, "--test-result")?.unwrap_or_default();
    let activity = ActivityInput {
        changes_made: optional(args, "--changes").unwrap_or_else(|| action.clone()),
        action,
        files_modified: list_option(args, "--files"),
        tests_performed: optional(args, "--tests").unwrap_or_default(),
        test_result,
        blockers: list_option(args, "--blockers"),
    };
    let mut document = read_progress(&path)?;
    if let Some(agent) = optional(args, "--agent") {
        document.active_agent = agent;
    }
    if let Some(requirement) = optional(args, "--requirement") {
        document
            .update_requirement(
                &phase,
                &requirement,
                status,
                verification,
                activity,
                &timestamp,
            )
            .map_err(WhiplashError::usage)?;
    } else {
        document
            .update_phase(&phase, status, verification, approval, activity, &timestamp)
            .map_err(WhiplashError::usage)?;
    }
    document
        .write(&PathBuf::from(path))
        .map_err(WhiplashError::internal)?;
    print_json(&document.redacted_value().map_err(WhiplashError::internal)?)
}

fn read_progress(path: &str) -> Result<ProgressDocument, WhiplashError> {
    ProgressDocument::read(&PathBuf::from(path)).map_err(WhiplashError::usage)
}

fn optional_parse<T>(args: &[String], name: &str) -> Result<Option<T>, WhiplashError>
where
    T: std::str::FromStr,
    T::Err: std::fmt::Display,
{
    optional(args, name)
        .map(|value| {
            value
                .parse::<T>()
                .map_err(|error| WhiplashError::usage(format!("invalid {name}: {error}")))
        })
        .transpose()
}

fn list_option(args: &[String], name: &str) -> Vec<String> {
    optional(args, name)
        .map(|value| {
            value
                .split(',')
                .map(str::trim)
                .filter(|item| !item.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

fn read_task(path: &str) -> Result<TaskSpec, WhiplashError> {
    let text = fs::read_to_string(path)
        .map_err(|error| WhiplashError::usage(format!("cannot read task {path}: {error}")))?;
    serde_json::from_str(&text)
        .map_err(|error| WhiplashError::usage(format!("invalid task JSON: {error}")))
}

fn print_json<T: Serialize>(value: &T) -> Result<(), WhiplashError> {
    let json = serde_json::to_string_pretty(value)
        .map_err(|error| WhiplashError::internal(error.to_string()))?;
    println!("{json}");
    Ok(())
}

fn required(args: &[String], name: &str) -> Result<String, WhiplashError> {
    optional(args, name).ok_or_else(|| WhiplashError::usage(format!("missing {name}")))
}

fn optional(args: &[String], name: &str) -> Option<String> {
    args.iter()
        .position(|argument| argument == name)
        .and_then(|index| args.get(index + 1))
        .cloned()
}

fn has_flag(args: &[String], name: &str) -> bool {
    args.iter().any(|argument| argument == name)
}

fn usage() -> String {
    "usage: whiplash <task|plan|run|verify|status|export|progress|profile|ablate|index|mcp|sandbox|provider|router|swarm|flow> [options]\nrun accepts --backend mock|pi|gateway|cassette|router, --approve, --parallel, and Pi options (--pi-binary, --pi-provider, --pi-model, --pi-tools, --pi-allow-inner-tools, --pi-timeout-ms) or gateway options (--gateway-base-url, --gateway-api-key, --gateway-model, --gateway-run-id, --gateway-agent-name, --gateway-timeout-ms, --profile, --record-cassette) or cassette option (--cassette <path>) or router options (--server <cmd> --args <a,b> --model <m> --allow <tools> --deny <tools>)\nprogress accepts init|show|update|export\nprofile accepts init|set|get|show|remove\nablate: --fixture <path> [--out <dir>]\nindex accepts add|list\nmcp accepts tools|call\nsandbox accepts run\nprovider accepts add|list|remove|connect\nrouter accepts list-models|chat|usage\nswarm accepts run (--coordinator <prompt> --roles name=scope,...)\nflow accepts requirements|run".to_string()
}

fn profile_usage() -> String {
    "usage: whiplash profile <init|set|get|show|remove> [options]\ninit: --file <path>\nset: --file <path> --key <k> --value <v>\nget: --file <path> --key <k>\nshow: --file <path>\nremove: --file <path> --key <k>".to_string()
}

fn progress_usage() -> String {
    "usage: whiplash progress <init|show|update|export> [options]\ninit: --project --out [--agent --timestamp]\nshow: --file [--select JSON_POINTER,...]\nexport: --file --out [--sections HEADING,...]\nupdate: --file --phase --status --action --timestamp [--requirement --verification --approval --agent --files --changes --tests --test-result --blockers]".to_string()
}
