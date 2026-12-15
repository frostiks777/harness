/**
 * Per-run slot sessions and session-only model overrides.
 *
 * Mirrors the upstream Pi extension invariant: a slot keeps one session across
 * commands within a single process, and quitting the process discards every
 * slot brain. Cross-model keying prevents replaying a transcript built by one
 * model under another.
 */
import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { ModelSlot, ModelStack, Thinking } from "./model-stack.ts";
import { cloneStack, resolveThinking, slotId } from "./model-stack.ts";
import { modelTag } from "./runtime.ts";

const ARTIFACT_ROOT = fs.existsSync("/tmp") ? "/tmp" : os.tmpdir();

export function projectSlug(cwd: string): string {
	let canonical = path.resolve(cwd);
	try {
		canonical = fs.realpathSync.native(canonical);
	} catch {
		/* keep resolved path */
	}
	const readable = canonical.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(-40) || "root";
	const hash = createHash("sha256").update(canonical).digest("hex").slice(0, 12);
	return `${readable}-${hash}`;
}

export function sessionsRootFor(cwd: string): string {
	return path.join(ARTIFACT_ROOT, "fusion-harness-sessions", projectSlug(cwd));
}

export interface SpawnIdentity {
	fork?: string;
	sessionDir: string;
	sessionId?: string;
	resume?: string;
}

export class SessionStore {
	private sessions = new Map<string, { id: string; dir: string }>();
	private roots = new Set<string>();

	constructor(private readonly cwd: string) {}

	private runRoot(): string {
		return path.join(sessionsRootFor(this.cwd), `run-${process.pid}`);
	}

	private slotKey(slot: ModelSlot): string {
		return `${slot.id}:${modelTag(slot.model)}:${createHash("sha256").update(slot.model).digest("hex").slice(0, 12)}`;
	}

	slotSession(slot: ModelSlot): { id: string; dir: string } {
		const key = this.slotKey(slot);
		const cached = this.sessions.get(key);
		if (cached) return cached;
		const dir = path.join(this.runRoot(), slot.id);
		fs.mkdirSync(dir, { recursive: true });
		this.roots.add(this.runRoot());
		const session = { id: randomUUID(), dir };
		this.sessions.set(key, session);
		return session;
	}

	cachedSlotId(slot: ModelSlot): string | undefined {
		return this.sessions.get(this.slotKey(slot))?.id;
	}

	initialSpawn(slot: ModelSlot): SpawnIdentity {
		const session = this.slotSession(slot);
		return { sessionDir: session.dir, sessionId: session.id };
	}

	/** A brand-new throwaway session under the run root (used for fresh merge/ACK turns). */
	freshSpawn(label: string): SpawnIdentity {
		const dir = path.join(this.runRoot(), `fresh-${label}-${randomUUID().slice(0, 8)}`);
		fs.mkdirSync(dir, { recursive: true });
		this.roots.add(this.runRoot());
		return { sessionDir: dir, sessionId: randomUUID() };
	}

	nextSpawn(slot: ModelSlot, run: { sessionRef?: string }, initial: SpawnIdentity): SpawnIdentity {
		if (run.sessionRef) return { sessionDir: initial.sessionDir, resume: run.sessionRef };
		const session = this.slotSession(slot);
		return { sessionDir: session.dir, sessionId: session.id };
	}

	cleanup(): void {
		for (const dir of this.roots) {
			try {
				fs.rmSync(dir, { recursive: true, force: true });
			} catch {
				/* best effort */
			}
		}
		this.roots.clear();
		this.sessions.clear();
	}
}

export async function resetSessions(cwd: string): Promise<string> {
	const root = sessionsRootFor(cwd);
	const runDir = path.join(root, `run-${process.pid}`);
	await fs.promises.rm(runDir, { recursive: true, force: true }).catch(() => {});
	try {
		for (const entry of await fs.promises.readdir(root)) {
			const pid = Number(entry.replace(/^run-/, ""));
			if (!entry.startsWith("run-") || !Number.isInteger(pid) || pid === process.pid) continue;
			try {
				process.kill(pid, 0);
			} catch {
				await fs.promises.rm(path.join(root, entry), { recursive: true, force: true }).catch(() => {});
			}
		}
	} catch {
		/* nothing to sweep */
	}
	await fs.promises.rm(overridesPath(cwd), { force: true }).catch(() => {});
	return root;
}

// ═══ Session-only model/thinking overrides (/fh-model equivalent) ═══════════

interface ModelOverride {
	model?: string;
	thinking?: Thinking;
}

function overridesPath(cwd: string): string {
	return path.join(sessionsRootFor(cwd), "model-overrides.json");
}

function readOverrides(cwd: string): Record<string, ModelOverride> {
	try {
		const parsed = JSON.parse(fs.readFileSync(overridesPath(cwd), "utf8"));
		return parsed && typeof parsed === "object" ? parsed : {};
	} catch {
		return {};
	}
}

function writeOverrides(cwd: string, overrides: Record<string, ModelOverride>): void {
	const file = overridesPath(cwd);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, `${JSON.stringify(overrides, null, 2)}\n`, "utf8");
}

export function applyModelOverrides(stack: ModelStack, cwd: string): ModelStack {
	const overrides = readOverrides(cwd);
	if (!Object.keys(overrides).length) return stack;
	const next = cloneStack(stack);
	for (const slot of next.slots) {
		const override = overrides[slot.id];
		if (!override) continue;
		if (override.model) slot.model = override.model;
		if (override.thinking) slot.thinking = override.thinking;
	}
	next.architect = next.slots.find((slot) => slot.architect)!;
	next.primaryBuilder = next.slots.find((slot) => slot.primary)!;
	next.builders = next.slots.filter((slot) => !slot.architect);
	return next;
}

export function setModelOverride(cwd: string, stack: ModelStack, slotToken: string, model?: string, thinkingRaw?: string): { slot: ModelSlot; model: string; thinking: Thinking } {
	const normalized = slotId(slotToken);
	const slot = stack.slots.find((candidate) => candidate.id === normalized || candidate.name.toLowerCase() === slotToken.toLowerCase() || candidate.id === slotToken.toLowerCase());
	if (!slot) throw new Error(`unknown slot "${slotToken}"; valid: ${stack.slots.map((candidate) => candidate.id).join(", ")}`);
	const thinking = thinkingRaw ? resolveThinking(thinkingRaw) : undefined;
	if (thinkingRaw && !thinking) throw new Error(`invalid thinking level "${thinkingRaw}"`);
	if (model && !/^[^/\s]+\/[^\s]+$/.test(model)) throw new Error(`model must be provider/id, got "${model}"`);
	const overrides = readOverrides(cwd);
	const current = overrides[slot.id] ?? {};
	if (model) current.model = model;
	if (thinking) current.thinking = thinking;
	overrides[slot.id] = current;
	writeOverrides(cwd, overrides);
	return { slot, model: current.model ?? slot.model, thinking: current.thinking ?? slot.thinking };
}

export function resetModelOverrides(cwd: string): void {
	fs.rmSync(overridesPath(cwd), { force: true });
}
