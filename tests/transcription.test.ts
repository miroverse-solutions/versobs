import { describe, expect, it, vi } from "vitest";
import { addCost, type ToolSpec } from "../src/bridge/protocol";
import { parseExtraBody } from "../src/bridge/schema";
import type { BridgeService, VerslineConfig } from "../src/core/bridge-service";
import { ROUTES, resolveRouting } from "../src/core/routing";
import { migrateSettings } from "../src/core/settings";
import { Versobs } from "../src/core/versobs";
import type { JobSpec } from "../src/jobs/job-manager";
import { isIndexOutput, warningText } from "../src/jobs/warnings";
import { audioIndex } from "../src/modules/audio-index";
import type { ModuleContext } from "../src/core/module";
import { openForm } from "../src/ui/schema-form-modal";

vi.mock("obsidian", () => ({
	Events: class {}, Notice: class {}, TFile: class {}, FileSystemAdapter: class {}, normalizePath: (s: string) => s,
}));
vi.mock("../src/ui/schema-form-modal", () => ({ openForm: vi.fn(), OUTPUT_FOLDER_KEY: "__folder" }));
vi.mock("../src/ui/setup-modal", () => ({}));

describe("per-run JSON", () => {
	it("distinguishes inheritance, replacement and clearing without rounding numbers", () => {
		expect(parseExtraBody("  ")).toBeUndefined();
		expect(parseExtraBody(" {} ")).toBe("{}");
		const raw = '{"seed":9007199254740993,"nested":{"fields":[false,null,"متن"]}}';
		expect(parseExtraBody(raw)).toBe(raw);
	});
	it.each(["null", "true", "12", '"text"', "[]", "{", '{"a":1,}'])("rejects %s", (raw) => {
		expect(() => parseExtraBody(raw)).toThrow();
	});
});

const config: VerslineConfig = {
	path: "", providers: [], default_models: {}, secrets_set: [],
	harnesses: ["api", "codex", "claude", "antigravity"],
	writable: ROUTES.flatMap(({ key }) => [key, key + "_MODEL"]),
	values: {
		VERSLINE_LLM_HARNESS: "codex", VERSLINE_LLM_HARNESS_MODEL: "code",
		VERSLINE_LLM_AUDIO_HARNESS: "api", VERSLINE_LLM_MODEL: "speech",
	},
};

describe("CLI routing", () => {
	it("inherits global routes without writing any overrides", () => {
		const r = resolveRouting(config, migrateSettings({ textHarness: "claude" }));
		expect(r.env).toEqual({});
		expect(r.label("text")).toEqual("codex/code");
		expect(r.label("audio")).toEqual("speech");
	});
	it("separates API and CLI models and clears stale models after a route change", () => {
		const r = resolveRouting(config, migrateSettings({
			vaultLlm: true, llmModel: "api-only", textHarness: "claude", audioHarness: "antigravity",
			audioHarnessModel: "audio", imageHarness: "api",
		}));
		expect(r.env).toMatchObject({
			VERSLINE_LLM_MODEL: "api-only", VERSLINE_LLM_HARNESS: "claude", VERSLINE_LLM_HARNESS_MODEL: "",
			VERSLINE_LLM_AUDIO_HARNESS: "antigravity", VERSLINE_LLM_AUDIO_HARNESS_MODEL: "audio",
			VERSLINE_LLM_IMAGE_HARNESS: "api",
		});
		expect(r.label("text")).toBe("claude/default");
		expect(r.label("audio")).toBe("antigravity/audio");
		expect(r.label("audio", "tinyasr")).toBe("tinyasr");
		expect(r.label("text", "index")).toBe("claude/index");
	});
	it("keeps legacy bridges free of route overrides", () => {
		const r = resolveRouting({ ...config, harnesses: undefined }, migrateSettings({ vaultLlm: true, textHarness: "codex" }));
		expect(r.env).toEqual({});
		expect(r.label("text")).toBe("speech");
	});
	it("preserves unknown CLI charges separately from API costs across attempts", () => {
		const cost = { input_tokens: 1, output_tokens: 3, cached_tokens: 0, usd: null, irt: null, error: null };
		expect(addCost({ ...cost, harnesses: ["codex"] }, { ...cost, usd: 1, harnesses: ["codex", "claude"] }))
			.toMatchObject({ input_tokens: 2, usd: 1, harnesses: ["codex", "claude"], harness_cost: null });
	});
});

function harness(tool: string) {
	const spec: ToolSpec = {
		name: tool, category: "media", title: { en: tool, fa: tool }, description: { en: "", fa: "" },
		needs_llm: true, interactive: false, hidden: false, tags: [],
		params: { type: "object", properties: {
		inputs: { type: "array", "x-widget": "files" }, output: { type: "string", "x-widget": "output-file" },
		model: { type: "string" }, timestamp_model: { type: "string" }, languages: { type: "string" },
		audio_index: { type: "boolean" }, index_prompt_file: { type: "string", "x-widget": "file" },
		format: { type: "string" },
	} } };
	const bridge = { ready: async () => true, tool: () => spec } as unknown as BridgeService;
	const settings = migrateSettings({ outputPlacement: "folder", outputFolder: "Out" });
	const app = { vault: { getFileByPath: () => null, getAbstractFileByPath: () => null }, workspace: { getActiveFile: () => null } };
	const plugin = { settings, saveSettings: async () => undefined };
	const sent: JobSpec[] = [];
	const jobs = { submit: (job: JobSpec) => {
		sent.push(job);
		return { job, done: Promise.resolve({ status: "cancelled" }) };
	} };
	const core = new Versobs(app as never, plugin as never, bridge, jobs as never);
	vi.spyOn(core.paths, "abs").mockImplementation((name) => "/vault/" + name);
	vi.spyOn(core.paths, "ensureFolder").mockResolvedValue();
	return { core, settings, sent };
}

describe("audio forms", () => {
	it("keeps a single run override out of params and remembered options", async () => {
		const { core, settings, sent } = harness("transcribe");
		vi.mocked(openForm).mockResolvedValueOnce({ values: { model: "tinyasr", languages: "fa,en" }, extraBody: '{"test":42}' });
		await core.runTool({ tool: "transcribe", hidden: ["inputs"], values: { inputs: ["a.ogg"] } });
		expect(sent[0]?.params).toEqual({ model: "tinyasr", languages: "fa,en", inputs: ["/vault/a.ogg"] });
		expect(sent[0]?.extraBody).toBe('{"test":42}');
		expect(settings.lastParams.transcribe).toEqual({ model: "tinyasr", languages: "fa,en" });
	});
	it("forwards the same override and expanded prompt file to each item, never the next run", async () => {
		const { core, sent } = harness("transcribe");
		const inputs = ["a.mp3", "https://example.com/b.mp3"];
		vi.mocked(openForm).mockResolvedValueOnce({
			values: { inputs, timestamp_model: "tinyasr", audio_index: true, index_prompt_file: "index.txt" }, extraBody: "{}",
		}).mockResolvedValueOnce({ values: { inputs: ["c.opus"] } });
		await core.runEach({ tool: "transcribe", inputs, title: String, perInput: () => ({}) });
		await core.runTool({ tool: "transcribe" });
		expect(sent.map((job) => job.extraBody)).toEqual(["{}", "{}", undefined]);
		expect(sent[1]?.params).toEqual({ inputs: [inputs[1]], timestamp_model: "tinyasr", audio_index: true, index_prompt_file: "/vault/index.txt" });
	});
	it.each(["txt", "md"])("uses the selected %s extension and unique names for paired inputs", async (format) => {
		const { core, sent } = harness("audio.index");
		const inputs = ["talk.wav", "talk.srt"];
		vi.mocked(openForm).mockResolvedValueOnce({ values: { inputs, format } });
		await audioIndex({ core } as ModuleContext, inputs);
		expect(sent.map((job) => job.params.output)).toEqual([
			`/vault/Out/talk_audio_index.${format}`, `/vault/Out/talk_2_audio_index.${format}`,
		]);
	});
	it("distinguishes approximate indexes from transcripts", () => {
		expect(isIndexOutput("transcribe", "notes/a_audio_index.md")).toBe(true);
		expect(isIndexOutput("transcribe", "notes/a.md")).toBe(false);
		expect(warningText({ kind: "approximate", message: "" })).toContain("estimates");
	});
});
