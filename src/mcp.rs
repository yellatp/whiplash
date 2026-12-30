//! Phase 5 — approval-gated MCP (Model Context Protocol) client.
//!
//! Implements the JSON-RPC 2.0 framing used by MCP over stdio, with tool
//! discovery and invocation behind a `policy.rs`-style allow/deny gate. No
//! bespoke per-server protocol: this is the standard MCP client flow.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct McpTool {
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub input_schema: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct McpToolContent {
    #[serde(rename = "type", default)]
    pub kind: String,
    #[serde(default)]
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct McpCallResult {
    #[serde(default)]
    pub content: Vec<McpToolContent>,
    #[serde(default)]
    pub is_error: bool,
}

/// Approval gate for tool invocation. An empty allowlist denies everything
/// except an explicit `"*"`; the denylist always wins.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct McpGate {
    pub allowed_tools: Vec<String>,
    pub denied_tools: Vec<String>,
}

impl McpGate {
    pub fn allows(&self, tool: &str) -> bool {
        if self
            .denied_tools
            .iter()
            .any(|deny| deny == tool || deny == "*")
        {
            return false;
        }
        self.allowed_tools
            .iter()
            .any(|allow| allow == tool || allow == "*")
    }
}

pub trait McpTransport {
    fn request(&mut self, method: &str, params: Value) -> Result<Value, String>;
}

/// Newline-delimited JSON-RPC over a child process's stdio.
pub struct StdioMcpTransport {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    next_id: u64,
}

impl StdioMcpTransport {
    pub fn spawn(command: &str, args: &[String]) -> Result<Self, String> {
        let mut child = Command::new(command)
            .args(args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|error| format!("cannot start MCP server {command}: {error}"))?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "no MCP stdin".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "no MCP stdout".to_string())?;
        Ok(Self {
            child,
            stdin,
            stdout: BufReader::new(stdout),
            next_id: 1,
        })
    }
}

impl McpTransport for StdioMcpTransport {
    fn request(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next_id;
        self.next_id += 1;
        let request = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        let line = serde_json::to_string(&request)
            .map_err(|error| format!("cannot serialize MCP request: {error}"))?;
        writeln!(self.stdin, "{line}")
            .map_err(|error| format!("cannot write MCP request: {error}"))?;
        self.stdin
            .flush()
            .map_err(|error| format!("cannot flush MCP request: {error}"))?;

        let mut response_line = String::new();
        loop {
            response_line.clear();
            let read = self
                .stdout
                .read_line(&mut response_line)
                .map_err(|error| format!("cannot read MCP response: {error}"))?;
            if read == 0 {
                return Err("MCP server closed stdout".to_string());
            }
            if response_line.trim().is_empty() {
                continue;
            }
            let value: Value = serde_json::from_str(&response_line)
                .map_err(|error| format!("invalid MCP response JSON: {error}"))?;
            // Skip notifications (no id).
            if value.get("id").and_then(Value::as_u64) != Some(id) {
                continue;
            }
            if let Some(error) = value.get("error") {
                return Err(format!("MCP error: {error}"));
            }
            return Ok(value.get("result").cloned().unwrap_or(Value::Null));
        }
    }
}

impl Drop for StdioMcpTransport {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

pub struct McpClient {
    transport: Box<dyn McpTransport>,
    gate: McpGate,
}

impl McpClient {
    pub fn new(transport: Box<dyn McpTransport>, gate: McpGate) -> Self {
        Self { transport, gate }
    }

    pub fn initialize(&mut self) -> Result<Value, String> {
        self.transport.request(
            "initialize",
            json!({
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": { "name": "whiplash", "version": env!("CARGO_PKG_VERSION") }
            }),
        )
    }

    pub fn list_tools(&mut self) -> Result<Vec<McpTool>, String> {
        let result = self.transport.request("tools/list", json!({}))?;
        let tools_value = result
            .get("tools")
            .cloned()
            .ok_or_else(|| "MCP tools/list has no tools array".to_string())?;
        let array = tools_value
            .as_array()
            .ok_or_else(|| "MCP tools/list tools is not an array".to_string())?;
        let tools = array
            .iter()
            .filter_map(|value| serde_json::from_value(value.clone()).ok())
            .collect();
        Ok(tools)
    }

    pub fn call_tool(&mut self, name: &str, arguments: Value) -> Result<McpCallResult, String> {
        if !self.gate.allows(name) {
            return Err(format!("MCP tool {name} is not allowed by policy"));
        }
        let result = self.transport.request(
            "tools/call",
            json!({ "name": name, "arguments": arguments }),
        )?;
        serde_json::from_value(result).map_err(|error| format!("invalid MCP call result: {error}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::VecDeque;

    struct MockTransport {
        responses: VecDeque<Value>,
    }

    impl McpTransport for MockTransport {
        fn request(&mut self, _method: &str, _params: Value) -> Result<Value, String> {
            self.responses
                .pop_front()
                .ok_or_else(|| "no mock MCP response".to_string())
        }
    }

    fn tool(_name: &str) -> McpTool {
        McpTool {
            name: _name.to_string(),
            description: "d".to_string(),
            input_schema: json!({"type": "object"}),
        }
    }

    #[test]
    fn tool_struct_round_trips() {
        let t = tool("read");
        let value = serde_json::to_value(&t).unwrap();
        assert_eq!(value["name"], "read");
    }

    #[test]
    fn lists_tools() {
        let transport = MockTransport {
            responses: VecDeque::from([json!({
                "tools": [
                    {"name": "read", "description": "read a file", "input_schema": {}},
                    {"name": "write", "description": "write a file", "input_schema": {}}
                ]
            })]),
        };
        let mut client = McpClient::new(
            Box::new(transport),
            McpGate {
                allowed_tools: vec!["*".to_string()],
                denied_tools: vec![],
            },
        );
        let tools = client.list_tools().unwrap();
        assert_eq!(tools.len(), 2);
        assert_eq!(tools[0].name, "read");
    }

    #[test]
    fn calls_allowed_tool() {
        let transport = MockTransport {
            responses: VecDeque::from([json!({
                "content": [{"type": "text", "text": "file contents"}],
                "is_error": false
            })]),
        };
        let mut client = McpClient::new(
            Box::new(transport),
            McpGate {
                allowed_tools: vec!["read".to_string()],
                denied_tools: vec![],
            },
        );
        let result = client.call_tool("read", json!({"path": "x"})).unwrap();
        assert_eq!(result.content[0].text, "file contents");
        assert!(!result.is_error);
    }

    #[test]
    fn denies_disallowed_tool() {
        let transport = MockTransport {
            responses: VecDeque::new(),
        };
        let mut client = McpClient::new(
            Box::new(transport),
            McpGate {
                allowed_tools: vec!["read".to_string()],
                denied_tools: vec!["exec".to_string()],
            },
        );
        let error = client.call_tool("exec", json!({})).unwrap_err();
        assert!(error.contains("not allowed"));
        // The transport was never consulted.
    }

    #[test]
    fn gate_deny_wins_over_allow_star() {
        let gate = McpGate {
            allowed_tools: vec!["*".to_string()],
            denied_tools: vec!["exec".to_string()],
        };
        assert!(gate.allows("read"));
        assert!(!gate.allows("exec"));
    }

    #[test]
    fn empty_allowlist_denies_all() {
        let gate = McpGate::default();
        assert!(!gate.allows("anything"));
    }
}
