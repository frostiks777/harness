/**
 * Host half of the DSH fusion-harness plugin.
 *
 * Registers human slash commands (`/fh`, `/fh-opinion`, `/fh-debate`,
 * `/fh-fusion`, `/fh-collaborate`, `/fh-auto-validate`, `/fh-only`,
 * `/fh-model`, `/fh-system-prompt`, `/fh-reset`) that run the shared `fh` CLI
 * in the session workspace and return its output directly to the UI.
 */
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export const name = 'fusion-harness';
export const inject = ['commands'];

function fhBin() {
  const override = process.env.FH_BIN?.trim();
  if (override) return override;
  const local = path.join(os.homedir(), '.local', 'bin', 'fh');
  return fs.existsSync(local) ? local : 'fh';
}

function runFh(args, cwd, signal) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(fhBin(), args, {
        cwd,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env },
      });
    } catch (error) {
      resolve({ code: 127, stdout: '', stderr: String(error) });
      return;
    }
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    const onAbort = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        /* already gone */
      }
    };
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    const cleanup = () => signal?.removeEventListener('abort', onAbort);
    child.on('error', (error) => {
      cleanup();
      resolve({ code: 127, stdout, stderr: `${stderr}${String(error)}` });
    });
    child.on('close', (code) => {
      cleanup();
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

async function resolveCwd(ctx, invocation) {
  try {
    const wd = typeof ctx.get === 'function' ? ctx.get('workingDirectory') : undefined;
    if (wd && typeof wd.ensure === 'function') {
      const value = await wd.ensure(invocation.agent, invocation.signal);
      if (typeof value === 'string' && value) return value;
    }
    if (wd && typeof wd.get === 'function') {
      const value = wd.get(invocation.agent?.session);
      if (typeof value === 'string' && value) return value;
    }
  } catch {
    /* fall through */
  }
  const fromHeader = invocation?.agent?.session?.header?.cwd;
  if (typeof fromHeader === 'string' && fromHeader) return fromHeader;
  return process.cwd();
}

function makeHandler(ctx, buildArgs) {
  return async (invocation) => {
    const cwd = await resolveCwd(ctx, invocation);
    const args = buildArgs(invocation.rawInput ?? '');
    const result = await runFh(args, cwd, invocation.signal);
    const output = result.stdout.trim();
    if (result.code === 0) {
      return { kind: 'success', text: output || 'fusion-harness: готово' };
    }
    const detail = [output, result.stderr.trim(), `fh exited with code ${result.code}`].filter(Boolean).join('\n\n');
    return { kind: 'error', text: detail };
  };
}

const COMMANDS = [
  ['fh', 'Fusion Harness — стек, провайдеры и список команд', (raw) => ['status']],
  ['fh-opinion', 'Fusion Harness — мнение каждой модели (read-only)', (raw) => ['opinion', raw]],
  ['fh-debate', 'Fusion Harness — N-way дебаты моделей (read-only)', (raw) => ['debate', raw]],
  ['fh-fusion', 'Fusion Harness — research → один writer → ACK', (raw) => ['fusion', raw]],
  ['fh-collaborate', 'Fusion Harness — планы → DAG → параллельное исполнение', (raw) => ['collaborate', raw]],
  ['fh-auto-validate', 'Fusion Harness — gate-first цикл сборки', (raw) => ['auto-validate', raw]],
  ['fh-only', 'Fusion Harness — один слот напрямую', (raw) => ['only', raw]],
  ['fh-model', 'Fusion Harness — session-only выбор модели', (raw) => ['model', ...raw.trim().split(/\s+/).filter(Boolean)]],
  ['fh-system-prompt', 'Fusion Harness — эффективные системные промпты слотов', () => ['system-prompt']],
  ['fh-reset', 'Fusion Harness — сброс сессий и overrides', () => ['reset']],
];

export function apply(ctx) {
  for (const [commandName, description, buildArgs] of COMMANDS) {
    ctx.commands.register({
      name: commandName,
      description,
      input: commandName === 'fh-system-prompt' || commandName === 'fh-reset' || commandName === 'fh' ? undefined : { hint: '<args>' },
      handler: makeHandler(ctx, buildArgs),
    });
  }
}
