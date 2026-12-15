/**
 * Minimal stdio MCP server exposing the headless fusion-harness engine.
 *
 * Harnesses without a native plugin API (and Antigravity plugins) can launch
 * `fh mcp` and call these tools. The server keeps one SessionStore per cwd so
 * slot context behaves like a live harness session until the server exits.
 */
import * as path from "node:path";
import { cmdAutoValidate, cmdCollaborate, cmdDebate, cmdFusion, cmdModel, cmdOnly, cmdOpinion, cmdReset, cmdStatus, cmdSystemPrompt, type EngineOptions, type EngineResult } from "./engine.ts";
import { loadDotenvFiles } from "./env.ts";
import { SessionStore } from "./session.ts";

interface JsonRpcRequest {
	jsonrpc?: string;
	id?: string | number | null;
	method?: string;
	params?: Record<string, any>;
}

const stores = new Map<string, SessionStore>();

function storeFor(cwd: string): SessionStore {
	let store = stores.get(cwd);
	if (!store) {
		store = new SessionStore(cwd);
		stores.set(cwd, store);
	}
	return store;
}

function resolveCwd(args: Record<string, any> | undefined): string {
	const candidate = typeof args?.cwd === "string" && args.cwd.trim() ? args.cwd.trim() : process.env.FH_WORKDIR?.trim() || process.cwd();
	return path.resolve(candidate);
}

function baseOptions(cwd: string): EngineOptions {
	return {
		cwd,
		sessionStore: storeFor(cwd),
		onProgress: (line) => process.stderr.write(`[fh mcp] ${line}\n`),
	};
}

function requireString(args: Record<string, any> | undefined, key: string): string {
	const value = args?.[key];
	if (typeof value !== "string" || !value.trim()) throw new Error(`missing required string argument "${key}"`);
	return value;
}

function toolDefinitions() {
	return [
		{
			name: "fh_status",
			description: "Show the configured fusion-harness model stack, provider key readiness, toolchain versions, and available commands.",
			inputSchema: { type: "object", properties: { cwd: { type: "string", description: "Working directory (defaults to server cwd)" } } },
		},
		{
			name: "fh_opinion",
			description: "Ask every configured model for an independent read-only opinion. No files are modified.",
			inputSchema: {
				type: "object",
				properties: {
					prompt: { type: "string", description: "Question or task for every configured model" },
					cwd: { type: "string", description: "Working directory" },
				},
				required: ["prompt"],
			},
		},
		{
			name: "fh_debate",
			description: "Run an N-way read-only debate: independent openings, all-to-all rebuttals, closing opinions. No judge.",
			inputSchema: {
				type: "object",
				properties: {
					prompt: { type: "string", description: "Debate topic/question" },
					rounds: { type: "number", description: "Number of rounds (default 3, minimum 2, maximum 10)" },
					cwd: { type: "string", description: "Working directory" },
				},
				required: ["prompt"],
			},
		},
		{
			name: "fh_fusion",
			description: "Fan out read-only research to every model, then one sole-writer FUSION agent merges/builds the result and every slot ACKs the fused context.",
			inputSchema: {
				type: "object",
				properties: {
					prompt: { type: "string", description: "Task for all source models" },
					instruction: { type: "string", description: "Optional fusion/merge instruction" },
					cwd: { type: "string", description: "Working directory" },
				},
				required: ["prompt"],
			},
		},
		{
			name: "fh_collaborate",
			description: "All models plan read-only; the architect merges one delegation DAG; tasks execute as dependencies clear with exactly one write-enabled task at a time; architect integrates.",
			inputSchema: {
				type: "object",
				properties: {
					prompt: { type: "string", description: "Collaboration task" },
					cwd: { type: "string", description: "Working directory" },
				},
				required: ["prompt"],
			},
		},
		{
			name: "fh_auto_validate",
			description: "Gate-first build loop: VALIDATOR writes a uv acceptance gate before any build, baseline must be red, BUILDER builds until the gate passes (default cap 5).",
			inputSchema: {
				type: "object",
				properties: {
					prompt: { type: "string", description: "Build task" },
					max_validations: { type: "number", description: "Maximum validation rounds (default 5)" },
					escalate_to_validator_count: { type: "number", description: "Failure count at which validator triage begins (default 3)" },
					cwd: { type: "string", description: "Working directory" },
				},
				required: ["prompt"],
			},
		},
		{
			name: "fh_only",
			description: "Route one prompt directly to one configured slot (full tools, holds the writer lease).",
			inputSchema: {
				type: "object",
				properties: {
					slot: { type: "string", description: "Slot id or name (e.g. rune, flux, drift)" },
					prompt: { type: "string", description: "Prompt for the selected slot" },
					cwd: { type: "string", description: "Working directory" },
				},
				required: ["slot", "prompt"],
			},
		},
		{
			name: "fh_model",
			description: "List or set session-only model overrides for a slot (never rewrites the stack YAML).",
			inputSchema: {
				type: "object",
				properties: {
					slot: { type: "string", description: "Slot id or name" },
					model: { type: "string", description: "Provider/model to use for this session" },
					thinking: { type: "string", description: "off|minimal|low|medium|high|xhigh|max" },
					reset: { type: "boolean", description: "Clear session-only overrides" },
					cwd: { type: "string", description: "Working directory" },
				},
			},
		},
		{
			name: "fh_system_prompt",
			description: "Show the effective system prompt (base + appends) for every configured slot.",
			inputSchema: { type: "object", properties: { cwd: { type: "string", description: "Working directory" } } },
		},
		{
			name: "fh_reset",
			description: "Drop slot sessions and session-only model overrides for this project.",
			inputSchema: { type: "object", properties: { cwd: { type: "string", description: "Working directory" } } },
		},
	];
}

async function callTool(name: string, args: Record<string, any> | undefined): Promise<EngineResult> {
	const cwd = resolveCwd(args);
	if (name === "fh_status") return cmdStatus(baseOptions(cwd));
	if (name === "fh_system_prompt") return cmdSystemPrompt(baseOptions(cwd));
	if (name === "fh_reset") return cmdReset(baseOptions(cwd));
	if (name === "fh_model") {
		if (args?.reset === true) return cmdModel(baseOptions(cwd), ["reset"]);
		const modelArgs: string[] = [];
		if (typeof args?.slot === "string" && args.slot.trim()) {
			modelArgs.push(args.slot.trim());
			if (typeof args?.model === "string" && args.model.trim()) {
				modelArgs.push(args.model.trim());
				if (typeof args?.thinking === "string" && args.thinking.trim()) modelArgs.push(args.thinking.trim());
			}
		}
		return cmdModel(baseOptions(cwd), modelArgs);
	}
	if (name === "fh_opinion") return cmdOpinion(baseOptions(cwd), requireString(args, "prompt"));
	if (name === "fh_debate") {
		const opts = baseOptions(cwd);
		if (typeof args?.rounds === "number" && Number.isFinite(args.rounds)) opts.rounds = args.rounds;
		return cmdDebate(opts, requireString(args, "prompt"));
	}
	if (name === "fh_fusion") {
		const prompt = requireString(args, "prompt");
		const instruction = typeof args?.instruction === "string" ? args.instruction.trim() : "";
		return cmdFusion(baseOptions(cwd), instruction ? `${prompt} :: ${instruction}` : prompt);
	}
	if (name === "fh_collaborate") return cmdCollaborate(baseOptions(cwd), requireString(args, "prompt"));
	if (name === "fh_auto_validate") {
		const opts = baseOptions(cwd);
		if (typeof args?.max_validations === "number" && Number.isFinite(args.max_validations)) opts.maxValidations = args.max_validations;
		if (typeof args?.escalate_to_validator_count === "number" && Number.isFinite(args.escalate_to_validator_count)) opts.escalateAt = args.escalate_to_validator_count;
		return cmdAutoValidate(opts, requireString(args, "prompt"));
	}
	if (name === "fh_only") return cmdOnly(baseOptions(cwd), `${requireString(args, "slot")} ${requireString(args, "prompt")}`);
	throw new Error(`unknown tool "${name}"`);
}

function send(message: unknown): void {
	process.stdout.write(`${JSON.stringify(message)}\n`);
}

function reply(id: string | number | null | undefined, result: unknown): void {
	if (id === undefined) return;
	send({ jsonrpc: "2.0", id, result });
}

function fail(id: string | number | null | undefined, code: number, message: string): void {
	if (id === undefined) return;
	send({ jsonrpc: "2.0", id, error: { code, message } });
}

async function handle(request: JsonRpcRequest): Promise<void> {
	const { id, method, params } = request;
	if (!method) return;
	if (method === "initialize") {
		const protocolVersion = typeof params?.protocolVersion === "string" ? params.protocolVersion : "2025-06-18";
		reply(id, {
			protocolVersion,
			capabilities: { tools: {} },
			serverInfo: { name: "fusion-harness", version: "0.1.0" },
		});
		return;
	}
	if (method === "notifications/initialized" || method === "notifications/cancelled") return;
	if (method === "ping") {
		reply(id, {});
		return;
	}
	if (method === "tools/list") {
		reply(id, { tools: toolDefinitions() });
		return;
	}
	if (method === "tools/call") {
		const name = typeof params?.name === "string" ? params.name : "";
		const args = params?.arguments && typeof params.arguments === "object" ? params.arguments : undefined;
		try {
			const result = await callTool(name, args);
			reply(id, {
				content: [{ type: "text", text: result.output }],
				isError: !result.ok,
			});
		} catch (error) {
			reply(id, {
				content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
				isError: true,
			});
		}
		return;
	}
	if (id !== undefined) fail(id, -32601, `method not found: ${method}`);
}

export async function runMcpServer(): Promise<void> {
	loadDotenvFiles();
	let buffer = "";
	let closing = false;
	const shutdown = () => {
		if (closing) return;
		closing = true;
		for (const store of stores.values()) store.cleanup();
		stores.clear();
	};
	process.on("SIGINT", () => {
		shutdown();
		process.exit(0);
	});
	process.on("SIGTERM", () => {
		shutdown();
		process.exit(0);
	});
	process.stdin.setEncoding("utf8");
	for await (const chunk of process.stdin) {
		buffer += chunk;
		let newline = buffer.indexOf("\n");
		while (newline !== -1) {
			const line = buffer.slice(0, newline).trim();
			buffer = buffer.slice(newline + 1);
			newline = buffer.indexOf("\n");
			if (!line) continue;
			let request: JsonRpcRequest;
			try {
				request = JSON.parse(line);
			} catch {
				continue;
			}
			try {
				await handle(request);
			} catch (error) {
				fail(request.id, -32603, error instanceof Error ? error.message : String(error));
			}
		}
	}
	const tail = buffer.trim();
	if (tail) {
		try {
			await handle(JSON.parse(tail) as JsonRpcRequest);
		} catch {
			/* ignore malformed trailing fragment */
		}
	}
	shutdown();
}
