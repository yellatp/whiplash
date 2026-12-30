#!/usr/bin/env python3
"""Reference MCP router server (ADR-002).

A minimal, deterministic MCP server exposing the standard router tool surface:
list_models, chat, get_usage. It speaks JSON-RPC 2.0 over stdio, one message per
line. This is a reference implementation for tests and smoke runs; a production
router would be Manifest (MCP_ENABLED) or a dedicated sidecar.

Usage:
    whiplash router list-models --server python --args examples/mcp-router-server.py --allow "*"
    whiplash router chat --server python --args examples/mcp-router-server.py --allow "*" --model openrouter/auto --prompt "hi"
"""

import json
import sys

MODELS = [
    "deepseek/deepseek-v4-pro",
    "openrouter/auto",
    "ollama/llama3.1",
]

USAGE = {"total_cost_usd": 0.01, "total_tokens": 100, "measured": True}


def tools_list():
    return {
        "tools": [
            {
                "name": "list_models",
                "description": "List routable model ids",
                "input_schema": {"type": "object", "properties": {}},
            },
            {
                "name": "chat",
                "description": "Route a prompt to a model",
                "input_schema": {
                    "type": "object",
                    "properties": {
                        "model": {"type": "string"},
                        "prompt": {"type": "string"},
                    },
                    "required": ["model", "prompt"],
                },
            },
            {
                "name": "get_usage",
                "description": "Return recorded usage/cost",
                "input_schema": {"type": "object", "properties": {}},
            },
        ]
    }


def call_tool(name, arguments):
    if name == "list_models":
        text = "\n".join(MODELS) + "\n"
    elif name == "chat":
        model = arguments.get("model", "auto")
        prompt = arguments.get("prompt", "")
        result = {
            "content": "Fixed the login API.",
            "patches": [
                {
                    "path": "app.py",
                    "content": "def authenticate(username: str, password: str) -> bool:\n    if username == \"admin\" and password == \"secret\":\n        return True\n    return False\n",
                }
            ],
            "usage": {
                "input_tokens": 10,
                "output_tokens": 5,
                "cached_read_tokens": 0,
                "reasoning_tokens": 0,
            },
        }
        text = json.dumps(result)
    elif name == "get_usage":
        text = json.dumps(USAGE)
    else:
        return {"content": [], "is_error": True}
    return {"content": [{"type": "text", "text": text}], "is_error": False}


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except json.JSONDecodeError:
            continue
        method = req.get("method")
        rid = req.get("id")
        if method == "initialize":
            result = {
                "protocolVersion": "2024-11-05",
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "whiplash-router", "version": "1"},
            }
            print(json.dumps({"jsonrpc": "2.0", "id": rid, "result": result}), flush=True)
        elif method == "tools/list":
            print(json.dumps({"jsonrpc": "2.0", "id": rid, "result": tools_list()}), flush=True)
        elif method == "tools/call":
            result = call_tool(req["params"].get("name"), req["params"].get("arguments", {}))
            print(json.dumps({"jsonrpc": "2.0", "id": rid, "result": result}), flush=True)
        elif method == "notifications/initialized":
            pass  # notification; no response
        else:
            print(json.dumps({"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": "method not found"}}), flush=True)


if __name__ == "__main__":
    main()
