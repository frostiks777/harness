/**
 * `fh` command line entry point for the multi-harness fusion-harness port.
 */
import * as path from "node:path";
import { cmdAutoValidate, cmdCollaborate, cmdDebate, cmdFusion, cmdModel, cmdOnly, cmdOpinion, cmdReset, cmdStatus, cmdSystemPrompt, type EngineOptions, type EngineResult } from "./engine.ts";
import { loadDotenvFiles } from "./env.ts";
import { runMcpServer } from "./mcp.ts";

const VERSION = "0.1.0";

function usage(): string {
	return [
		`fh ${VERSION} — fusion-harness portable CLI (Combine Your Compute)`,
		"",
		"Usage: fh [global options] <command> [args...]",
		"",
		"Commands:",
		"  status | index                  overview: stack, providers, toolchain, commands",
		"  opinion <prompt>                all slots answer independently (read-only)",
		'  debate [--rounds N] <prompt>    N-way read-only debate, no judge (default 3)',
		'  fusion "<prompt>" ["<instruction>"]   read-only sources -> sole writer -> ACKs',
		"                                  (or: fh fusion <prompt> :: <instruction>)",
		"  collaborate <prompt>            proposals -> architect DAG -> parallel/read, one writer -> integration",
		"  auto-validate [--max-validations N] <prompt>   gate-first red->green loop",
		"  only <slot> <prompt>            route one prompt to one configured slot",
		"  model [slot] [provider/model] [thinking]   show/set/clear session-only overrides",
		"  system-prompt                   effective system prompt for every slot",
		"  reset                           drop slot sessions + overrides for this project",
		"  mcp                             run the stdio MCP server",
		"",
		"Global options:",
		"  --config, --fh-config <path>    explicit model-stack YAML",
		"  --cwd <path>                    working directory (default: current dir)",
		"  --child-timeout <seconds>       timeout for each pi child (default 28800)",
		"  --rounds <n>                    default debate rounds",
		"  --max-validations <n>           default auto-validate cap",
		"  --escalate-to-validator-count <n>  default triage threshold",
		"  --json                          print the final result as JSON",
		"  --version, -v                   print version",
		"  --help, -h                      this help",
		"",
		"Environment: FH_CONFIG, FH_CHILD_TIMEOUT, FH_PI_BIN, FH_WORKDIR.",
		"Keys are read from the shell, ~/.pi/fusion-harness/.env, ~/github/fusion-harness/.env, and adapter .env.",
	].join("\n");
}

interface ParsedArgs {
	command: string;
	positionals: string[];
	config?: string;
	cwd?: string;
	json: boolean;
	childTimeoutSec?: number;
	rounds?: number;
	maxValidations?: number;
	escalateAt?: number;
	help: boolean;
	version: boolean;
}

function parseArgs(argv: string[]): ParsedArgs {
	const parsed: ParsedArgs = { command: "", positionals: [], json: false, help: false, version: false };
	const tokens = [...argv];
	while (tokens.length) {
		const token = tokens.shift()!;
		const nextValue = (flag: string): string | undefined => {
			if (token === flag) return tokens.shift();
			if (token.startsWith(`${flag}=`)) return token.slice(flag.length + 1);
			return undefined;
		};
		if (token === "--help" || token === "-h") {
			parsed.help = true;
			continue;
		}
		if (token === "--version" || token === "-v") {
			parsed.version = true;
			continue;
		}
		if (token === "--json") {
			parsed.json = true;
			continue;
		}
		const config = nextValue("--config") ?? nextValue("--fh-config");
		if (config !== undefined) {
			parsed.config = config;
			continue;
		}
		const cwd = nextValue("--cwd");
		if (cwd !== undefined) {
			parsed.cwd = cwd;
			continue;
		}
		const timeout = nextValue("--child-timeout");
		if (timeout !== undefined) {
			const value = Number.parseInt(timeout, 10);
			if (Number.isFinite(value)) parsed.childTimeoutSec = value;
			continue;
		}
		const rounds = nextValue("--rounds");
		if (rounds !== undefined) {
			const value = Number.parseInt(rounds, 10);
			if (Number.isFinite(value)) parsed.rounds = value;
			continue;
		}
		const maxV = nextValue("--max-validations");
		if (maxV !== undefined) {
			const value = Number.parseInt(maxV, 10);
			if (Number.isFinite(value)) parsed.maxValidations = value;
			continue;
		}
		const escalate = nextValue("--escalate-to-validator-count");
		if (escalate !== undefined) {
			const value = Number.parseInt(escalate, 10);
			if (Number.isFinite(value)) parsed.escalateAt = value;
			continue;
		}
		if (token === "--") {
			parsed.positionals.push(...tokens);
			break;
		}
		if (!parsed.command && !token.startsWith("-")) {
			parsed.command = token;
			continue;
		}
		parsed.positionals.push(token);
	}
	return parsed;
}

function makeOptions(parsed: ParsedArgs, cwd: string, signal: AbortSignal): EngineOptions {
	return {
		cwd,
		config: parsed.config,
		childTimeoutSec: parsed.childTimeoutSec,
		rounds: parsed.rounds,
		maxValidations: parsed.maxValidations,
		escalateAt: parsed.escalateAt,
		json: parsed.json,
		signal,
		onProgress: (line) => process.stderr.write(`[fh] ${line}\n`),
	};
}

export async function runCli(argv: string[]): Promise<number> {
	loadDotenvFiles();
	const parsed = parseArgs(argv);
	const command = (parsed.command || "status").toLowerCase();
	if (parsed.help || command === "help") {
		process.stdout.write(`${usage()}\n`);
		return 0;
	}
	if (parsed.version) {
		process.stdout.write(`fh ${VERSION}\n`);
		return 0;
	}
	if (command === "mcp") {
		await runMcpServer();
		return 0;
	}
	const cwd = path.resolve(parsed.cwd || process.cwd());
	const controller = new AbortController();
	const onSignal = () => {
		if (!controller.signal.aborted) controller.abort();
	};
	process.once("SIGINT", onSignal);
	process.once("SIGTERM", onSignal);
	const opts = makeOptions(parsed, cwd, controller.signal);
	const raw = parsed.positionals.join(" ").trim();
	let result: EngineResult;
	try {
		switch (command) {
			case "status":
			case "index":
				result = await cmdStatus(opts);
				break;
			case "system-prompt":
			case "system_prompt":
				result = await cmdSystemPrompt(opts);
				break;
			case "opinion":
				result = await cmdOpinion(opts, raw);
				break;
			case "debate":
				result = await cmdDebate(opts, raw);
				break;
			case "fusion":
				result = await cmdFusion(opts, raw);
				break;
			case "collaborate":
				result = await cmdCollaborate(opts, raw);
				break;
			case "auto-validate":
			case "auto_validate":
				result = await cmdAutoValidate(opts, raw);
				break;
			case "only":
				result = await cmdOnly(opts, raw);
				break;
			case "model":
				result = await cmdModel(opts, parsed.positionals);
				break;
			case "reset":
				result = await cmdReset(opts);
				break;
			default:
				result = { ok: false, output: `fh: unknown command "${command}"\n\n${usage()}` };
				break;
		}
	} catch (error) {
		result = { ok: false, output: `fh: ${error instanceof Error ? error.message : String(error)}` };
	} finally {
		process.removeListener("SIGINT", onSignal);
		process.removeListener("SIGTERM", onSignal);
	}
	if (opts.json) {
		process.stdout.write(`${JSON.stringify({ ok: result.ok, output: result.output, artifactsDir: result.artifactsDir, summary: result.summary }, null, 2)}\n`);
	} else {
		process.stdout.write(`${result.output}\n`);
	}
	if (controller.signal.aborted) return 130;
	return result.ok ? 0 : 1;
}

if (import.meta.main) {
	const code = await runCli(process.argv.slice(2));
	process.exitCode = code;
}
