/**
 * Headless fusion-harness engine.
 *
 * This is the harness-agnostic port of the upstream Pi extension commands
 * (`/fh-opinion`, `/fh-debate`, `/fh-fusion`, `/fh-collaborate`,
 * `/fh-auto-validate`, `/fh-only`, `/fh-model`, `/fh-system-prompt`,
 * `/fh-reset`). It preserves the upstream safety invariants:
 *   - sources/planning/debate run with read-only tools;
 *   - every mutating command holds an atomic CWD writer lease;
 *   - /fh-collaborate serializes write-enabled tasks through one global
 *     writer token and never uses worktrees;
 *   - /fh-auto-validate writes an immutable uv gate before building.
 *
 * Children still run through clean-room `pi --mode json -p` subprocesses, so
 * the same prompt contracts, model stacks, and JSON event stream are reused.
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { runChild, runProc } from "./child-runner.ts";
import { validateCollaborationPlan, type CollaborationTask, type ValidatedCollaborationPlan } from "./collaboration-graph.ts";
import { loadDotenvFiles, providerAuthSummary } from "./env.ts";
import { loadModelStack, orderedSlots, cloneStack, resolveThinking, slotId, type ModelSlot, type ModelStack, type Thinking } from "./model-stack.ts";
import {
	builderPrompt,
	collabCoordinatePrompt,
	collabDelegatePrompt,
	collabExecutePrompt,
	collabProposePrompt,
	contractSystemPrompt,
	correctionPrompt,
	debateClosingPrompt,
	debateOpeningPrompt,
	debateRebuttalPrompt,
	defaultFusionPrompt,
	ensureGateMetadata,
	extractGateScript,
	fuserPrompt,
	fusionContextAckPrompt,
	opinionPrompt,
	parseFusionArgs,
	parseStrictJsonObject,
	triagePrompt,
	triageSystem,
	validatorPrompt,
	validatorSystem,
	workerPrompt,
} from "./prompt-library.ts";
import {
	clampCount,
	DETAIL_SNIPPET_MAX,
	FULL_TOOLS,
	GATE_TIMEOUT_MS,
	newRun,
	READONLY_TOOLS,
	runError,
	runOk,
	splitUtf8,
	statLine,
	toStat,
	truncateChars,
	VALIDATOR_TOOLS,
	type AgentRun,
	type AgentStat,
} from "./runtime.ts";
import { SessionStore, applyModelOverrides, resetModelOverrides, resetSessions, setModelOverride, sessionsRootFor, type SpawnIdentity } from "./session.ts";
import { acquireWriterLease, type WriterLease } from "./writer-lease.ts";

// ═══ Shared command options / result ════════════════════════════════════════

export interface EngineOptions {
	cwd: string;
	config?: string;
	childTimeoutSec?: number;
	rounds?: number;
	maxValidations?: number;
	escalateAt?: number;
	json?: boolean;
	signal?: AbortSignal;
	onProgress?: (line: string) => void;
	sessionStore?: SessionStore;
}

export interface EngineResult {
	ok: boolean;
	output: string;
	artifactsDir?: string;
	summary?: Record<string, unknown>;
}

const ARTIFACT_ROOT = fs.existsSync("/tmp") ? "/tmp" : "/tmp";
const CHILD_TIMEOUT_S_DEFAULT = 28_800;
const BUILD_TIMEOUT_MS_FLOOR = 28_800_000;
const MAX_VALIDATIONS_DEFAULT = 5;
const ESCALATE_DEFAULT = 3;

function progress(opts: EngineOptions, line: string): void {
	opts.onProgress?.(line);
}

function roleOf(slot: ModelSlot): "ARCHITECT" | "BUILDER" {
	return slot.architect ? "ARCHITECT" : "BUILDER";
}

function newSlotRun(slot: ModelSlot): AgentRun {
	return newRun(roleOf(slot), slot.model, slot);
}

function childTimeoutMs(opts: EngineOptions): number {
	const raw = opts.childTimeoutSec ?? Number.parseInt(process.env.FH_CHILD_TIMEOUT ?? "", 10);
	const seconds = Number.isFinite(raw) && raw > 0 ? Math.max(10, Math.min(raw, 86_400)) : CHILD_TIMEOUT_S_DEFAULT;
	return seconds * 1000;
}

function buildTimeoutMs(opts: EngineOptions): number {
	return Math.max(childTimeoutMs(opts), BUILD_TIMEOUT_MS_FLOOR);
}

function makeStopper(opts: EngineOptions): { signal: AbortSignal; stopped: () => boolean; release: () => void } {
	const controller = new AbortController();
	const onAbort = () => {
		if (!controller.signal.aborted) controller.abort();
	};
	if (opts.signal) {
		if (opts.signal.aborted) onAbort();
		else opts.signal.addEventListener("abort", onAbort, { once: true });
	}
	return {
		signal: controller.signal,
		stopped: () => controller.signal.aborted,
		release: () => opts.signal?.removeEventListener("abort", onAbort),
	};
}

function totals(runs: AgentRun[], startedAt: number): { totalMs: number; totalCostUsd: number } {
	return { totalMs: Date.now() - startedAt, totalCostUsd: runs.reduce((sum, run) => sum + run.costUsd, 0) };
}

async function mkArtifacts(): Promise<string> {
	return fs.promises.mkdtemp(path.join(ARTIFACT_ROOT, "fusion-harness-"));
}

function save(dir: string, name: string, body: string): Promise<void> {
	return fs.promises.writeFile(path.join(dir, name), body, "utf-8");
}

async function ensureSummary(dir: string, payload: Record<string, unknown>): Promise<void> {
	const summaryPath = path.join(dir, "summary.json");
	try {
		await fs.promises.access(summaryPath);
		return;
	} catch {
		/* write fallback */
	}
	try {
		await fs.promises.writeFile(summaryPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
	} catch (error) {
		process.stderr.write(`fusion-harness: failed to write summary ${summaryPath}: ${String(error)}\n`);
	}
}

function formatAnswer(name: string, model: string, text: string, failedText: string): string {
	return `## ${name} · ${model}\n${text || failedText}`;
}

function formatStats(runs: AgentRun[]): string {
	return runs.map((run) => `- **${run.slot?.name ?? run.role}** · ${statLine(toStat(run))}`).join("\n");
}

function answerBlock(runs: AgentRun[], heading?: string): string {
	return runs
		.map((run) => {
			const slot = run.slot!;
			const body = runOk(run) ? run.text : `FAILED: ${runError(run)}`;
			return [heading ? `${heading} ${slot.name.toUpperCase()}` : `## ${slot.name} · ${run.model}`, body].join("\n");
		})
		.join("\n\n");
}

function outputFooter(artifactsDir: string, runs: AgentRun[], startedAt: number): string {
	const t = totals(runs, startedAt);
	const cost = t.totalCostUsd ? ` · $${t.totalCostUsd.toFixed(4)}` : "";
	return `\n\n_${(t.totalMs / 1000).toFixed(1)}s${cost} · artifacts: ${artifactsDir}_\n\n${formatStats(runs)}`;
}

// ═══ Stack discovery ════════════════════════════════════════════════════════

export function defaultStackCandidates(cwd: string): string[] {
	const home = process.env.HOME ?? "";
	const preferred = [
		path.join(home, ".pi", "fusion-harness", "model-stack-local.yaml"),
		path.join(home, ".pi", "fusion-harness", "model-stack-smoke.yaml"),
		path.join(home, ".pi", "fusion-harness", "model-stack-fusion.yaml"),
		path.join(home, ".pi", "fusion-harness", "model-stack-trio.yaml"),
		path.join(cwd, ".pi", "fusion-harness", "model-stack-local.yaml"),
		path.join(cwd, ".pi", "fusion-harness", "model-stack-fusion.yaml"),
	];
	for (const dir of [path.join(home, ".pi", "fusion-harness"), path.join(cwd, ".pi", "fusion-harness")]) {
		try {
			for (const name of fs.readdirSync(dir).sort()) {
				if (/^model-stack.*\.ya?ml$/i.test(name)) preferred.push(path.join(dir, name));
			}
		} catch {
			/* missing dir */
		}
	}
	return [...new Set(preferred)];
}

export function resolveStack(cwd: string, explicit?: string): { stack: ModelStack; configPath: string } {
	const configured = explicit || process.env.FH_CONFIG || process.env.FH_FH_CONFIG || "";
	let configPath = configured.trim();
	if (!configPath) {
		configPath = defaultStackCandidates(cwd).find((candidate) => fs.existsSync(candidate)) ?? "";
	}
	if (!configPath) {
		throw new Error(
			"fusion-harness: no model-stack YAML found. Pass --config <path>, set FH_CONFIG, or place one at ~/.pi/fusion-harness/model-stack-local.yaml.",
		);
	}
	const stack = applyModelOverrides(cloneStack(loadModelStack(configPath)), cwd);
	return { stack, configPath };
}

function withStore<T>(opts: EngineOptions, fn: (store: SessionStore) => Promise<T>): Promise<T> {
	const own = !opts.sessionStore;
	const store = opts.sessionStore ?? new SessionStore(opts.cwd);
	return (async () => {
		try {
			return await fn(store);
		} finally {
			if (own) store.cleanup();
		}
	})();
}

function stoppedResult(command: string, runs: AgentRun[], artifactsDir: string, startedAt: number, what: string): EngineResult {
	const summary = {
		command,
		ok: false,
		stopped: true,
		agents: runs.map(toStat),
		...totals(runs, startedAt),
	};
	return {
		ok: false,
		output: `⊘ STOPPED — ${what}\nEverything produced so far is in ${artifactsDir}.`,
		artifactsDir,
		summary,
	};
}

// ═══ status / system-prompt / model / reset ═════════════════════════════════

function binaryVersion(command: string): string {
	const result = spawnSync(command, ["--version"], { encoding: "utf8", timeout: 5000 });
	if (result.error) return "missing";
	const out = `${result.stdout ?? ""} ${result.stderr ?? ""}`.trim().split(/\r?\n/)[0] ?? "";
	return out || (result.status === 0 ? "ok" : "missing");
}

export async function cmdStatus(opts: EngineOptions): Promise<EngineResult> {
	loadDotenvFiles();
	const { stack, configPath } = resolveStack(opts.cwd, opts.config);
	const slots = orderedSlots(stack);
	const lines = [
		`# FUSION HARNESS — ${stack.codename}`,
		`config: ${configPath}`,
		`cwd: ${opts.cwd}`,
		"",
		"## Slots",
		...slots.map(
			(slot) =>
				`- ${slot.architect ? "◆ ARCHITECT" : slot.primary ? "▲ BUILDER (Main)" : "▲ BUILDER"} · **${slot.name}** · ${slot.model} · thinking=${slot.thinking} · ${slot.color}`,
		),
		"",
		"## Providers (env keys)",
		...providerAuthSummary().map((row) => `- ${row.configured ? "✓" : "✗"} ${row.provider} — \`${row.env}\``),
		"",
		"## Toolchain",
		`- pi: ${binaryVersion("pi")}`,
		`- just: ${binaryVersion("just")}`,
		`- uv: ${binaryVersion("uv")}`,
		`- bun: ${binaryVersion("bun")}`,
		"",
		"## Commands",
		"- `fh status` — this overview",
		"- `fh opinion <prompt>` — every slot answers independently, read-only",
		"- `fh debate [--rounds N] <prompt>` — N-way read-only all-to-all debate",
		'- `fh fusion "<prompt>" ["<instruction>"]` or `fh fusion <prompt> :: <instruction>` — read-only sources → one writer → ACKs',
		"- `fh collaborate <prompt>` — proposals → architect DAG → dependency-driven execution → integration",
		"- `fh auto-validate [--max-validations N] <prompt>` — gate-first red→green loop",
		"- `fh only <slot> <prompt>` — route one prompt to one slot (full tools)",
		"- `fh model [slot] [provider/model] [thinking]` — show or set session-only overrides",
		"- `fh system-prompt` — effective system prompt for every slot",
		"- `fh reset` — drop slot sessions and session-only overrides for this project",
		"- `fh mcp` — stdio MCP server exposing the same commands as tools",
		"",
		`session store: ${sessionsRootFor(opts.cwd)}`,
	];
	return { ok: true, output: lines.join("\n") };
}

export async function cmdSystemPrompt(opts: EngineOptions): Promise<EngineResult> {
	const { stack, configPath } = resolveStack(opts.cwd, opts.config);
	const answers = orderedSlots(stack).map((slot) => {
		const base = slot.systemPrompt?.trim() || "(pi default system prompt)";
		const text = [base, ...slot.appendSystemPrompts.map((entry) => entry.trim())].filter(Boolean).join("\n\n");
		return `## ${slot.name} · ${slot.model}${slot.architect ? " · ARCHITECT" : slot.primary ? " · BUILDER (Main)" : ""}\n${text}`;
	});
	return { ok: true, output: [`# Effective system prompts — ${stack.codename} (${configPath})`, "", ...answers].join("\n") };
}

export async function cmdModel(opts: EngineOptions, args: string[]): Promise<EngineResult> {
	const { stack, configPath } = resolveStack(opts.cwd, opts.config);
	const slots = orderedSlots(stack);
	if (args.length === 0 || args[0] === "list") {
		const lines = [
			`# Model overrides — ${stack.codename} (${configPath})`,
			"Session-only overrides are stored under the project's session store and never rewrite the YAML.",
			"",
			...slots.map(
				(slot) =>
					`- ${slot.architect ? "◆ ARCHITECT" : slot.primary ? "▲ BUILDER (Main)" : "▲ BUILDER"} · **${slot.id}** (${slot.name}) · ${slot.model} · thinking=${slot.thinking}`,
			),
			"",
			"Usage: `fh model <slot> <provider/model> [thinking]` · `fh model reset`",
		];
		return { ok: true, output: lines.join("\n") };
	}
	if (args[0] === "reset") {
		resetModelOverrides(opts.cwd);
		return { ok: true, output: "fusion-harness: session-only model overrides cleared (YAML unchanged)." };
	}
	const [slotToken, model, thinking] = args;
	if (!slotToken) return { ok: false, output: "Usage: fh model <slot> <provider/model> [thinking]" };
	if (!model) {
		const selected = slots.find((slot) => slot.id === slotId(slotToken) || slot.name.toLowerCase() === slotToken.toLowerCase());
		if (!selected) return { ok: false, output: `Unknown slot "${slotToken}". Valid: ${slots.map((slot) => slot.id).join(", ")}` };
		const t = resolveThinking(thinking ?? "");
		return { ok: true, output: `Slot ${selected.name}: ${selected.model} · thinking=${t ?? selected.thinking}` };
	}
	try {
		const updated = setModelOverride(opts.cwd, stack, slotToken, model, thinking);
		return {
			ok: true,
			output: `fusion-harness: ${updated.slot.name} → ${updated.model} (${updated.thinking}); session-only override saved (YAML unchanged). Clear with \`fh model reset\` or \`fh reset\`.`,
		};
	} catch (error) {
		return { ok: false, output: error instanceof Error ? error.message : String(error) };
	}
}

export async function cmdReset(opts: EngineOptions): Promise<EngineResult> {
	resetModelOverrides(opts.cwd);
	const root = await resetSessions(opts.cwd);
	return { ok: true, output: `fusion-harness: slot sessions and overrides reset for ${opts.cwd}\n(${root})` };
}

// ═══ /fh-opinion ═════════════════════════════════════════════════════════════

export async function cmdOpinion(opts: EngineOptions, prompt: string): Promise<EngineResult> {
	const clean = prompt.trim();
	if (!clean) return { ok: false, output: "Usage: fh opinion <prompt>" };
	return withStore(opts, async (store) => {
		const { stack } = resolveStack(opts.cwd, opts.config);
		const slots = orderedSlots(stack);
		const runs = slots.map(newSlotRun);
		const startedAt = Date.now();
		const artifactsDir = await mkArtifacts();
		await save(artifactsDir, "prompt.md", clean);
		await save(artifactsDir, "stack.json", JSON.stringify(stack, null, 2));
		const stopper = makeStopper(opts);
		progress(opts, `opinion: ${runs.length} agents answering read-only…`);
		try {
			await Promise.all(
				runs.map(async (run) => {
					const slot = run.slot!;
					const agentDir = path.join(artifactsDir, "agents", slot.id);
					await fs.promises.mkdir(agentDir, { recursive: true });
					await runChild({
						run,
						prompt: opinionPrompt(slot, stack, clean),
						systemPrompt: slot.systemPrompt,
						appendSystemPrompts: slot.appendSystemPrompts,
						tools: READONLY_TOOLS,
						thinking: slot.thinking,
						...store.initialSpawn(slot),
						cwd: opts.cwd,
						timeoutMs: childTimeoutMs(opts),
						signal: stopper.signal,
					});
					await save(agentDir, "answer.md", runOk(run) ? run.text : `FAILED: ${runError(run)}`);
				}),
			);
			if (stopper.stopped()) {
				const res = stoppedResult("fh-opinion", runs, artifactsDir, startedAt, "all active opinions were stopped; completed answers remain on disk.");
				await ensureSummary(artifactsDir, res.summary!);
				return res;
			}
			const ok = runs.every(runOk);
			const summary = {
				command: "fh-opinion",
				ok,
				agents: runs.map(toStat),
				sessions: Object.fromEntries(slots.map((slot) => [slot.id, runs.find((run) => run.slot?.id === slot.id)?.sessionRef ?? store.cachedSlotId(slot)])),
				...totals(runs, startedAt),
			};
			await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
			const output = [`# ◆ OPINIONS — ALL CONFIGURED AGENTS`, "", answerBlock(runs), outputFooter(artifactsDir, runs, startedAt)].join("\n");
			return { ok, output, artifactsDir, summary };
		} finally {
			await ensureSummary(artifactsDir, {
				command: "fh-opinion",
				ok: false,
				stopped: stopper.stopped(),
				agents: runs.map(toStat),
				sessions: Object.fromEntries(slots.map((slot) => [slot.id, runs.find((run) => run.slot?.id === slot.id)?.sessionRef ?? store.cachedSlotId(slot)])),
				...totals(runs, startedAt),
			});
			stopper.release();
		}
	});
}

// ═══ /fh-debate ══════════════════════════════════════════════════════════════

function parseRounds(raw: string, fallback = 3): { rounds: number; prompt: string } {
	let rounds = clampCount(fallback, 3);
	const prompt = raw
		.replace(/--rounds[=\s]+(\d+)\s*/g, (_m, n) => {
			rounds = clampCount(Number.parseInt(n, 10), fallback);
			return "";
		})
		.trim();
	return { rounds: Math.min(rounds, 10), prompt };
}

export async function cmdDebate(opts: EngineOptions, raw: string): Promise<EngineResult> {
	const parsed = parseRounds(raw, opts.rounds ?? 3);
	const rounds = parsed.rounds;
	const prompt = parsed.prompt;
	if (rounds < 2) return { ok: false, output: "fusion-harness: fh debate requires at least 2 rounds (opening + closing)" };
	if (!prompt) return { ok: false, output: "Usage: fh debate [--rounds N] <prompt>" };
	return withStore(opts, async (store) => {
		const { stack } = resolveStack(opts.cwd, opts.config);
		const slots = orderedSlots(stack);
		const runs = slots.map(newSlotRun);
		const startedAt = Date.now();
		const artifactsDir = await mkArtifacts();
		const initialSpawns = new Map<string, SpawnIdentity>(slots.map((slot) => [slot.id, store.initialSpawn(slot)]));
		await save(artifactsDir, "prompt.md", prompt);
		await save(artifactsDir, "stack.json", JSON.stringify(stack, null, 2));
		const stopper = makeStopper(opts);
		let previous: AgentRun[] = [];
		try {
			for (let round = 1; round <= rounds; round++) {
				const active = round === 1 ? runs : runs.filter(runOk);
				if (active.length < 2) {
					const summary = { command: "fh-debate", ok: false, rounds, haltedBeforeRound: round, agents: runs.map(toStat), ...totals(runs, startedAt) };
					await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
					return {
						ok: false,
						output: `N-way debate halted: fewer than two surviving opinions remain before round ${round}. Artifacts: ${artifactsDir}`,
						artifactsDir,
						summary,
					};
				}
				const priorSnapshot = previous.map((run) => ({ ...run, flow: [...run.flow] }));
				let prompts: Map<string, string>;
				try {
					prompts = new Map(
						active.map((run) => {
							const slot = run.slot!;
							const text =
								round === 1
									? debateOpeningPrompt(slot, stack, prompt, rounds)
									: round === rounds
										? debateClosingPrompt(slot, prompt, round, rounds, priorSnapshot)
										: debateRebuttalPrompt(slot, prompt, round, rounds, priorSnapshot);
							return [slot.id, text];
						}),
					);
				} catch (error) {
					const summary = { command: "fh-debate", ok: false, rounds, round, agents: runs.map(toStat), ...totals(runs, startedAt) };
					await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
					return {
						ok: false,
						output: `Debate could not build a complete all-opinions packet: ${error instanceof Error ? error.message : String(error)}\nFull prior statements remain in ${artifactsDir}/debate/.`,
						artifactsDir,
						summary,
					};
				}
				progress(opts, `debate: round ${round}/${rounds} · ${active.length} concrete opinions…`);
				await Promise.all(
					active.map(async (run) => {
						const slot = run.slot!;
						const roundDir = path.join(artifactsDir, "debate", `round-${round}`);
						await fs.promises.mkdir(roundDir, { recursive: true });
						const identity = round === 1 ? initialSpawns.get(slot.id)! : store.nextSpawn(slot, run, initialSpawns.get(slot.id)!);
						await runChild({
							run,
							prompt: prompts.get(slot.id)!,
							systemPrompt: slot.systemPrompt,
							appendSystemPrompts: slot.appendSystemPrompts,
							tools: READONLY_TOOLS,
							thinking: slot.thinking,
							...identity,
							cwd: opts.cwd,
							timeoutMs: childTimeoutMs(opts),
							signal: stopper.signal,
						});
						await save(roundDir, `${slot.id}.md`, runOk(run) ? run.text : `FAILED: ${runError(run)}`);
					}),
				);
				if (stopper.stopped()) {
					const res = stoppedResult("fh-debate", runs, artifactsDir, startedAt, `stopped during round ${round}; completed opinions remain on disk.`);
					await ensureSummary(artifactsDir, res.summary!);
					return res;
				}
				if (round < rounds) {
					const missingSessions = runs.filter((run) => runOk(run) && !run.sessionRef);
					if (missingSessions.length) {
						const summary = { command: "fh-debate", ok: false, rounds, round, agents: runs.map(toStat), ...totals(runs, startedAt) };
						await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
						return {
							ok: false,
							output: `Debate cannot preserve round history: no resumable session was reported for ${missingSessions.map((run) => run.slot!.name).join(", ")}.`,
							artifactsDir,
							summary,
						};
					}
				}
				previous = runs.map((run) => ({ ...run, flow: [...run.flow] }));
			}
			const survivors = runs.filter(runOk);
			const ok = survivors.length >= 2;
			const summary = {
				command: "fh-debate",
				ok,
				rounds,
				survivors: survivors.map((run) => run.slot!.id),
				agents: runs.map(toStat),
				sessions: Object.fromEntries(slots.map((slot) => [slot.id, runs.find((run) => run.slot?.id === slot.id)?.sessionRef ?? store.cachedSlotId(slot)])),
				...totals(runs, startedAt),
			};
			await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
			const output = [`# ⚔ FINAL OPINIONS — ${rounds} rounds, no judge`, "", answerBlock(runs), outputFooter(artifactsDir, runs, startedAt)].join("\n");
			return { ok, output, artifactsDir, summary };
		} finally {
			await ensureSummary(artifactsDir, {
				command: "fh-debate",
				ok: false,
				stopped: stopper.stopped(),
				rounds,
				agents: runs.map(toStat),
				sessions: Object.fromEntries(slots.map((slot) => [slot.id, runs.find((run) => run.slot?.id === slot.id)?.sessionRef ?? store.cachedSlotId(slot)])),
				...totals(runs, startedAt),
			});
			stopper.release();
		}
	});
}

// ═══ /fh-fusion ══════════════════════════════════════════════════════════════

export async function cmdFusion(opts: EngineOptions, raw: string): Promise<EngineResult> {
	const input = raw.trim();
	if (!input) return { ok: false, output: 'Usage: fh fusion "<prompt>" ["<fusion instruction>"]  (or: fh fusion <prompt> :: <instruction>)' };
	const parsed = parseFusionArgs(input);
	const prompt = parsed.prompt;
	const fusionInstruction = parsed.fusion || defaultFusionPrompt();
	return withStore(opts, async (store) => {
		const { stack } = resolveStack(opts.cwd, opts.config);
		const slots = orderedSlots(stack);
		const startedAt = Date.now();
		const artifactsDir = await mkArtifacts();
		await save(artifactsDir, "prompt.md", `${prompt}\n\nFUSION INSTRUCTION:\n${fusionInstruction}`);
		await save(artifactsDir, "stack.json", JSON.stringify(stack, null, 2));
		await fs.promises.mkdir(path.join(artifactsDir, "agents"), { recursive: true });
		const runs = slots.map(newSlotRun);
		const initialSpawns = new Map<string, SpawnIdentity>(slots.map((slot) => [slot.id, store.initialSpawn(slot)]));
		const fuser = newRun("FUSION", stack.architect.model);
		const stopper = makeStopper(opts);
		let writerLease: WriterLease | undefined;
		try {
			progress(opts, `fusion: ${runs.length} read-only agents researching…`);
			await Promise.all(
				runs.map(async (run) => {
					const slot = run.slot!;
					const agentDir = path.join(artifactsDir, "agents", slot.id);
					await fs.promises.mkdir(agentDir, { recursive: true });
					await runChild({
						run,
						prompt: workerPrompt(slot, stack, prompt),
						systemPrompt: slot.systemPrompt,
						appendSystemPrompts: slot.appendSystemPrompts,
						tools: READONLY_TOOLS,
						thinking: slot.thinking,
						...initialSpawns.get(slot.id)!,
						cwd: opts.cwd,
						timeoutMs: childTimeoutMs(opts),
						signal: stopper.signal,
					});
					await save(agentDir, "answer.md", runOk(run) ? run.text : `FAILED: ${runError(run)}`);
				}),
			);
			if (stopper.stopped()) {
				const res = stoppedResult("fh-fusion", runs, artifactsDir, startedAt, "all active source agents were stopped; completed source artifacts remain on disk.");
				await ensureSummary(artifactsDir, res.summary!);
				return res;
			}
			const sourceManifest = runs.map((run) => ({
				slot: run.slot!.id,
				name: run.slot!.name,
				model: run.model,
				status: run.status,
				ok: runOk(run),
				artifact: path.join(artifactsDir, "agents", run.slot!.id, "answer.md"),
				error: runOk(run) ? undefined : runError(run),
			}));
			await save(artifactsDir, "source-manifest.json", JSON.stringify(sourceManifest, null, 2));
			const successful = runs.filter(runOk);
			if (successful.length < 2) {
				const summary = { command: "fh-fusion", ok: false, sources: runs.map(toStat), ...totals(runs, startedAt) };
				await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
				return {
					ok: false,
					output: `FUSION did not run: at least 2 successful sources are required; found ${successful.length}.\nArtifacts: ${artifactsDir}`,
					artifactsDir,
					summary,
				};
			}
			try {
				writerLease = acquireWriterLease(opts.cwd, `fh-fusion ${path.basename(artifactsDir)}`);
			} catch (error) {
				const summary = { command: "fh-fusion", ok: false, sources: runs.map(toStat), ...totals(runs, startedAt) };
				await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
				return { ok: false, output: error instanceof Error ? error.message : String(error), artifactsDir, summary };
			}
			progress(opts, "fusion: temporary sole-writer agent merging and implementing…");
			await runChild({
				run: fuser,
				prompt: fuserPrompt(fusionInstruction, prompt, runs, fuser.model, stack.architect.thinking, artifactsDir),
				systemPrompt: contractSystemPrompt(stack.architect.systemPrompt, "SYSTEM_PROMPT_FUSION.md"),
				appendSystemPrompts: stack.architect.appendSystemPrompts,
				tools: FULL_TOOLS,
				thinking: stack.architect.thinking,
				sessionDir: path.join(artifactsDir, "fusion"),
				cwd: opts.cwd,
				timeoutMs: childTimeoutMs(opts),
				signal: stopper.signal,
			});
			if (stopper.stopped()) {
				const res = stoppedResult("fh-fusion", [...runs, fuser], artifactsDir, startedAt, "the temporary FUSION writer was stopped; source work remains on disk.");
				await ensureSummary(artifactsDir, res.summary!);
				return res;
			}
			await save(artifactsDir, "fused.md", runOk(fuser) ? fuser.text : `FAILED: ${runError(fuser)}`);
			if (!runOk(fuser)) {
				const summary = { command: "fh-fusion", ok: false, agent: toStat(fuser), sources: runs.map(toStat), ...totals([...runs, fuser], startedAt) };
				await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
				return {
					ok: false,
					output: `Sources completed, but the temporary FUSION agent failed: ${runError(fuser)}\nArtifacts: ${artifactsDir}`,
					artifactsDir,
					summary,
				};
			}
			await save(artifactsDir, "fusion-context.md", fuser.text);
			const runId = path.basename(artifactsDir);
			const ackSpec = fusionContextAckPrompt(runId, fuser.text);
			const acknowledgements: Array<{ slot: string; model: string; status: "acknowledged" | "failed"; route: string; response: string; error?: string }> = [];
			await fs.promises.mkdir(path.join(artifactsDir, "acks"), { recursive: true });
			progress(opts, `fusion: synchronizing context to ${slots.length} agents…`);
			await Promise.all(
				slots.map(async (slot) => {
					const sourceRun = runs.find((run) => run.slot!.id === slot.id)!;
					const ackRun = newSlotRun(slot);
					const identity = slot.primary
						? store.freshSpawn(`${slot.id}-ack`)
						: store.nextSpawn(slot, sourceRun, initialSpawns.get(slot.id)!);
					await runChild({
						run: ackRun,
						prompt: ackSpec.prompt,
						systemPrompt: slot.systemPrompt,
						appendSystemPrompts: slot.appendSystemPrompts,
						tools: "none",
						thinking: slot.thinking,
						...identity,
						cwd: opts.cwd,
						timeoutMs: childTimeoutMs(opts),
						signal: stopper.signal,
					});
					let finalRun = ackRun;
					const expected = `ACK FUSION ${runId}`;
					if (!runOk(finalRun) || finalRun.text.trim() !== expected) {
						const retry = newSlotRun(slot);
						const retryIdentity: SpawnIdentity = finalRun.sessionRef ? { sessionDir: identity.sessionDir, resume: finalRun.sessionRef } : identity;
						await runChild({
							run: retry,
							prompt: ackSpec.prompt,
							systemPrompt: slot.systemPrompt,
							appendSystemPrompts: slot.appendSystemPrompts,
							tools: "none",
							thinking: slot.thinking,
							...retryIdentity,
							cwd: opts.cwd,
							timeoutMs: childTimeoutMs(opts),
							signal: stopper.signal,
						});
						finalRun = retry;
					}
					const acknowledged = runOk(finalRun) && finalRun.text.trim() === expected && finalRun.toolCalls === 0;
					const route = slot.primary ? "host-memory+pinned-ack" : "persistent-slot-session";
					const record = {
						slot: slot.id,
						model: slot.model,
						status: (acknowledged ? "acknowledged" : "failed") as "acknowledged" | "failed",
						route,
						response: finalRun.text,
						error: acknowledged ? undefined : runError(finalRun) || `expected exact ${expected}`,
					};
					acknowledgements.push(record);
					await save(
						path.join(artifactsDir, "acks"),
						`${slot.id}.md`,
						`${record.status.toUpperCase()}\nmodel: ${slot.model}\nroute: ${record.route}\nhash: ${ackSpec.hash}\nresponse: ${record.response || "(none)"}\n${record.error ? `error: ${record.error}` : ""}`,
					);
				}),
			);
			const syncOk = acknowledgements.length === slots.length && acknowledgements.every((ack) => ack.status === "acknowledged");
			const summary = {
				command: "fh-fusion",
				ok: syncOk,
				fusionOk: true,
				contextSync: acknowledgements,
				fusedHash: ackSpec.hash,
				hostContextChunks: splitUtf8(fuser.text, 80_000).length,
				writerLeasePath: writerLease?.path,
				agents: [...runs, fuser].map(toStat),
				sessions: Object.fromEntries(slots.map((slot) => [slot.id, runs.find((run) => run.slot?.id === slot.id)?.sessionRef ?? store.cachedSlotId(slot)])),
				...totals([...runs, fuser], startedAt),
			};
			await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
			const syncLines = [
				`fused sha256: ${ackSpec.hash}`,
				...slots.map((slot) => {
					const ack = acknowledgements.find((item) => item.slot === slot.id);
					return `${ack?.status === "acknowledged" ? "✓" : "✗"} ${slot.name} · ${slot.model} · ${ack?.status ?? "missing"} · ${ack?.route ?? "no-route"}`;
				}),
			];
			const output = [
				"# ⧉ FUSED RESULT",
				"",
				fuser.text,
				"",
				"## Context sync",
				...syncLines,
				outputFooter(artifactsDir, [...runs, fuser], startedAt),
			].join("\n");
			return { ok: syncOk, output, artifactsDir, summary };
		} finally {
			await ensureSummary(artifactsDir, {
				command: "fh-fusion",
				ok: false,
				stopped: stopper.stopped(),
				agents: [...runs, fuser].map(toStat),
				sessions: Object.fromEntries(slots.map((slot) => [slot.id, runs.find((run) => run.slot?.id === slot.id)?.sessionRef ?? store.cachedSlotId(slot)])),
				...totals([...runs, fuser], startedAt),
			});
			writerLease?.release();
			stopper.release();
		}
	});
}

// ═══ /fh-collaborate ═════════════════════════════════════════════════════════

export async function cmdCollaborate(opts: EngineOptions, promptRaw: string): Promise<EngineResult> {
	const prompt = promptRaw.trim();
	if (!prompt) return { ok: false, output: "Usage: fh collaborate <prompt>" };
	return withStore(opts, async (store) => {
		const { stack } = resolveStack(opts.cwd, opts.config);
		const slots = orderedSlots(stack);
		const runs = slots.map(newSlotRun);
		const runBySlot = new Map(runs.map((run) => [run.slot!.id, run]));
		const startedAt = Date.now();
		const artifactsDir = await mkArtifacts();
		const collabDir = path.join(artifactsDir, "collaborate");
		await fs.promises.mkdir(collabDir, { recursive: true });
		await save(artifactsDir, "prompt.md", prompt);
		await save(artifactsDir, "stack.json", JSON.stringify(stack, null, 2));
		const initialSpawns = new Map<string, SpawnIdentity>(slots.map((slot) => [slot.id, store.initialSpawn(slot)]));
		const stopper = makeStopper(opts);
		let writerLease: WriterLease | undefined;
		let maxConcurrentWriteEnabledChildren = 0;
		let activeWriters = 0;
		const taskExecutions: Array<{ taskId: string; slot: string; mode: "read" | "write"; startedAt: number; endedAt: number; ok: boolean }> = [];
		let plan: ValidatedCollaborationPlan | undefined;
		let proposalsOutput = "";
		let planOutput = "";
		let reportsOutput = "";
		try {
			progress(opts, `collaborate: ${slots.length} agents planning read-only…`);
			const proposalsDir = path.join(collabDir, "proposals");
			await fs.promises.mkdir(proposalsDir, { recursive: true });
			await Promise.all(
				runs.map(async (run) => {
					const slot = run.slot!;
					await runChild({
						run,
						prompt: collabProposePrompt(slot, stack, prompt),
						systemPrompt: slot.systemPrompt,
						appendSystemPrompts: slot.appendSystemPrompts,
						tools: READONLY_TOOLS,
						thinking: slot.thinking,
						...initialSpawns.get(slot.id)!,
						cwd: opts.cwd,
						timeoutMs: childTimeoutMs(opts),
						signal: stopper.signal,
					});
					await save(proposalsDir, `${slot.id}.md`, runOk(run) ? run.text : `FAILED: ${runError(run)}`);
				}),
			);
			if (stopper.stopped()) {
				const res = stoppedResult("fh-collaborate", runs, artifactsDir, startedAt, "stopped during planning; completed proposals remain on disk.");
				await ensureSummary(artifactsDir, res.summary!);
				return res;
			}
			proposalsOutput = [`## ⇄ PROPOSALS — how each agent would do the work`, "", answerBlock(runs)].join("\n");
			if (runs.filter(runOk).length < 2) {
				const summary = { command: "fh-collaborate", ok: false, sources: runs.map(toStat), ...totals(runs, startedAt) };
				await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
				return { ok: false, output: "Collaboration needs at least two successful plans.", artifactsDir, summary };
			}
			const architectRun = runBySlot.get(stack.architect.id)!;
			const planPath = path.join(collabDir, "plan.json");
			let planError = "";
			for (let attempt = 1; attempt <= 3; attempt++) {
				progress(opts, `collaborate: architect merging plans into a delegation graph${attempt > 1 ? ` (repair ${attempt - 1})` : ""}…`);
				const delegatePrompt = collabDelegatePrompt(stack, prompt, collabDir, planPath) + (planError ? `\n\nPREVIOUS PLAN VALIDATION FAILED:\n${planError}\nRewrite the complete corrected plan.` : "");
				await runChild({
					run: architectRun,
					prompt: delegatePrompt,
					systemPrompt: contractSystemPrompt(stack.architect.systemPrompt, "SYSTEM_PROMPT_COLLAB_COORDINATOR.md"),
					appendSystemPrompts: stack.architect.appendSystemPrompts,
					tools: READONLY_TOOLS,
					thinking: stack.architect.thinking,
					...store.nextSpawn(stack.architect, architectRun, initialSpawns.get(stack.architect.id)!),
					cwd: opts.cwd,
					timeoutMs: childTimeoutMs(opts),
					signal: stopper.signal,
				});
				if (stopper.stopped()) {
					const res = stoppedResult("fh-collaborate", runs, artifactsDir, startedAt, "stopped while the architect was producing the delegation graph.");
					await ensureSummary(artifactsDir, res.summary!);
					return res;
				}
				try {
					const parsedPlan = parseStrictJsonObject(architectRun.text, "delegation plan");
					if (Array.isArray((parsedPlan as Record<string, unknown>).tasks)) {
						for (const rawTask of (parsedPlan as { tasks: unknown[] }).tasks) {
							if (rawTask && typeof rawTask === "object" && typeof (rawTask as Record<string, unknown>).assignee === "string") {
								(rawTask as Record<string, string>).assignee = slotId((rawTask as Record<string, string>).assignee);
							}
						}
					}
					plan = validateCollaborationPlan(parsedPlan, slots.map((slot) => slot.id));
					await fs.promises.writeFile(planPath, `${JSON.stringify(parsedPlan, null, 2)}\n`, "utf8");
					const assigned = new Set(plan.tasks.map((task) => task.assignee));
					const missing = slots.filter((slot) => !assigned.has(slot.id));
					if (missing.length) throw new Error(`plan must assign meaningful work to every slot; missing ${missing.map((slot) => slot.id).join(", ")}`);
					break;
				} catch (error) {
					planError = error instanceof Error ? error.message : String(error);
					plan = undefined;
				}
			}
			if (!plan) {
				const summary = { command: "fh-collaborate", ok: false, agent: toStat(architectRun), ...totals(runs, startedAt) };
				await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
				return {
					ok: false,
					output: `Architect could not produce a valid delegation graph after 3 attempts:\n${planError}`,
					artifactsDir,
					summary,
				};
			}
			const planBody = [
				`## Delegation plan — ${plan.tasks.length} task${plan.tasks.length === 1 ? "" : "s"} · ${plan.waves.length} dependency level${plan.waves.length === 1 ? "" : "s"}`,
				"",
				"| task | owner | mode | depends on |",
				"|---|---|---|---|",
				...plan.tasks.map((task) => `| ${task.id} | ${task.assignee} | ${task.mode} | ${task.depends_on.join(", ") || "—"} |`),
				"",
				`Parallelism by level: ${plan.waves.map((wave, index) => `${index + 1}) ${wave.map((task) => task.id).join(" ∥ ")}`).join("  →  ")}`,
				"",
				...plan.tasks.map((task) => `- **${task.id}** (${task.assignee}, ${task.mode}) — ${task.description}`),
			].join("\n");
			planOutput = planBody;
			try {
				writerLease = acquireWriterLease(opts.cwd, `fh-collaborate ${path.basename(artifactsDir)}`);
			} catch (error) {
				const summary = { command: "fh-collaborate", ok: false, sources: runs.map(toStat), ...totals(runs, startedAt) };
				await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
				return { ok: false, output: error instanceof Error ? error.message : String(error), artifactsDir, summary };
			}
			const reportsDir = path.join(collabDir, "reports");
			await fs.promises.mkdir(reportsDir, { recursive: true });
			type TaskState = "blocked" | "queued" | "reading" | "writing" | "done" | "failed";
			const taskState = new Map<string, TaskState>(plan.tasks.map((task) => [task.id, "blocked"]));
			const taskReports = new Map<string, string>();
			const busySlots = new Set<string>();
			const inFlight = new Map<string, Promise<void>>();
			let executionFailure: string | undefined;
			const depsDone = (task: CollaborationTask): boolean => task.depends_on.every((dep) => taskState.get(dep) === "done");
			const taskHandoff = (task: CollaborationTask): string => {
				const parts = [`Collaboration artifacts: ${collabDir}`, `Delegation plan: ${planPath}`, `All finished task reports: ${reportsDir}`];
				for (const dep of task.depends_on) parts.push(`\n## COMPLETED DEPENDENCY ${dep}\n${taskReports.get(dep) ?? "(report on disk)"}`);
				return parts.join("\n");
			};
			const taskReportBlocks: string[] = [];
			const executeTask = async (task: CollaborationTask): Promise<void> => {
				const slot = slots.find((candidate) => candidate.id === task.assignee)!;
				const run = runBySlot.get(slot.id)!;
				const taskStartedAt = Date.now();
				const write = task.mode === "write";
				if (write) {
					activeWriters++;
					maxConcurrentWriteEnabledChildren = Math.max(maxConcurrentWriteEnabledChildren, activeWriters);
				}
				try {
					await runChild({
						run,
						prompt: collabExecutePrompt(slot, prompt, task, taskHandoff(task)),
						systemPrompt: slot.systemPrompt,
						appendSystemPrompts: slot.appendSystemPrompts,
						tools: write ? FULL_TOOLS : READONLY_TOOLS,
						thinking: slot.thinking,
						...store.nextSpawn(slot, run, initialSpawns.get(slot.id)!),
						cwd: opts.cwd,
						timeoutMs: childTimeoutMs(opts),
						signal: stopper.signal,
					});
				} finally {
					if (write) activeWriters--;
				}
				const ok = runOk(run) && !stopper.stopped();
				taskExecutions.push({ taskId: task.id, slot: slot.id, mode: task.mode, startedAt: taskStartedAt, endedAt: Date.now(), ok });
				const report = runOk(run) ? run.text : `FAILED: ${runError(run)}`;
				taskReports.set(task.id, report);
				await save(reportsDir, `${task.id}-${slot.id}.md`, report);
				taskState.set(task.id, ok ? "done" : "failed");
				if (!stopper.stopped()) {
					taskReportBlocks.push(`### Task ${task.id} (${task.mode}) — ${slot.name}\n${task.description}\n\n${report}`);
					progress(opts, `collaborate: ${task.id} ${ok ? "done" : "failed"} (${slot.name}, ${task.mode})`);
					if (!ok) executionFailure ??= `task ${task.id} (${slot.id}) failed: ${runError(run)}`;
				}
			};
			progress(opts, "collaborate: executing the delegation graph…");
			while (!stopper.stopped()) {
				if (!executionFailure) {
					for (const task of plan.tasks) {
						const current = taskState.get(task.id)!;
						if (current !== "blocked" && current !== "queued") continue;
						if (!depsDone(task)) continue;
						if (busySlots.has(task.assignee) || (task.mode === "write" && activeWriters > 0)) {
							taskState.set(task.id, "queued");
							continue;
						}
						busySlots.add(task.assignee);
						taskState.set(task.id, task.mode === "read" ? "reading" : "writing");
						const running = executeTask(task).finally(() => {
							busySlots.delete(task.assignee);
							inFlight.delete(task.id);
						});
						inFlight.set(task.id, running);
					}
				}
				if (!inFlight.size) break;
				await Promise.race(inFlight.values());
			}
			await Promise.allSettled([...inFlight.values()]);
			if (stopper.stopped()) {
				const res = stoppedResult("fh-collaborate", runs, artifactsDir, startedAt, "stopped during delegated execution; finished task reports remain on disk.");
				await ensureSummary(artifactsDir, res.summary!);
				return res;
			}
			if (executionFailure) {
				const summary = { command: "fh-collaborate", ok: false, sources: runs.map(toStat), ...totals(runs, startedAt) };
				await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
				return {
					ok: false,
					output: `Delegated execution halted: ${executionFailure}. Downstream tasks were not started.`,
					artifactsDir,
					summary,
				};
			}
			progress(opts, "collaborate: final architect integration…");
			const finalStartedAt = Date.now();
			activeWriters++;
			maxConcurrentWriteEnabledChildren = Math.max(maxConcurrentWriteEnabledChildren, activeWriters);
			try {
				await runChild({
					run: architectRun,
					prompt: collabCoordinatePrompt(prompt, reportsDir, planPath),
					systemPrompt: contractSystemPrompt(stack.architect.systemPrompt, "SYSTEM_PROMPT_COLLAB_COORDINATOR.md"),
					appendSystemPrompts: stack.architect.appendSystemPrompts,
					tools: FULL_TOOLS,
					thinking: stack.architect.thinking,
					...store.nextSpawn(stack.architect, architectRun, initialSpawns.get(stack.architect.id)!),
					cwd: opts.cwd,
					timeoutMs: childTimeoutMs(opts),
					signal: stopper.signal,
				});
			} finally {
				activeWriters--;
			}
			taskExecutions.push({ taskId: "final", slot: stack.architect.id, mode: "write", startedAt: finalStartedAt, endedAt: Date.now(), ok: runOk(architectRun) && !stopper.stopped() });
			if (stopper.stopped()) {
				const res = stoppedResult("fh-collaborate", runs, artifactsDir, startedAt, "stopped during final architect integration.");
				await ensureSummary(artifactsDir, res.summary!);
				return res;
			}
			await save(collabDir, "final.md", runOk(architectRun) ? architectRun.text : `FAILED: ${runError(architectRun)}`);
			const worktreeCommandsObserved = runs.flatMap((run) => run.toolEvents).filter((event) => event.name === "bash" && /\bgit\s+worktree\b/.test(event.argument));
			const ok = runOk(architectRun) && maxConcurrentWriteEnabledChildren === 1 && worktreeCommandsObserved.length === 0;
			const summary = {
				command: "fh-collaborate",
				ok,
				plan,
				taskExecutions,
				maxConcurrentWriteEnabledChildren,
				worktreeCommandsObserved,
				writerLeasePath: writerLease?.path,
				agents: runs.map(toStat),
				sessions: Object.fromEntries(slots.map((slot) => [slot.id, runs.find((run) => run.slot?.id === slot.id)?.sessionRef ?? store.cachedSlotId(slot)])),
				...totals(runs, startedAt),
			};
			await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
			reportsOutput = taskReportBlocks.join("\n\n");
			const output = [
				"# ⇄ COLLABORATE",
				"",
				proposalsOutput,
				"",
				planOutput,
				"",
				"## Task reports",
				"",
				reportsOutput || "(no reports)",
				"",
				"## Final architect integration",
				"",
				runOk(architectRun) ? architectRun.text : `Final coordination failed: ${runError(architectRun)}`,
				outputFooter(artifactsDir, runs, startedAt),
			].join("\n");
			return { ok, output, artifactsDir, summary };
		} finally {
			const observedWorktrees = runs.flatMap((run) => run.toolEvents).filter((event) => event.name === "bash" && /\bgit\s+worktree\b/.test(event.argument));
			await ensureSummary(artifactsDir, {
				command: "fh-collaborate",
				ok: false,
				stopped: stopper.stopped(),
				plan,
				taskExecutions,
				maxConcurrentWriteEnabledChildren,
				worktreeCommandsObserved: observedWorktrees,
				writerLeasePath: writerLease?.path,
				agents: runs.map(toStat),
				sessions: Object.fromEntries(slots.map((slot) => [slot.id, runs.find((run) => run.slot?.id === slot.id)?.sessionRef ?? store.cachedSlotId(slot)])),
				...totals(runs, startedAt),
			});
			writerLease?.release();
			stopper.release();
		}
	});
}

// ═══ /fh-auto-validate ═══════════════════════════════════════════════════════

const clampValidations = (n: number): number => clampCount(n, MAX_VALIDATIONS_DEFAULT);

function gateHarnessError(g: { code: number; output: string }): string | undefined {
	if (g.code === 124 || g.output.includes("[gate timed out]")) return "the gate timed out (gates must finish in <60s)";
	if (g.code === 127 || /failed to spawn|spawn error/.test(g.output)) return "the gate could not be executed — is `uv` installed and on PATH?";
	return undefined;
}

export async function cmdAutoValidate(opts: EngineOptions, raw: string): Promise<EngineResult> {
	let input = raw.trim();
	let maxV = clampValidations(opts.maxValidations ?? MAX_VALIDATIONS_DEFAULT);
	let escalateAt = clampCount(opts.escalateAt ?? ESCALATE_DEFAULT, ESCALATE_DEFAULT);
	input = input
		.replace(/--max-validations[=\s]+(\d+)\s*/g, (_m, n) => {
			maxV = clampValidations(Number.parseInt(n, 10));
			return "";
		})
		.replace(/--escalate-to-validator-count[=\s]+(\d+)\s*/g, (_m, n) => {
			escalateAt = clampCount(Number.parseInt(n, 10), ESCALATE_DEFAULT);
			return "";
		})
		.trim();
	if (!input) return { ok: false, output: "Usage: fh auto-validate [--max-validations N] [--escalate-to-validator-count N] <prompt>" };
	const prompt = input;
	return withStore(opts, async (store) => {
		const { stack } = resolveStack(opts.cwd, opts.config);
		const aModel = stack.architect.model;
		const bModel = stack.primaryBuilder.model;
		const startedAt = Date.now();
		const artifactsDir = await mkArtifacts();
		await save(artifactsDir, "prompt.md", prompt);
		const validator = newRun("VALIDATOR", aModel, stack.architect);
		const builder = newRun("BUILDER", bModel, stack.primaryBuilder);
		const stopper = makeStopper(opts);
		let writerLease: WriterLease | undefined;
		const architectSpawn = store.initialSpawn(stack.architect);
		const firstSpawn = store.initialSpawn(stack.primaryBuilder);
		try {
			try {
				writerLease = acquireWriterLease(opts.cwd, `fh-auto-validate ${path.basename(artifactsDir)}`);
			} catch (error) {
				const summary = { command: "fh-auto-validate", ok: false, agents: [toStat(validator), toStat(builder)], ...totals([validator, builder], startedAt) };
				await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
				return { ok: false, output: error instanceof Error ? error.message : String(error), artifactsDir, summary };
			}
			const scriptPath = path.join(artifactsDir, "gate.py");
			progress(opts, "auto-validate: validator designing the gate…");
			await runChild({
				run: validator,
				prompt: validatorPrompt(prompt, opts.cwd, scriptPath),
				systemPrompt: validatorSystem(scriptPath),
				tools: VALIDATOR_TOOLS,
				thinking: stack.architect.thinking,
				sessionDir: architectSpawn.sessionDir,
				sessionId: architectSpawn.sessionId,
				cwd: opts.cwd,
				timeoutMs: childTimeoutMs(opts),
				signal: stopper.signal,
			});
			await save(artifactsDir, "validator.md", runOk(validator) ? validator.text : `FAILED: ${runError(validator)}`);
			let script: string | undefined;
			let gateVia = "written to disk by the validator";
			if (runOk(validator)) {
				try {
					script = ensureGateMetadata(await fs.promises.readFile(scriptPath, "utf-8"));
				} catch {
					/* validator didn't write the file — fall back to fence */
				}
				if (!script) {
					script = extractGateScript(validator.text);
					if (script) gateVia = "recovered from a code fence (legacy — truncates at an embedded ```)";
				}
			}
			if (stopper.stopped()) {
				const res = stoppedResult("fh-auto-validate", [validator, builder], artifactsDir, startedAt, "the validator was killed while designing the gate; nothing was built.");
				await ensureSummary(artifactsDir, res.summary!);
				return res;
			}
			if (!script) {
				const summary = { command: "fh-auto-validate", ok: false, agents: [toStat(validator), toStat(builder)], ...totals([validator, builder], startedAt) };
				await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
				const stat = toStat(validator);
				if (!stat.error) stat.error = `did not write a uv gate script to ${scriptPath}`;
				return {
					ok: false,
					output: `✗ VALIDATOR (${aModel}) failed to design the acceptance gate — nothing was built.\nExpected the gate at ${scriptPath}; no file was written and no fenced script was found in its reply.\n\n${validator.text || ""}`,
					artifactsDir,
					summary,
				};
			}
			let onDisk: string | undefined;
			try {
				onDisk = await fs.promises.readFile(scriptPath, "utf-8");
			} catch {
				/* not written yet */
			}
			if (onDisk !== script) await save(artifactsDir, "gate.py", script);
			validator.flow.push({ type: "tool", label: `gate.py — ${gateVia} (${script.length} bytes)` });

			progress(opts, "auto-validate: baseline gate run (expected FAIL)…");
			const baseline = await runProc("uv", ["run", scriptPath], opts.cwd, GATE_TIMEOUT_MS, stopper.signal);
			await save(artifactsDir, "gate-baseline.txt", `exit ${baseline.code}\n\n${baseline.output}`);
			validator.flow.push({ type: "tool", label: `uv run gate.py (baseline) → exit ${baseline.code}` });
			if (stopper.stopped()) {
				const res = stoppedResult("fh-auto-validate", [validator, builder], artifactsDir, startedAt, "stopped at the baseline gate run; nothing was built.");
				await ensureSummary(artifactsDir, res.summary!);
				return res;
			}
			const baselineHarnessErr = gateHarnessError(baseline);
			if (baselineHarnessErr) {
				const summary = { command: "fh-auto-validate", ok: false, agents: [toStat(validator), toStat(builder)], ...totals([validator, builder], startedAt) };
				await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
				return {
					ok: false,
					output: `✗ GATE ERROR — ${baselineHarnessErr}\n\nNothing was built. Gate output:\n\`\`\`\n${truncateChars(baseline.output.trim(), DETAIL_SNIPPET_MAX)}\n\`\`\``,
					artifactsDir,
					summary,
				};
			}
			const baselineNote =
				baseline.code === 0
					? `### ⚠ BASELINE WARNING\nThe gate already PASSES before any work was done — either the request is already satisfied or the gate is too weak. Proceeding to build anyway; treat a first-round pass with suspicion.`
					: `### Baseline run — RED ✓ (exit ${baseline.code}, expected)\nThe gate correctly fails against the current state — the loop is live.\n\`\`\`\n${truncateChars(baseline.output.trim() || "(no output)", DETAIL_SNIPPET_MAX)}\n\`\`\``;

			let lastGate: { code: number; output: string } | undefined;
			const gateHistory: Array<{ round: number; code: number; output: string }> = [];
			let pendingTriage: string | undefined;
			let pendingGateUpdate: string | undefined;
			let gateRepairUsed = false;
			for (let round = 1; round <= maxV; round++) {
				const triageBrief = pendingTriage;
				pendingTriage = undefined;
				const gateUpdate = pendingGateUpdate;
				pendingGateUpdate = undefined;
				const spawn = round === 1 ? firstSpawn : builder.sessionRef ? { sessionDir: firstSpawn.sessionDir, resume: builder.sessionRef } : firstSpawn;
				progress(opts, `auto-validate: builder — round ${round}/${maxV}…`);
				await runChild({
					run: builder,
					prompt: round === 1 ? builderPrompt(prompt, script) : correctionPrompt(round, maxV, lastGate!.code, lastGate!.output, triageBrief, gateUpdate),
					systemPrompt: stack.primaryBuilder.systemPrompt,
					appendSystemPrompts: stack.primaryBuilder.appendSystemPrompts,
					tools: FULL_TOOLS,
					thinking: stack.primaryBuilder.thinking,
					...spawn,
					cwd: opts.cwd,
					timeoutMs: buildTimeoutMs(opts),
					signal: stopper.signal,
				});
				await save(artifactsDir, `builder-round-${round}.md`, runOk(builder) ? builder.text : `FAILED: ${runError(builder)}`);
				if (stopper.stopped()) {
					const res = stoppedResult("fh-auto-validate", [validator, builder], artifactsDir, startedAt, `stopped during build round ${round}/${maxV}; the gate was not re-run.`);
					await ensureSummary(artifactsDir, res.summary!);
					return res;
				}
				if (!runOk(builder)) {
					const summary = { command: "fh-auto-validate", ok: false, agents: [toStat(validator), toStat(builder)], ...totals([validator, builder], startedAt) };
					await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
					return {
						ok: false,
						output: `✗ BUILDER (${bModel}) failed during round ${round}/${maxV} — the loop cannot continue.\n\n${builder.text || ""}`,
						artifactsDir,
						summary,
					};
				}
				progress(opts, `auto-validate: gate — validation ${round}/${maxV}…`);
				lastGate = await runProc("uv", ["run", scriptPath], opts.cwd, GATE_TIMEOUT_MS, stopper.signal);
				await save(artifactsDir, `gate-round-${round}.txt`, `exit ${lastGate.code}\n\n${lastGate.output}`);
				validator.flow.push({ type: "tool", label: `uv run gate.py (round ${round}) → exit ${lastGate.code}` });
				if (stopper.stopped()) {
					const res = stoppedResult("fh-auto-validate", [validator, builder], artifactsDir, startedAt, `stopped at the gate run for round ${round}/${maxV}.`);
					await ensureSummary(artifactsDir, res.summary!);
					return res;
				}
				const harnessErr = gateHarnessError(lastGate);
				if (harnessErr) {
					const summary = { command: "fh-auto-validate", ok: false, agents: [toStat(validator), toStat(builder)], ...totals([validator, builder], startedAt) };
					await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
					return {
						ok: false,
						output: `✗ GATE ERROR during validation ${round}/${maxV} — ${harnessErr}\n\nGate output:\n\`\`\`\n${truncateChars(lastGate.output.trim(), DETAIL_SNIPPET_MAX)}\n\`\`\``,
						artifactsDir,
						summary,
					};
				}
				const ok = lastGate.code === 0;
				const gateBody = [
					`### Gate run — ${ok ? "PASS (exit 0)" : `FAIL (exit ${lastGate.code})`}`,
					"```",
					truncateChars(lastGate.output.trim() || "(no output)", DETAIL_SNIPPET_MAX * 2),
					"```",
					ok && baseline.code === 0 ? "⚠ Note: the gate also passed at baseline — verify the result yourself." : "",
				].join("\n");
				if (ok) {
					const summary = {
						command: "fh-auto-validate",
						ok: true,
						rounds: round,
						maxValidations: maxV,
						escalateAt,
						gateExitCode: 0,
						agents: [toStat(validator), toStat(builder)],
						sessions: { architect: validator.sessionRef ?? store.cachedSlotId(stack.architect), builder: builder.sessionRef ?? store.cachedSlotId(stack.primaryBuilder) },
						...totals([validator, builder], startedAt),
					};
					await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
					const output = [
						"# ✓ AUTO-VALIDATE PASS",
						"",
						"### Acceptance gate",
						"```python",
						truncateChars(script.trim(), DETAIL_SNIPPET_MAX),
						"```",
						baselineNote,
						"",
						`### Builder report — round ${round}`,
						builder.text,
						"",
						gateBody,
						outputFooter(artifactsDir, [validator, builder], startedAt),
					].join("\n");
					return { ok: true, output, artifactsDir, summary };
				}

				gateHistory.push({ round, code: lastGate.code, output: lastGate.output });
				if (round >= escalateAt && round < maxV) {
					progress(opts, `auto-validate: ⚡ validator triage (failure ${round}/${maxV})…`);
					let gateBefore = script;
					try {
						gateBefore = await fs.promises.readFile(scriptPath, "utf-8");
					} catch {
						/* keep in-memory copy */
					}
					await runChild({
						run: validator,
						prompt: triagePrompt(prompt, round, maxV, builder.text, gateHistory, artifactsDir),
						systemPrompt: triageSystem(scriptPath),
						tools: gateRepairUsed ? READONLY_TOOLS : VALIDATOR_TOOLS,
						thinking: stack.architect.thinking,
						sessionDir: architectSpawn.sessionDir,
						sessionId: architectSpawn.sessionId,
						cwd: opts.cwd,
						timeoutMs: childTimeoutMs(opts),
						signal: stopper.signal,
					});
					await save(artifactsDir, `triage-round-${round}.md`, runOk(validator) ? validator.text : `FAILED: ${runError(validator)}`);
					if (runOk(validator)) {
						pendingTriage = validator.text;
						if (!gateRepairUsed) {
							let gateAfter: string | undefined;
							try {
								gateAfter = await fs.promises.readFile(scriptPath, "utf-8");
							} catch {
								/* unreadable — treat as unchanged */
							}
							if (gateAfter?.trim() && gateAfter !== gateBefore) {
								gateRepairUsed = true;
								await save(artifactsDir, `gate.py.r${round}`, gateBefore);
								script = ensureGateMetadata(gateAfter) ?? gateAfter;
								if (script !== gateAfter) await save(artifactsDir, "gate.py", script);
								pendingGateUpdate = script;
								validator.flow.push({ type: "tool", label: `gate.py REPAIRED (defect) — old gate saved as gate.py.r${round}` });
								progress(opts, "auto-validate: gate repaired — free re-run…");
								const rerun = await runProc("uv", ["run", scriptPath], opts.cwd, GATE_TIMEOUT_MS, stopper.signal);
								await save(artifactsDir, `gate-repair-round-${round}.txt`, `exit ${rerun.code}\n\n${rerun.output}`);
								validator.flow.push({ type: "tool", label: `uv run gate.py (post-repair) → exit ${rerun.code}` });
								if (stopper.stopped()) {
									const res = stoppedResult("fh-auto-validate", [validator, builder], artifactsDir, startedAt, `stopped at the post-repair gate run (round ${round}/${maxV}).`);
									await ensureSummary(artifactsDir, res.summary!);
									return res;
								}
								const rerunHarnessErr = gateHarnessError(rerun);
								if (rerunHarnessErr) {
									const summary = { command: "fh-auto-validate", ok: false, agents: [toStat(validator), toStat(builder)], ...totals([validator, builder], startedAt) };
									await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
									return {
										ok: false,
										output: `✗ GATE ERROR on the post-repair run — ${rerunHarnessErr}\n\nGate output:\n\`\`\`\n${truncateChars(rerun.output.trim(), DETAIL_SNIPPET_MAX)}\n\`\`\``,
										artifactsDir,
										summary,
									};
								}
								if (rerun.code === 0) {
									const summary = {
										command: "fh-auto-validate",
										ok: true,
										rounds: round,
										gateRepaired: true,
										maxValidations: maxV,
										escalateAt,
										gateExitCode: 0,
										agents: [toStat(validator), toStat(builder)],
										sessions: { architect: validator.sessionRef ?? store.cachedSlotId(stack.architect), builder: builder.sessionRef ?? store.cachedSlotId(stack.primaryBuilder) },
										...totals([validator, builder], startedAt),
									};
									await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
									const output = [
										"# ✓ AUTO-VALIDATE PASS (gate repaired)",
										"",
										"### Acceptance gate (repaired by VALIDATOR)",
										"```python",
										truncateChars(script.trim(), DETAIL_SNIPPET_MAX),
										"```",
										baselineNote,
										"",
										`### Builder report — round ${round}`,
										builder.text,
										"",
										`### Post-repair gate run — GREEN ✓ (exit 0, no builder round consumed)`,
										"```",
										truncateChars(rerun.output.trim() || "(no output)", DETAIL_SNIPPET_MAX * 2),
										"```",
										outputFooter(artifactsDir, [validator, builder], startedAt),
									].join("\n");
									return { ok: true, output, artifactsDir, summary };
								}
								lastGate = rerun;
								gateHistory.push({ round, code: rerun.code, output: rerun.output });
							}
						}
					} else {
						validator.flow.push({ type: "tool", label: `triage failed (${runError(validator)}) — continuing with raw gate output` });
					}
				}
			}
			const summary = {
				command: "fh-auto-validate",
				ok: false,
				halted: true,
				rounds: maxV,
				maxValidations: maxV,
				escalateAt,
				gateExitCode: lastGate?.code,
				agents: [toStat(validator), toStat(builder)],
				sessions: { architect: validator.sessionRef ?? store.cachedSlotId(stack.architect), builder: builder.sessionRef ?? store.cachedSlotId(stack.primaryBuilder) },
				...totals([validator, builder], startedAt),
			};
			await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
			const output = [
				`## ✗ HALTED — development stopped after ${maxV}/${maxV} validations`,
				"The acceptance gate is still failing. No further corrections will be attempted.",
				"",
				`### Last gate output (exit ${lastGate?.code ?? "?"})`,
				"```",
				truncateChars(lastGate?.output.trim() || "(no output)", DETAIL_SNIPPET_MAX),
				"```",
				"",
				`Raise the cap with \`--max-validations N\` or inspect the artifacts: ${artifactsDir}`,
			].join("\n");
			return { ok: false, output, artifactsDir, summary };
		} finally {
			await ensureSummary(artifactsDir, {
				command: "fh-auto-validate",
				ok: false,
				stopped: stopper.stopped(),
				agents: [toStat(validator), toStat(builder)],
				sessions: { architect: validator.sessionRef ?? store.cachedSlotId(stack.architect), builder: builder.sessionRef ?? store.cachedSlotId(stack.primaryBuilder) },
				...totals([validator, builder], startedAt),
			});
			writerLease?.release();
			stopper.release();
		}
	});
}

// ═══ /fh-only ════════════════════════════════════════════════════════════════

export async function cmdOnly(opts: EngineOptions, raw: string): Promise<EngineResult> {
	const input = raw.trim();
	if (!input) return { ok: false, output: "Usage: fh only <slot> <prompt>" };
	const firstSpace = input.search(/\s/);
	const targetToken = firstSpace === -1 ? input : input.slice(0, firstSpace);
	const prompt = firstSpace === -1 ? "" : input.slice(firstSpace).trim();
	const { stack } = resolveStack(opts.cwd, opts.config);
	const slot = stack.slots.find(
		(candidate) =>
			candidate.id.toLowerCase() === targetToken.toLowerCase() || candidate.name.toLowerCase() === targetToken.toLowerCase(),
	);
	if (!slot) return { ok: false, output: `fusion-harness: unknown slot "${targetToken}". Valid: ${orderedSlots(stack).map((candidate) => candidate.id).join(", ")}` };
	if (!prompt) return { ok: false, output: `Usage: fh only ${slot.id} <prompt>` };
	return withStore(opts, async (store) => {
		const startedAt = Date.now();
		const artifactsDir = await mkArtifacts();
		await save(artifactsDir, "prompt.md", prompt);
		await save(artifactsDir, "stack.json", JSON.stringify(stack, null, 2));
		const run = newSlotRun(slot);
		const stopper = makeStopper(opts);
		let writerLease: WriterLease | undefined;
		try {
			try {
				writerLease = acquireWriterLease(opts.cwd, `fh-only ${slot.id} ${path.basename(artifactsDir)}`);
			} catch (error) {
				const summary = { command: "fh-only", source: "command", ok: false, targetSlot: slot.id, agents: [toStat(run)], ...totals([run], startedAt) };
				await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
				return { ok: false, output: error instanceof Error ? error.message : String(error), artifactsDir, summary };
			}
			progress(opts, `only: ${slot.name} working (full tools)…`);
			await runChild({
				run,
				prompt,
				systemPrompt: slot.systemPrompt,
				appendSystemPrompts: slot.appendSystemPrompts,
				tools: FULL_TOOLS,
				thinking: slot.thinking,
				...store.initialSpawn(slot),
				cwd: opts.cwd,
				timeoutMs: childTimeoutMs(opts),
				signal: stopper.signal,
			});
			if (stopper.stopped()) {
				const res = stoppedResult("fh-only", [run], artifactsDir, startedAt, `${slot.name} was stopped mid-answer.`);
				await ensureSummary(artifactsDir, res.summary!);
				return res;
			}
			await save(artifactsDir, `${slot.id}.md`, runOk(run) ? run.text : `FAILED: ${runError(run)}`);
			const summary = {
				command: "fh-only",
				source: "command",
				ok: runOk(run),
				targetSlot: slot.id,
				writerLeasePath: writerLease?.path,
				agents: [toStat(run)],
				sessions: { [slot.id]: run.sessionRef ?? store.cachedSlotId(slot) },
				...totals([run], startedAt),
			};
			await save(artifactsDir, "summary.json", JSON.stringify(summary, null, 2));
			const output = [
				`# ${slot.architect ? "◆ ARCHITECT" : "▲ BUILDER"} · ${slot.name} · ${slot.model}`,
				"",
				runOk(run) ? run.text : `${slot.name} produced no usable answer: ${runError(run)}`,
				outputFooter(artifactsDir, [run], startedAt),
			].join("\n");
			return { ok: runOk(run), output, artifactsDir, summary };
		} finally {
			await ensureSummary(artifactsDir, {
				command: "fh-only",
				source: "command",
				ok: false,
				stopped: stopper.stopped(),
				targetSlot: slot.id,
				writerLeasePath: writerLease?.path,
				agents: [toStat(run)],
				sessions: { [slot.id]: run.sessionRef ?? store.cachedSlotId(slot) },
				...totals([run], startedAt),
			});
			writerLease?.release();
			stopper.release();
		}
	});
}
