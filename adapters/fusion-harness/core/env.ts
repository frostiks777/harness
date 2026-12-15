/**
 * Environment loading shared by the CLI, MCP server, and install checks.
 *
 * Keys live outside every repository (or in gitignored `.env` files). Shell
 * variables always win; `.env` files only fill gaps so a long-lived harness
 * process can be launched with an explicit key override.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const HERE = path.dirname(new URL(import.meta.url).pathname);

export function dotenvCandidates(): string[] {
	const home = os.homedir();
	return [
		path.join(home, ".pi", "fusion-harness", ".env"),
		path.join(home, "github", "fusion-harness", ".env"),
		path.resolve(HERE, "..", ".env"),
	];
}

function parseDotenv(source: string): Record<string, string> {
	const values: Record<string, string> = {};
	for (const rawLine of source.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith("#")) continue;
		const eq = line.indexOf("=");
		if (eq <= 0) continue;
		const key = line.slice(0, eq).trim();
		if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
		let value = line.slice(eq + 1).trim();
		if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
			value = value.slice(1, -1);
		}
		values[key] = value;
	}
	return values;
}

export function loadDotenvFiles(): string[] {
	const loaded: string[] = [];
	for (const file of dotenvCandidates()) {
		if (!fs.existsSync(file)) continue;
		let source: string;
		try {
			source = fs.readFileSync(file, "utf8");
		} catch {
			continue;
		}
		const values = parseDotenv(source);
		for (const [key, value] of Object.entries(values)) {
			if (value === "") continue;
			if (process.env[key] === undefined) process.env[key] = value;
		}
		loaded.push(file);
	}
	return loaded;
}

export function providerAuthSummary(): Array<{ provider: string; env: string; configured: boolean }> {
	const rows: Array<[string, string]> = [
		["OpenCode Zen/Go", "OPENCODE_API_KEY"],
		["Anthropic", "ANTHROPIC_API_KEY"],
		["OpenAI", "OPENAI_API_KEY"],
		["Google Gemini", "GEMINI_API_KEY"],
		["Fireworks", "FIREWORKS_API_KEY"],
		["MiniMax", "MINIMAX_API_KEY"],
	];
	return rows.map(([provider, env]) => ({ provider, env, configured: Boolean(process.env[env]?.trim()) }));
}
