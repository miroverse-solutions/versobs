// The draft of telegram.notes (messages read from the notes chat and the notes proposed for them) and the edits
// the review modal makes to it. Pure functions, no Obsidian imports, unit-tested: every edit returns a new plan in
// which each message is in exactly one note or in `ignored`.

export type Role = "source" | "comment";

export interface NoteMessage {
	id: number;
	date: string;
	kind: string;
	file_name: string | null;
	text: string;
	/** The start of the text read from the message's file (pages, PDF, photo, voice). */
	preview: string;
	/** Length of all the text read from the file. */
	chars: number;
	error: string | null;
	forwarded_from: string | null;
	reply_to: number | null;
	album: string | null;
}

export interface PlanNote {
	key: string;
	title: string;
	message_ids: number[];
	roles: Record<string, Role>;
	/** Add to this existing note (path relative to the output folder, or absolute) instead of a new note. */
	append_to: string | null;
	related: string[];
	tags: string[];
}

export interface NotesPlan {
	notes: PlanNote[];
	ignored: number[];
}

export interface RecentNote {
	title: string;
	path: string;
}

export interface NotesDraft {
	id: string;
	chat_id: number;
	chat_title: string;
	created: string;
	messages: NoteMessage[];
	plan: NotesPlan;
	recent_notes: RecentNote[];
}

export const NEW_NOTE = "new";
export const IGNORE = "ignore";

function clone(plan: NotesPlan): NotesPlan {
	return {
		notes: plan.notes.map((n) => ({ ...n, message_ids: [...n.message_ids], roles: { ...n.roles }, related: [...n.related], tags: [...n.tags] })),
		ignored: [...plan.ignored],
	};
}

function byFirstMessage(a: PlanNote, b: PlanNote): number {
	return (a.message_ids[0] ?? 0) - (b.message_ids[0] ?? 0);
}

/** Drop empty notes and links to them, sort ids and notes. */
function tidy(plan: NotesPlan): NotesPlan {
	const notes = plan.notes.filter((n) => n.message_ids.length > 0);
	const keys = new Set(notes.map((n) => n.key));
	for (const note of notes) {
		note.message_ids.sort((a, b) => a - b);
		note.related = note.related.filter((k) => keys.has(k) && k !== note.key);
		for (const id of Object.keys(note.roles)) if (!note.message_ids.includes(Number(id))) delete note.roles[id];
	}
	notes.sort(byFirstMessage);
	return { notes, ignored: [...new Set(plan.ignored)].sort((a, b) => a - b) };
}

export function nextKey(plan: NotesPlan): string {
	const used = plan.notes.map((n) => parseInt(n.key.replace(/^n/, ""), 10)).filter((n) => !isNaN(n));
	return `n${Math.max(0, ...used) + 1}`;
}

export function defaultRole(message: NoteMessage | undefined): Role {
	return message?.forwarded_from ? "source" : "comment";
}

function detach(plan: NotesPlan, id: number): Role | undefined {
	plan.ignored = plan.ignored.filter((i) => i !== id);
	for (const note of plan.notes) {
		const at = note.message_ids.indexOf(id);
		if (at >= 0) {
			note.message_ids.splice(at, 1);
			const role = note.roles[String(id)];
			delete note.roles[String(id)];
			return role;
		}
	}
	return undefined;
}

function emptyNote(key: string): PlanNote {
	return { key, title: "", message_ids: [], roles: {}, append_to: null, related: [], tags: [] };
}

/** Move a message to another note (by key), to a new note of its own, or to the ignored list. */
export function moveMessage(plan: NotesPlan, id: number, target: string, message?: NoteMessage): NotesPlan {
	const next = clone(plan);
	const role = detach(next, id) ?? defaultRole(message);
	if (target === IGNORE) {
		next.ignored.push(id);
	} else {
		let note = next.notes.find((n) => n.key === target);
		if (!note || target === NEW_NOTE) {
			note = emptyNote(nextKey(next));
			next.notes.push(note);
		}
		note.message_ids.push(id);
		note.roles[String(id)] = role;
	}
	return tidy(next);
}

/** Split a note before message `id`: that message and the ones after it become a new note. */
export function splitNote(plan: NotesPlan, key: string, id: number): NotesPlan {
	const next = clone(plan);
	const note = next.notes.find((n) => n.key === key);
	if (!note) return plan;
	const ids = [...note.message_ids].sort((a, b) => a - b);
	const at = ids.indexOf(id);
	if (at <= 0) return plan;
	const part = emptyNote(nextKey(next));
	part.message_ids = ids.slice(at);
	note.message_ids = ids.slice(0, at);
	for (const mid of part.message_ids) {
		part.roles[String(mid)] = note.roles[String(mid)] ?? "comment";
		delete note.roles[String(mid)];
	}
	next.notes.push(part);
	return tidy(next);
}

/** Put the messages of note `other` into note `key` (which keeps its title and settings). */
export function mergeNotes(plan: NotesPlan, key: string, other: string): NotesPlan {
	if (key === other) return plan;
	const next = clone(plan);
	const into = next.notes.find((n) => n.key === key);
	const from = next.notes.find((n) => n.key === other);
	if (!into || !from) return plan;
	into.message_ids.push(...from.message_ids);
	Object.assign(into.roles, from.roles);
	if (!into.title.trim()) into.title = from.title;
	into.tags = [...new Set([...into.tags, ...from.tags])];
	into.related = [...new Set([...into.related, ...from.related])];
	from.message_ids = [];
	for (const note of next.notes) note.related = note.related.map((k) => (k === other ? key : k));
	return tidy(next);
}

/** The neighbour of a note in the list (-1 = previous, 1 = next), or null. */
export function neighbour(plan: NotesPlan, key: string, step: -1 | 1): string | null {
	const at = plan.notes.findIndex((n) => n.key === key);
	return at < 0 ? null : (plan.notes[at + step]?.key ?? null);
}

export function ignoreNote(plan: NotesPlan, key: string): NotesPlan {
	const next = clone(plan);
	const note = next.notes.find((n) => n.key === key);
	if (!note) return plan;
	next.ignored.push(...note.message_ids);
	note.message_ids = [];
	return tidy(next);
}

export function ignoreAll(plan: NotesPlan): NotesPlan {
	return tidy({ notes: [], ignored: [...plan.ignored, ...plan.notes.flatMap((n) => n.message_ids)] });
}

export function updateNote(plan: NotesPlan, key: string, change: Partial<Pick<PlanNote, "title" | "append_to" | "tags">>): NotesPlan {
	const next = clone(plan);
	const note = next.notes.find((n) => n.key === key);
	if (!note) return plan;
	Object.assign(note, change);
	return next;
}

export function setRole(plan: NotesPlan, key: string, id: number, role: Role): NotesPlan {
	const next = clone(plan);
	const note = next.notes.find((n) => n.key === key);
	if (!note || !note.message_ids.includes(id)) return plan;
	note.roles[String(id)] = role;
	return next;
}

/** Tags typed as "a, b #c" → ["a", "b", "c"]. */
export function parseTags(value: string): string[] {
	return [
		...new Set(
			value
				.split(/[,،\s]+/)
				.map((t) => t.replace(/^#/, "").trim())
				.filter(Boolean),
		),
	];
}

/** Whether every message of the draft is in exactly one note or ignored. */
export function isComplete(plan: NotesPlan, messages: NoteMessage[]): boolean {
	const placed = [...plan.notes.flatMap((n) => n.message_ids), ...plan.ignored];
	return placed.length === messages.length && new Set(placed).size === messages.length && messages.every((m) => placed.includes(m.id));
}

/** One line describing a message: its file name, or the first line of its text, or its kind. */
export function messageLabel(message: NoteMessage, max = 90): string {
	const line = (message.text || message.preview || "").split("\n").find((l) => l.trim()) ?? "";
	const label = message.file_name || line.trim() || message.kind;
	return label.length > max ? `${label.slice(0, max - 1)}…` : label;
}
