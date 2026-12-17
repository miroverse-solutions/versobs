import { builtinModules } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import esbuild from "esbuild";

const banner = `/*
Versobs — Versline tools for Obsidian. Built with esbuild; see https://github.com/miroverse-solutions/versobs
*/`;

const production = process.argv[2] === "production";
const fontLicenseDir = resolve("../verslib/packages/verslib-reader-ui/licenses");
const fontLicenses = ["Vazirmatn-OFL.txt", "Noto-Naskh-Arabic-OFL.txt"]
	.map((name) => readFileSync(resolve(fontLicenseDir, name), "utf8"))
	.join("\n\n");

const context = await esbuild.context({
	banner: { js: banner },
	entryPoints: ["src/main.ts"],
	bundle: true,
	// Local file: dependencies resolve from the Verslib checkout. Force one Vue
	// runtime so refs in ReaderView update the Obsidian-mounted app.
	alias: { vue: resolve("node_modules/vue/dist/vue.runtime.esm-bundler.js") },
	external: [
		"obsidian",
		"electron",
		"@codemirror/autocomplete",
		"@codemirror/collab",
		"@codemirror/commands",
		"@codemirror/language",
		"@codemirror/lint",
		"@codemirror/search",
		"@codemirror/state",
		"@codemirror/view",
		"@lezer/common",
		"@lezer/highlight",
		"@lezer/lr",
		...builtinModules,
		...builtinModules.map((m) => `node:${m}`),
	],
	format: "cjs",
	target: "es2022",
	platform: "node",
	logLevel: "info",
	sourcemap: production ? false : "inline",
	treeShaking: true,
	minify: production,
	outfile: "main.js",
});

// Obsidian loads styles.css in the main window and popouts. Build it from the
// plugin stylesheet and Verslib's scoped reader stylesheet.
const cssContext = await esbuild.context({
	entryPoints: ["src/plugin.css"],
	bundle: true,
	banner: { css: `/*!\n${fontLicenses}\n*/` },
	// Keep the open-licensed reader fonts inside the stylesheet Obsidian also
	// loads in popout windows; no separate vault assets are required.
	loader: { ".woff2": "dataurl" },
	outfile: "styles.css",
	logLevel: "info",
});

if (production) {
	await context.rebuild();
	await cssContext.rebuild();
	await context.dispose();
	await cssContext.dispose();
} else {
	await context.watch();
	await cssContext.watch();
}
