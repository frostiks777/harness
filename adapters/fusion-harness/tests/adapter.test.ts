import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { validateCollaborationPlan } from "../core/collaboration-graph.ts";
import { loadModelStack, orderedSlots } from "../core/model-stack.ts";
import { parseFusionArgs, promptTemplate } from "../core/prompt-library.ts";
import { applyModelOverrides, resetModelOverrides, setModelOverride } from "../core/session.ts";
import { acquireWriterLease } from "../core/writer-lease.ts";

const HERE = path.resolve(import.meta.dir, "..");
const temporaryDirs: string[] = [];

function tempDir(): string {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fh-adapter-test-"));
	temporaryDirs.push(dir);
	return dir;
}

afterAll(() => {
	for (const dir of temporaryDirs) fs.rmSync(dir, { recursive: true, force: true });
});

describe("stacks", () => {
	test("local and smoke stacks parse with one architect and one primary", () => {
		for (const name of ["model-stack-local.yaml", "model-stack-smoke.yaml"]) {
			const stack = loadModelStack(path.join(HERE, "stacks", name));
			expect(stack.slots.length).toBeGreaterThanOrEqual(2);
			expect(stack.slots.filter((slot) => slot.architect)).toHaveLength(1);
			expect(stack.slots.filter((slot) => slot.primary)).toHaveLength(1);
			expect(new Set(stack.slots.map((slot) => slot.color)).size).toBe(stack.slots.length);
			expect(orderedSlots(stack)[0].architect).toBe(true);
		}
	});

	test("local stack uses OpenCode Go + MiniMax models", () => {
		const stack = loadModelStack(path.join(HERE, "stacks", "model-stack-local.yaml"));
		const models = stack.slots.map((slot) => slot.model);
		expect(models).toContain("opencode-go/deepseek-v4-pro");
		expect(models).toContain("opencode-go/deepseek-v4.1-flash");
		expect(models).toContain("minimax/MiniMax-M4");
		for (const slot of stack.slots) {
			expect(slot.appendSystemPrompts.length).toBeGreaterThan(0);
		}
	});
});

describe("prompts", () => {
	test("all upstream prompt templates load", () => {
		for (const file of [
			"SYSTEM_PROMPT_FUSION.md",
			"SYSTEM_PROMPT_VALIDATOR.md",
			"SYSTEM_PROMPT_COLLAB_COORDINATOR.md",
			"USER_PROMPT_OPINION.md",
			"USER_PROMPT_DEBATE_OPENING.md",
			"USER_PROMPT_FUSION_MERGE.md",
			"USER_PROMPT_BUILDER.md",
		]) {
			expect(promptTemplate(file).length).toBeGreaterThan(20);
		}
	});

	test("fusion argument parser handles quoted and :: forms", () => {
		expect(parseFusionArgs('"build X" "merge carefully"')).toEqual({ prompt: "build X", fusion: "merge carefully" });
		expect(parseFusionArgs("build X :: merge carefully")).toEqual({ prompt: "build X", fusion: "merge carefully" });
		expect(parseFusionArgs("build X")).toEqual({ prompt: "build X" });
	});
});

describe("collaboration graph", () => {
	test("valid DAG is accepted and waves are levels", () => {
		const plan = validateCollaborationPlan(
			{
				tasks: [
					{ id: "1.a", assignee: "rune", description: "plan", mode: "read", depends_on: [], outputs: ["plan.md"] },
					{ id: "1.b", assignee: "flux", description: "inspect", mode: "read", depends_on: [] },
					{ id: "2.a", assignee: "flux", description: "write", mode: "write", depends_on: ["1.a", "1.b"] },
				],
			},
			["rune", "flux", "drift"],
		);
		expect(plan.tasks).toHaveLength(3);
		expect(plan.waves).toHaveLength(2);
		expect(plan.waves[0].map((task) => task.id).sort()).toEqual(["1.a", "1.b"]);
	});

	test("dependency cycles are rejected", () => {
		expect(() =>
			validateCollaborationPlan(
				{
					tasks: [
						{ id: "1.a", assignee: "rune", description: "a", mode: "read", depends_on: ["1.b"] },
						{ id: "1.b", assignee: "flux", description: "b", mode: "read", depends_on: ["1.a"] },
					],
				},
				["rune", "flux"],
			),
		).toThrow(/cycle/i);
	});
});

describe("writer lease", () => {
	test("one writer holds a checkout lease and release frees it", () => {
		const cwd = tempDir();
		const lease = acquireWriterLease(cwd, "test");
		expect(fs.existsSync(lease.path)).toBe(true);
		expect(() => acquireWriterLease(cwd, "second")).toThrow(/writer lease busy/);
		lease.release();
		expect(fs.existsSync(lease.path)).toBe(false);
		const next = acquireWriterLease(cwd, "after-release");
		next.release();
	});
});

describe("session-only model overrides", () => {
	test("overrides apply to a clone, persist in session state, and reset", () => {
		const cwd = tempDir();
		const stack = loadModelStack(path.join(HERE, "stacks", "model-stack-smoke.yaml"));
		const updated = setModelOverride(cwd, stack, "rune", "minimax/MiniMax-M3", "low");
		expect(updated.model).toBe("minimax/MiniMax-M3");
		expect(updated.thinking).toBe("low");
		const applied = applyModelOverrides(stack, cwd);
		expect(applied.slots.find((slot) => slot.id === "rune")?.model).toBe("minimax/MiniMax-M3");
		expect(applied.slots.find((slot) => slot.id === "rune")?.thinking).toBe("low");
		expect(stack.slots.find((slot) => slot.id === "rune")?.model).toBe("opencode-go/deepseek-v4.1-flash");
		resetModelOverrides(cwd);
		expect(applyModelOverrides(stack, cwd).slots.find((slot) => slot.id === "rune")?.model).toBe("opencode-go/deepseek-v4.1-flash");
	});
});

describe("harness adapter packages", () => {
	test("shared skill has valid frontmatter and name matches directory", () => {
		const skill = fs.readFileSync(path.join(HERE, "skill", "fusion-harness", "SKILL.md"), "utf8");
		expect(skill.startsWith("---\nname: fusion-harness\n")).toBe(true);
		expect(skill).toContain("description:");
	});

	test("OpenCode plugin package exports server and TUI parts", () => {
		const pkg = JSON.parse(fs.readFileSync(path.join(HERE, "harnesses", "opencode", "package.json"), "utf8"));
		expect(pkg.exports["."]).toBe("./index.ts");
		expect(pkg.exports["./tui"]).toBe("./tui.tsx");
	});

	test("DSH plugin is a bundle with command registration", () => {
		const pkg = JSON.parse(fs.readFileSync(path.join(HERE, "harnesses", "dsh", "plugin", "package.json"), "utf8"));
		expect(pkg.dsh.bundle.patch).toBe("./cordis.patch.yml");
		const source = fs.readFileSync(path.join(HERE, "harnesses", "dsh", "plugin", "index.js"), "utf8");
		expect(source).toContain("ctx.commands.register");
		expect(source).toContain("fh-opinion");
	});

	test("Antigravity plugin has manifest, rules, skill, and MCP config", () => {
		const dir = path.join(HERE, "harnesses", "antigravity", "plugin");
		const manifest = JSON.parse(fs.readFileSync(path.join(dir, "plugin.json"), "utf8"));
		expect(manifest.name).toBe("fusion-harness");
		expect(manifest.version).toBeTruthy();
		expect(fs.existsSync(path.join(dir, "rules", "AGENTS.md"))).toBe(true);
		expect(fs.existsSync(path.join(dir, "skills", "fusion-harness", "SKILL.md"))).toBe(true);
		const mcp = JSON.parse(fs.readFileSync(path.join(dir, "mcp_config.json"), "utf8"));
		expect(Object.keys(mcp.mcpServers)).toEqual(["fh"]);
		expect(mcp.mcpServers.fh.args).toEqual(["mcp"]);
	});
});

describe("CLI", () => {
	test("status --json reports the configured stack without network calls", () => {
		const result = spawnSync("bun", [path.join(HERE, "core", "cli.ts"), "--config", path.join(HERE, "stacks", "model-stack-smoke.yaml"), "--json", "status"], {
			cwd: tempDir(),
			encoding: "utf8",
			timeout: 20_000,
		});
		expect(result.status).toBe(0);
		const parsed = JSON.parse(result.stdout);
		expect(parsed.ok).toBe(true);
		expect(parsed.output).toContain("FUSION HARNESS");
		expect(parsed.output).toContain("opencode-go/deepseek-v4.1-flash");
	});

	test("MCP server answers initialize and tools/list", () => {
		const input = [
			JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }),
			JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
			JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
		].join("\n");
		const result = spawnSync("bun", [path.join(HERE, "core", "cli.ts"), "mcp"], {
			cwd: tempDir(),
			input,
			encoding: "utf8",
			timeout: 20_000,
		});
		expect(result.status).toBe(0);
		const lines = result.stdout.trim().split("\n").map((line) => JSON.parse(line));
		expect(lines[0].result.serverInfo.name).toBe("fusion-harness");
		const tools = lines[1].result.tools.map((tool: { name: string }) => tool.name);
		expect(tools).toContain("fh_opinion");
		expect(tools).toContain("fh_fusion");
		expect(tools).toContain("fh_auto_validate");
	});
});
