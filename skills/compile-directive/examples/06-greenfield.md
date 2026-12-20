# 06 — Greenfield (clean-slate)

## Raw input

```text
build a small Python CLI called csv2json: csv2json/cli.py converts CSV from stdin to JSON on stdout, csv2json/__init__.py exports the entry point, and tests/test_csv2json.py tests it with python -m unittest tests/test_csv2json.py. No dependencies.
```

## Context JSON (from gather-context.cjs)

```json
{
  "project_id": "/home/dev/csv2json",
  "root": "/home/dev/csv2json",
  "branch": null,
  "dirty": false,
  "stack": [],
  "commands": {"test": null, "build": null, "lint": null},
  "has_ci": false,
  "top_level": [],
  "candidate_paths": []
}
```

## Compiled output

```json
{
  "schema_version": 1,
  "directive_id": "20261220-csv2json-cli",
  "title": "Build csv2json CLI",
  "project_id": "/home/dev/csv2json",
  "role": "builder",
  "mode": "clean-slate",
  "complexity": "standard",
  "authority": "scoped_write",
  "raw_intent": "build a small Python CLI called csv2json: csv2json/cli.py converts CSV from stdin to JSON on stdout, csv2json/__init__.py exports the entry point, and tests/test_csv2json.py tests it with python -m unittest tests/test_csv2json.py. No dependencies.",
  "objective": "A Python 3 standard-library CLI reads CSV from stdin and prints JSON to stdout, with tests.",
  "scope_in": ["csv2json/cli.py", "csv2json/__init__.py", "tests/test_csv2json.py"],
  "scope_out": [],
  "actions": [
    "IMPLEMENT csv2json/cli.py -> read CSV from stdin and write a JSON array to stdout",
    "IMPLEMENT csv2json/__init__.py -> export the entry point",
    "ADD tests/test_csv2json.py -> stdin to stdout cases",
    "RUN python -m unittest tests/test_csv2json.py"
  ],
  "constraints": [
    "PRESERVE Python 3.9 or newer compatibility",
    "REJECT third-party dependencies (the user asked for no dependencies)"
  ],
  "budget": {"max_files_changed": 3, "max_retries": 1},
  "acceptance": [
    "Feeding a header row and one data row on stdin prints a JSON array with one object",
    "RUN: python -m unittest tests/test_csv2json.py -> exit 0"
  ],
  "acceptance_commands": ["python -m unittest tests/test_csv2json.py"],
  "assumptions": [
    "First CSV row is the header; values are emitted as strings",
    "Empty input prints an empty JSON array"
  ]
}
```

## Why

No files or test command exist yet, so the clean-slate directive uses only paths and the test command stated in the user's message, and flags CSV header and default behavior as assumptions.
