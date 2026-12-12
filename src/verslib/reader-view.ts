// Experimental Verslib reader: mounts the shared @verslib/reader-ui views in
// an Obsidian ItemView. This plugin host owns the stdio transport (it runs in
// Obsidian's Electron main-capable plugin context on desktop only); the Vue
// components know nothing about Obsidian, and no Noor data/JARs enter the vault.
import { ItemView, Notice, type IconName, type WorkspaceLeaf } from "obsidian";
import { createApp, h, ref, type App } from "vue";
import { VerslibClient, type BridgeError } from "@verslib/client";
import { ReaderView, errorMessage } from "@verslib/reader-ui";
import { StdioTransport } from "@verslib/node-transport";
import { getLang, t } from "../i18n";
import type { VersobsSettings } from "../core/settings";
import { resolveVerslibConfig } from "./config";

export const VERSLIB_VIEW = "verslib-reader";

export class VerslibReaderView extends ItemView {
	private vueApp: App | null = null;
	private client: VerslibClient | null = null;
	private transport: StdioTransport | null = null;
	private closed = false;

	constructor(
		leaf: WorkspaceLeaf,
		private getSettings: () => VersobsSettings,
	) {
		super(leaf);
	}

	getViewType(): string {
		return VERSLIB_VIEW;
	}

	getDisplayText(): string {
		return t("verslib.title");
	}

	override getIcon(): IconName {
		return "book-open";
	}

	override async onOpen(): Promise<void> {
		const root = this.contentEl;
		root.empty();

		const mountEl = root.createDiv({ cls: "verslib-obsidian-mount" });
		const locale = getLang() === "en" ? "en-US" : "fa-IR";
		const failure = ref<BridgeError | null>(null);
		const sourceInstanceId = ref<string | null>(null);
		const showFailure = (error: BridgeError) => {
			failure.value = error;
			new Notice(errorMessage(locale, error), 8000);
		};

		const config = resolveVerslibConfig(this.getSettings());
		this.transport = new StdioTransport({
			command: config.bridgePath,
			args: ["bridge"],
			env: { VERSLIB_JAVA_DIR: config.javaDir },
		});
		this.client = new VerslibClient(this.transport);
		const client = this.client;

		this.vueApp = createApp({
			setup() {
				return () => {
					if (failure.value) {
						return h("div", { class: "verslib-view", lang: locale, dir: locale === "fa-IR" ? "rtl" : "ltr" }, [
							h("div", { class: "verslib-error", role: "alert" }, errorMessage(locale, failure.value)),
						]);
					}
					return sourceInstanceId.value
						? h(ReaderView, { client, sourceInstanceId: sourceInstanceId.value, locale, theme: "dark" })
						: h("div", { class: "verslib-view", lang: locale, dir: locale === "fa-IR" ? "rtl" : "ltr" }, "…");
				};
			},
		});
		this.vueApp.mount(mountEl);

		try {
			const hello = await client.hello();
			if (this.closed) return;
			if (!hello.ok) { showFailure(hello.error); return; }
			const opened = await client.open({ kind: "noor-jamiahadith4", mountRoot: config.mountRoot });
			if (this.closed) return;
			if (!opened.ok) { showFailure(opened.error); return; }
			sourceInstanceId.value = opened.value.identity.instanceId;
		} catch (err) {
			if (this.closed) return;
			const error = err as BridgeError;
			showFailure(typeof error?.code === "string" ? error : { code: "INTERNAL", message: "verslib reader failed to start" });
		}
	}

	override async onClose(): Promise<void> {
		this.closed = true;
		this.vueApp?.unmount();
		this.vueApp = null;
		this.client?.close();
		this.client = null;
		// Awaited: closing the view (or its popout window) kills the bridge child.
		await this.transport?.close();
		this.transport = null;
		this.contentEl.empty();
	}
}
