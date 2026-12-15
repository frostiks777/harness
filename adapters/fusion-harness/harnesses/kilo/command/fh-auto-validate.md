---
description: Fusion Harness — gate-first red-to-green build loop
---
Run the portable fusion-harness CLI via bash and show its complete output:

```bash
fh auto-validate $ARGUMENTS
```

Supports `--max-validations N` (default 5) and `--escalate-to-validator-count N` (default 3). Do not answer from your own knowledge instead of running it. If it exits nonzero, show the error and artifacts path.
