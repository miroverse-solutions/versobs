// Versline has separate API and CLI model settings. The latter are scoped to a route.
import type { VerslineConfig } from "./bridge-service";
import type { VersobsSettings } from "./settings";

export const ROUTES = [
	{ kind: "text", key: "VERSLINE_LLM_HARNESS", vault: "textHarness" },
	{ kind: "audio", key: "VERSLINE_LLM_AUDIO_HARNESS", vault: "audioHarness" },
	{ kind: "image", key: "VERSLINE_LLM_IMAGE_HARNESS", vault: "imageHarness" },
] as const;

export function supportsRoutes(config: VerslineConfig | null): boolean {
	return !!config?.harnesses?.length && config.writable.includes(ROUTES[0].key);
}

export function resolveRouting(config: VerslineConfig | null, settings: VersobsSettings) {
	const saved = config?.values ?? {};
	const vault = settings.vaultLlm;
	const env: Record<string, string> = {};
	const apiModel = (vault && settings.llmModel) || saved.VERSLINE_LLM_MODEL;
	const enabled = supportsRoutes(config);
	if (enabled && vault && settings.llmModel) env.VERSLINE_LLM_MODEL = settings.llmModel;
	const primary = saved.VERSLINE_LLM_HARNESS || "api";
	const resolved = { text: "api", audio: "api", image: "api" };
	const models: Partial<Record<keyof typeof resolved, string>> = {};

	for (const { kind, key, vault: field } of ROUTES) {
		const override = vault && enabled && config?.writable.includes(key) && settings[field];
		if (override && config?.harnesses?.includes(override)) env[key] = override;
		const route = enabled ? env[key] || saved[key] || resolved.text : "api";
		resolved[kind] = route;
		const modelKey = key + "_MODEL";
		const model = vault && enabled && config?.writable.includes(modelKey) && settings[`${field}Model`];
		// A model saved for another CLI must not leak into a new route. Versline ignores empty env values.
		if (model) env[modelKey] = model;
		else if (enabled && vault && route !== (saved[key] || primary) && saved[modelKey]) env[modelKey] = "";
		models[kind] = (env[modelKey] ?? saved[modelKey]) || (kind !== "text" && route === resolved.text ? models.text : undefined);
	}

	return {
		env,
		label(kind: "text" | "audio", explicit?: string): string | undefined {
			const route = resolved[kind];
			const model = explicit || (route === "api" ? apiModel : models[kind]);
			if (route === "api" || (kind === "audio" && /^(telegrammessenger\/)?tinyasr$/i.test(model ?? ""))) return model;
			return `${route}/${model || "default"}`;
		},
	};
}
