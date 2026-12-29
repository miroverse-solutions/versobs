import { existsSync } from "node:fs";
import { MarkdownView, Modal, Notice, Setting, type App, type TFile } from "obsidian";
import type { ModuleContext } from "../core/module";
import { VaultPaths } from "../core/paths";
import { applyDirection, t } from "../i18n";
import { activeFileCommand, addMenuItem, isMarkdown } from "./_shared";

const PROFILE = "telegram-publish.json";

interface Preview {
	preview: string;
	channel: string;
	channel_title: string;
	custom_emoji_count: number;
	approval_key: string;
	published_folder: string | null;
	mark_published: boolean;
}

interface Receipt extends Preview {
	message_id: number;
	url: string;
	date: string;
	already_published: boolean;
}

function nearestProfile(ctx: ModuleContext, file: TFile): string | undefined {
	let folder = file.parent;
	while (folder) {
		const path = VaultPaths.join(folder.path, PROFILE);
		if (existsSync(ctx.core.paths.abs(path))) return path;
		if (folder.parent === folder) break;
		folder = folder.parent;
	}
	return existsSync(ctx.core.paths.abs(PROFILE)) ? PROFILE : undefined;
}

function confirm(app: App, preview: Preview): Promise<boolean> {
	return new Promise((resolve) => {
		class PublishModal extends Modal {
			private accepted = false;
			override onOpen(): void {
				applyDirection(this.modalEl);
				this.setTitle(t("telegram.publishConfirm"));
				this.contentEl.createEl("p", { text: t("telegram.publishDestination", { channel: preview.channel_title, ref: preview.channel, count: preview.custom_emoji_count }) });
				const text = this.contentEl.createEl("textarea", { text: preview.preview });
				text.value = preview.preview;
				text.readOnly = true;
				text.rows = 12;
				text.addClass("versobs-wide-input");
				new Setting(this.contentEl)
					.addButton((b) => b.setButtonText(t("telegram.publishSend")).setCta().onClick(() => {
						this.accepted = true;
						this.close();
					}))
					.addButton((b) => b.setButtonText(t("common.cancel")).onClick(() => this.close()));
			}
			override onClose(): void {
				this.contentEl.empty();
				resolve(this.accepted);
			}
		}
		new PublishModal(app).open();
	});
}

function dateParts(date: Date, calendar: string): string {
	const parts = new Intl.DateTimeFormat("en-US", { calendar, numberingSystem: "latn", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
	const value = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
	return [value("year"), value("month"), value("day")].join("-");
}

async function recordPublication(ctx: ModuleContext, file: TFile, receipt: Receipt): Promise<void> {
	const date = new Date(receipt.date);
	await ctx.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
		fm.telegram_id = receipt.message_id;
		fm.telegram_url = receipt.url;
		if (fm.status === "draft") fm.status = "published";
		if ("date" in fm) fm.date = dateParts(date, "gregory");
		if ("date_fa" in fm) fm.date_fa = dateParts(date, "persian");
		if ("publish_time" in fm) fm.publish_time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
		if (!("date" in fm)) fm.telegram_published_at = receipt.date;
	});
	if (receipt.published_folder) {
		const destination = VaultPaths.join(receipt.published_folder, file.name);
		if (destination === file.path) return;
		await ctx.core.paths.ensureFolder(receipt.published_folder);
		if (ctx.app.vault.getAbstractFileByPath(destination)) throw new Error(t("telegram.publishCollision", { name: destination }));
		await ctx.app.fileManager.renameFile(file, destination);
	}
}

const publishing = new Set<string>();

async function publish(ctx: ModuleContext, file: TFile): Promise<void> {
	const path = file.path;
	if (publishing.has(path)) return;
	if (ctx.app.metadataCache.getFileCache(file)?.frontmatter?.telegram_id) {
		new Notice(t("telegram.publishAlready"), 7000);
		return;
	}
	publishing.add(path);
	try {
		const view = ctx.app.workspace.getActiveViewOfType(MarkdownView);
		if (view?.file === file) await view.save();
		const profile = nearestProfile(ctx, file);
		const previewRun = await ctx.core.runTool({
			tool: "telegram.publish_note",
			title: t("telegram.publishPreview"),
			values: { note: file.path, ...(profile ? { profile } : {}) },
			hidden: ["note", "approval_key"],
			skipForm: !!profile,
			remember: false,
			retryable: false,
		});
		if (previewRun?.outcome.status !== "success") return;
		const preview = previewRun.outcome.data as unknown as Preview;
		if (!preview?.approval_key) throw new Error(t("telegram.publishNoPreview"));
		if (preview.mark_published && preview.published_folder) {
			const destination = VaultPaths.join(preview.published_folder, file.name);
			if (destination !== file.path && ctx.app.vault.getAbstractFileByPath(destination)) {
				throw new Error(t("telegram.publishCollision", { name: destination }));
			}
		}
		if (!(await confirm(ctx.app, preview))) return;
		if (view?.file === file) await view.save();
		const sent = await ctx.core.runTool({
			tool: "telegram.publish_note",
			title: t("telegram.publishSend"),
			values: { ...previewRun.values, note: file.path, approval_key: preview.approval_key },
			skipForm: true,
			remember: false,
			retryable: false,
		});
		if (sent?.outcome.status !== "success") return;
		const receipt = sent.outcome.data as unknown as Receipt;
		if (!receipt?.message_id || !receipt.url) throw new Error(t("telegram.publishNoReceipt"));
		new Notice(t("telegram.publishDone", { url: receipt.url }), 12000);
		if (receipt.mark_published) await recordPublication(ctx, file, receipt);
	} catch (error) {
		new Notice(t("telegram.publishFailed", { error: String((error as Error).message ?? error) }), 12000);
	} finally {
		publishing.delete(path);
	}
}

export function registerTelegramPublish(ctx: ModuleContext): void {
	ctx.addCommand({
		id: "publish-note",
		name: t("telegram.cmdPublishNote"),
		icon: "send",
		checkCallback: activeFileCommand(ctx.core, isMarkdown, (file) => void publish(ctx, file)),
	}, "file");
	ctx.onFileMenu((menu, file) => {
		if (isMarkdown(file)) addMenuItem(menu, t("telegram.cmdPublishNote"), "send", () => void publish(ctx, file));
	});
}
