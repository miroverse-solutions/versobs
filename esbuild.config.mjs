import { builtinModules } from "node:module";
import { resolve } from "node:path";
import process from "node:process";
import esbuild from "esbuild";

const banner = `/*
Versobs — Versline tools for Obsidian. Built with esbuild; see https://github.com/miroverse-solutions/versobs
*/`;

const production = process.argv[2] === "production";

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
