import { TFile, type TAbstractFile } from "obsidian";
import { acceptsExtension, primaryInput } from "../bridge/schema";
import type { ModuleContext } from "../core/module";
import { t } from "../i18n";
import { addFilesMenuItem, addMenuItem, notifyOutputs } from "./_shared";

export async function audioIndex(ctx: ModuleContext, inputs: string[]): Promise<void> {
	const { core } = ctx;
	const outputs = new Set<string>();
	await core.runEach({
		tool: "audio.index",
		inputs,
		hidden: ["output"],
		formTitle: t("index.create"),
		intro: t("index.help"),
		title: (input) => t("index.title", { name: core.inputName(input) }),
		perInput: (input, values, index, folder) => {
			const ext = values.format === "txt" ? "txt" : "md";
			// A recording and its timed transcript often share a stem.
			let suffix = 1;
			let output: string;
			do {
				const number = suffix === 1 ? "" : `_${suffix}`;
				output = core.outputFor(input, (stem) => `${stem || index + 1}${number}_audio_index.${ext}`, folder);
				suffix++;
			} while (outputs.has(output.toLowerCase()));
			outputs.add(output.toLowerCase());
			return { output };
		},
		after: async (result, input, single) => {
			if (single) notifyOutputs(core, result);
			await core.finish(result, { source: core.sourceFile(input), open: single ? undefined : false });
		},
	});
}

export function registerAudioIndex(ctx: ModuleContext): void {
	const accepts = (file: TAbstractFile | null): file is TFile => {
		const spec = ctx.core.bridge.tool("audio.index");
		const input = spec && primaryInput(spec);
		return !!input && file instanceof TFile && acceptsExtension(input.schema, file.extension);
	};
	ctx.onFileMenu((menu, file) => {
		if (accepts(file)) addMenuItem(menu, t("index.create"), "list-music", () => void audioIndex(ctx, [file.path]));
	});
	ctx.onFilesMenu((menu, files) =>
		addFilesMenuItem(menu, files, accepts, (count) => t("index.many", { count }), "list-music", (list) =>
			void audioIndex(ctx, list.map((f) => f.path)),
		),
	);
	ctx.addCommand({
		id: "audio-index",
		name: t("index.create"),
		icon: "list-music",
		checkCallback: (checking) => {
			if (!ctx.core.bridge.has("audio.index")) return false;
			const file = ctx.app.workspace.getActiveFile();
			if (!checking) void audioIndex(ctx, accepts(file) ? [file.path] : []);
			return true;
		},
	}, "general");
}
