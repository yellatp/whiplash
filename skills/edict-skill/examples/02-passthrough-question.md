# 02 — Pure question (passes through)

## Raw input

```text
How does the checkout apply coupons?
```

## Context JSON (from gather-context.cjs)

```json
{
  "project_id": "3f9c2a1b7d4e5f60718293a4b5c6d7e8f9012345",
  "root": "/home/dev/shop",
  "branch": "main",
  "dirty": false,
  "stack": ["node"],
  "commands": {"test": "npm run test", "build": "npm run build", "lint": "npm run lint"},
  "has_ci": true,
  "top_level": ["package.json", "src", "tests"],
  "candidate_paths": ["src/checkout/coupon.ts"]
}
```

## Compiled output

```text
No directive. Triage: question. Answer from the code and stop.
```

## Why

Questions pass through compilation: answering directly is faster and the user asked for information, not a change.
