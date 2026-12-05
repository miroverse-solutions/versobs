// Review of the notes proposed by telegram.notes before they are written: one card per note with its messages.
// A message can be moved to another note, a new note or the ignored list; a note can be split before any of its
// messages, merged with its neighbour, retitled, tagged, or added to an existing note instead of a new one.
import { type App, FuzzySuggestModal, type IconName, Modal, setIcon } from "obsidian";
import { applyDirection, formatNumber, getLang, t } from "../i18n";
import {
	IGNORE,
	ignoreAll,
	ignoreNote,
	mergeNotes,
	messageLabel,
	moveMessage,
	NEW_NOTE,
	neighbour,
	type NoteMessage,
	type NotesDraft,
	type NotesPlan,
	type PlanNote,
	parseTags,
	setRole,
	splitNote,
	updateNote,
} from "../modules/telegram-notes-plan";

export type ReviewChoice = { action: "write"; plan: NotesPlan } | { action: "later" } | { action: "discard" };

const KIND_ICONS: Record<string, IconName> = {
	text: "type",
	photo: "image",
	document: "file-text",
	voice: "mic",
	video_note: "video",
	audio: "music",
	video: "video",
};

interface AppendTarget {
	label: string;
	value: string;
	hint: string;
}

class AppendPicker extends FuzzySuggestModal<AppendTarget> {
	constructor(
		app: App,
		private items: AppendTarget[],
		private onPick: (target: AppendTarget) => void,
	) {
		super(app);
		applyDirection(this.modalEl);
		this.setPlaceholder(t("notesReview.appendPlaceholder"));
	}

	getItems(): AppendTarget[] {
		return this.items;
	}

	getItemText(item: AppendTarget): string {
		return `${item.label}  ${item.hint}`;
	}

	onChooseItem(item: AppendTarget): void {
		this.onPick(item);
	}
}

function noteName(path: string): string {
	return (path.split(/[\\/]/).pop() ?? path).replace(/\.md$/i, "");
}

function timeOf(iso: string): string {
	const date = new Date(iso);
	if (isNaN(date.getTime())) return "";
	return date.toLocaleTimeString(getLang() === "fa" ? "fa-IR" : "en-GB", { hour: "2-digit", minute: "2-digit" });
}

export class NotesReviewModal extends Modal {
	private plan: NotesPlan;
	private readonly byId: Map<number, NoteMessage>;
	private readonly expanded = new Set<number>();
	private chosen = false;
	private confirmDiscard = false;
	private listEl!: HTMLElement;
	private footerEl!: HTMLElement;

	constructor(
		app: App,
		private draft: NotesDraft,
		/** Absolute path of a vault path (what Versline needs to add to a note outside the output folder). */
		private toAbsolute: (vaultPath: string) => string,
		private resolve: (choice: ReviewChoice) => void,
	) {
		super(app);
		this.plan = draft.plan;
		this.byId = new Map(draft.messages.map((m) => [m.id, m]));
	}

	override onOpen(): void {
		applyDirection(this.modalEl);
		this.modalEl.addClass("versobs-notes-review");
		this.setTitle(t("notesReview.title", { chat: this.draft.chat_title }));
		this.contentEl.createEl("p", { text: t("notesReview.intro"), cls: "versobs-muted versobs-small" });
		this.listEl = this.contentEl.createDiv({ cls: "versobs-notes-list" });
		this.footerEl = this.contentEl.createDiv({ cls: "versobs-notes-footer" });
		this.scope.register(["Mod"], "Enter", () => {
			this.finish({ action: "write", plan: this.plan });
			return false;
		});
		this.render();
	}

	override onClose(): void {
		this.contentEl.empty();
		if (!this.chosen) this.resolve({ action: "later" });
	}

	private finish(choice: ReviewChoice): void {
		this.chosen = true;
		this.resolve(choice);
		this.close();
	}

	private update(plan: NotesPlan): void {
		this.plan = plan;
		this.confirmDiscard = false;
		this.render();
	}

	private render(): void {
		const scroll = this.listEl.scrollTop;
		this.listEl.empty();
		this.plan.notes.forEach((note, index) => this.renderCard(note, index));
		this.renderIgnored();
		this.renderFooter();
		this.listEl.scrollTop = scroll;
	}

	private iconButton(parent: HTMLElement, icon: IconName, label: string, onClick: () => void, disabled = false): void {
		const button = parent.createEl("button", { cls: "clickable-icon versobs-icon-button", attr: { "aria-label": label } });
		setIcon(button, icon);
		button.disabled = disabled;
		button.addEventListener("click", (evt) => {
			evt.stopPropagation();
			onClick();
		});
	}

	private renderCard(note: PlanNote, index: number): void {
		const card = this.listEl.createDiv({ cls: "versobs-note-card" });
		const head = card.createDiv({ cls: "versobs-note-head" });
		head.createSpan({ cls: "versobs-note-num", text: formatNumber(index + 1) });
		const title = head.createEl("input", {
			type: "text",
			cls: "versobs-note-title",
			attr: { dir: "auto", placeholder: t("notesReview.autoTitle"), "aria-label": t("notesReview.titleLabel") },
		});
		title.value = note.title;
		title.addEventListener("input", () => {
			this.plan = updateNote(this.plan, note.key, { title: title.value });
		});
		const actions = head.createDiv({ cls: "versobs-note-actions" });
		const prev = neighbour(this.plan, note.key, -1);
		const next = neighbour(this.plan, note.key, 1);
		this.iconButton(actions, "arrow-up-to-line", t("notesReview.mergeUp"), () => prev && this.update(mergeNotes(this.plan, prev, note.key)), !prev);
		this.iconButton(actions, "arrow-down-to-line", t("notesReview.mergeDown"), () => next && this.update(mergeNotes(this.plan, note.key, next)), !next);
		this.iconButton(actions, "trash-2", t("notesReview.ignoreNote"), () => this.update(ignoreNote(this.plan, note.key)));

		const meta = card.createDiv({ cls: "versobs-note-meta" });
		if (note.append_to) {
			const chip = meta.createSpan({ cls: "versobs-chip versobs-note-append" });
			setIcon(chip.createSpan(), "file-plus");
			chip.createSpan({ text: t("notesReview.appendTo", { note: noteName(note.append_to) }) });
			const clear = chip.createEl("button", { cls: "clickable-icon", attr: { "aria-label": t("notesReview.appendClear") } });
			setIcon(clear, "x");
			clear.addEventListener("click", () => this.update(updateNote(this.plan, note.key, { append_to: null })));
		} else {
			const add = meta.createEl("button", { cls: "versobs-note-append-btn", text: t("notesReview.appendButton") });
			add.addEventListener("click", () => this.pickAppend(note));
		}
		const tags = meta.createEl("input", {
			type: "text",
			cls: "versobs-note-tags",
			attr: { dir: "auto", placeholder: t("notesReview.tags"), "aria-label": t("notesReview.tags") },
		});
		tags.value = note.tags.map((tag) => `#${tag}`).join(" ");
		tags.addEventListener("change", () => {
			this.plan = updateNote(this.plan, note.key, { tags: parseTags(tags.value) });
		});

		const list = card.createDiv({ cls: "versobs-note-messages" });
		note.message_ids.forEach((id, at) => {
			if (at > 0) {
				const split = list.createDiv({ cls: "versobs-note-split" });
				const button = split.createEl("button", { cls: "clickable-icon", attr: { "aria-label": t("notesReview.splitHere") } });
				setIcon(button, "scissors");
				button.createSpan({ text: t("notesReview.splitHere") });
				button.addEventListener("click", () => this.update(splitNote(this.plan, note.key, id)));
			}
			this.renderMessage(list, id, note);
		});
	}

	private renderMessage(parent: HTMLElement, id: number, note: PlanNote | null): void {
		const message = this.byId.get(id);
		if (!message) return;
		const row = parent.createDiv({ cls: "versobs-msg" });
		const line = row.createDiv({ cls: "versobs-msg-line" });
		line.createSpan({ cls: "versobs-msg-time versobs-muted versobs-small", text: timeOf(message.date) });
		setIcon(line.createSpan({ cls: "versobs-msg-kind" }), KIND_ICONS[message.kind] ?? "file");
		const label = line.createSpan({ cls: "versobs-msg-label", text: messageLabel(message), attr: { dir: "auto", tabindex: "0", role: "button" } });
		if (message.error) label.addClass("versobs-msg-error");
		if (message.reply_to) setIcon(line.createSpan({ cls: "versobs-msg-reply", attr: { "aria-label": t("notesReview.reply") } }), "reply");
		const toggle = () => {
			if (this.expanded.has(id)) this.expanded.delete(id);
			else this.expanded.add(id);
			this.render();
		};
		label.addEventListener("click", toggle);
		label.addEventListener("keydown", (evt) => {
			if (evt.key === "Enter" || evt.key === " ") {
				evt.preventDefault();
				toggle();
			}
		});

		if (note) {
			const role = note.roles[String(id)] ?? "comment";
			const roleButton = line.createEl("button", {
				cls: `versobs-msg-role versobs-msg-role-${role}`,
				text: t(role === "source" ? "notesReview.source" : "notesReview.comment"),
				attr: { "aria-label": t("notesReview.roleHelp") },
			});
			roleButton.addEventListener("click", () => this.update(setRole(this.plan, note.key, id, role === "source" ? "comment" : "source")));
		}

		const select = line.createEl("select", { cls: "dropdown versobs-msg-move", attr: { "aria-label": t("notesReview.moveTo") } });
		if (!note) select.createEl("option", { value: "", text: t("notesReview.restore") });
		this.plan.notes.forEach((other, index) => {
			const text = `${formatNumber(index + 1)}. ${other.title.trim() || t("notesReview.autoTitle")}`;
			select.createEl("option", { value: other.key, text: text.length > 40 ? `${text.slice(0, 39)}…` : text });
		});
		select.createEl("option", { value: NEW_NOTE, text: t("notesReview.newNote") });
		if (note) select.createEl("option", { value: IGNORE, text: t("notesReview.ignore") });
		select.value = note?.key ?? "";
		select.addEventListener("change", () => {
			if (select.value && select.value !== note?.key) this.update(moveMessage(this.plan, id, select.value, message));
		});

		if (this.expanded.has(id)) {
			const body = row.createDiv({ cls: "versobs-msg-body", attr: { dir: "auto" } });
			if (message.forwarded_from) body.createDiv({ cls: "versobs-muted versobs-small", text: t("notesReview.forwarded", { from: message.forwarded_from }) });
			if (message.text) body.createDiv({ cls: "versobs-msg-text", text: message.text });
			if (message.preview) {
				const preview = body.createDiv({ cls: "versobs-msg-text versobs-msg-file" });
				preview.setText(message.preview + (message.chars > message.preview.length ? " …" : ""));
				if (message.chars > message.preview.length) {
					body.createDiv({ cls: "versobs-muted versobs-small", text: t("notesReview.moreChars", { count: formatNumber(message.chars) }) });
				}
			}
			if (message.error) body.createDiv({ cls: "versobs-msg-error", text: t("notesReview.unread", { error: message.error }) });
		}
	}

	private renderIgnored(): void {
		if (!this.plan.ignored.length) return;
		const details = this.listEl.createEl("details", { cls: "versobs-notes-ignored" });
		details.createEl("summary", { text: t("notesReview.ignored", { count: formatNumber(this.plan.ignored.length) }) });
		for (const id of this.plan.ignored) this.renderMessage(details, id, null);
	}

	private renderFooter(): void {
		this.footerEl.empty();
		const notes = this.plan.notes.length;
		const appended = this.plan.notes.filter((n) => n.append_to).length;
		this.footerEl.createSpan({
			cls: "versobs-muted versobs-small versobs-notes-count",
			text: t("notesReview.summary", {
				notes: formatNumber(notes - appended),
				appended: formatNumber(appended),
				ignored: formatNumber(this.plan.ignored.length),
			}),
		});
		const buttons = this.footerEl.createDiv({ cls: "versobs-notes-buttons" });
		const discard = buttons.createEl("button", {
			cls: this.confirmDiscard ? "mod-warning" : "",
			text: t(this.confirmDiscard ? "notesReview.discardConfirm" : "notesReview.discard"),
		});
		discard.addEventListener("click", () => {
			if (this.confirmDiscard) this.finish({ action: "discard" });
			else {
				this.confirmDiscard = true;
				this.renderFooter();
			}
		});
		const later = buttons.createEl("button", { text: t("notesReview.later") });
		later.addEventListener("click", () => this.finish({ action: "later" }));
		const write = buttons.createEl("button", {
			cls: "mod-cta",
			text: notes ? t("notesReview.write", { count: formatNumber(notes) }) : t("notesReview.markHandled"),
		});
		write.addEventListener("click", () => this.finish({ action: "write", plan: notes ? this.plan : ignoreAll(this.plan) }));
	}

	private pickAppend(note: PlanNote): void {
		const recent: AppendTarget[] = this.draft.recent_notes.map((n) => ({ label: n.title, value: n.path, hint: t("notesReview.recent") }));
		const known = new Set(recent.map((r) => r.label));
		const vault: AppendTarget[] = this.app.vault
			.getMarkdownFiles()
			.filter((f) => !known.has(f.basename))
			.sort((a, b) => b.stat.mtime - a.stat.mtime)
			.map((f) => ({ label: f.basename, value: this.toAbsolute(f.path), hint: f.parent?.path && f.parent.path !== "/" ? f.parent.path : "" }));
		new AppendPicker(this.app, [...recent, ...vault], (target) => {
			const change: Partial<PlanNote> = { append_to: target.value };
			if (!note.title.trim()) change.title = target.label;
			this.update(updateNote(this.plan, note.key, change));
		}).open();
	}
}
