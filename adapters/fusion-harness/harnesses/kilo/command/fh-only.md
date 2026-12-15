---
description: Fusion Harness — route one prompt to one slot directly
---
Run the portable fusion-harness CLI via bash and show its complete output:

```bash
fh only $ARGUMENTS
```

First argument is a slot id/name (`rune`, `flux`, `drift`, …), followed by the prompt. Do not answer from your own knowledge instead of running it. If it exits nonzero, show the error and artifacts path.
