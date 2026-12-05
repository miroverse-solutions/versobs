import { describe, expect, it } from "vitest";
import {
	IGNORE,
	ignoreAll,
	ignoreNote,
	isComplete,
	mergeNotes,
	messageLabel,
	moveMessage,
	NEW_NOTE,
	neighbour,
	type NoteMessage,
	type NotesPlan,
	parseTags,
	setRole,
	splitNote,
	updateNote,
} from "../src/modules/telegram-notes-plan";

function message(id: number, extra: Partial<NoteMessage> = {}): NoteMessage {
	return {
		id,
		date: "2026-12-05T09:23:00+00:00",
		kind: "text",
		file_name: null,
		text: `text ${id}`,
		preview: "",
		chars: 0,
		error: null,
		forwarded_from: null,
		reply_to: null,
		album: null,
		...extra,
	};
}

const MESSAGES = [1, 2, 3, 4, 5, 6, 7].map((id) => message(id));

function plan(): NotesPlan {
	return {
		notes: [
			{ key: "n1", title: "آداب مطالعه", message_ids: [1, 2, 3, 4, 5, 6], roles: { "1": "source", "6": "comment" }, append_to: null, related: [], tags: ["مطالعه"] },
			{ key: "n2", title: "فکر", message_ids: [7], roles: { "7": "comment" }, append_to: null, related: ["n1"], tags: [] },
		],
		ignored: [],
	};
}

describe("notes plan edits", () => {
	it("moves a message to another note, a new note or the ignored list", () => {
		let p = moveMessage(plan(), 6, "n2");
		expect(p.notes.map((n) => n.message_ids)).toEqual([[1, 2, 3, 4, 5], [6, 7]]);
		expect(p.notes[1]?.roles["6"]).toBe("comment");
		p = moveMessage(p, 7, NEW_NOTE, MESSAGES[6]);
		expect(p.notes.map((n) => n.key)).toEqual(["n1", "n2", "n3"]);
		p = moveMessage(p, 3, IGNORE);
		expect(p.ignored).toEqual([3]);
		expect(isComplete(p, MESSAGES)).toBe(true);
		p = moveMessage(p, 3, "n1");
		expect(p.ignored).toEqual([]);
		expect(p.notes[0]?.message_ids).toEqual([1, 2, 3, 4, 5]);
	});

	it("drops a note left empty and links to it", () => {
		const p = moveMessage(plan(), 7, "n1");
		expect(p.notes.map((n) => n.key)).toEqual(["n1"]);
		expect(p.notes[0]?.related).toEqual([]);
	});

	it("gives a moved forwarded message the source role", () => {
		const p = moveMessage({ notes: [], ignored: [9] }, 9, NEW_NOTE, message(9, { forwarded_from: "کانال" }));
		expect(p.notes[0]?.roles["9"]).toBe("source");
	});

	it("splits a note before a message and merges it back", () => {
		let p = splitNote(plan(), "n1", 6);
		expect(p.notes.map((n) => n.message_ids)).toEqual([[1, 2, 3, 4, 5], [6], [7]]);
		expect(p.notes[1]?.title).toBe("");
		expect(p.notes[1]?.roles["6"]).toBe("comment");
		expect(splitNote(p, "n1", 1)).toBe(p); // nothing before the first message
		p = mergeNotes(p, "n1", p.notes[1]?.key ?? "");
		expect(p.notes.map((n) => n.message_ids)).toEqual([[1, 2, 3, 4, 5, 6], [7]]);
		expect(p.notes[0]?.title).toBe("آداب مطالعه");
	});

	it("merging rewires links and keeps tags", () => {
		const p = mergeNotes(plan(), "n2", "n1");
		expect(p.notes).toHaveLength(1);
		expect(p.notes[0]?.key).toBe("n2");
		expect(p.notes[0]?.tags).toEqual(["مطالعه"]);
		expect(p.notes[0]?.related).toEqual([]);
		expect(isComplete(p, MESSAGES)).toBe(true);
	});

	it("finds neighbours", () => {
		expect(neighbour(plan(), "n1", -1)).toBeNull();
		expect(neighbour(plan(), "n1", 1)).toBe("n2");
	});

	it("ignores a note or everything", () => {
		const p = ignoreNote(plan(), "n2");
		expect(p.ignored).toEqual([7]);
		expect(ignoreAll(plan())).toEqual({ notes: [], ignored: [1, 2, 3, 4, 5, 6, 7] });
	});

	it("updates titles, roles and the note to add to without touching the original", () => {
		const original = plan();
		let p = updateNote(original, "n1", { title: "تازه", append_to: "آداب مطالعه.md" });
		p = setRole(p, "n1", 6, "source");
		expect(p.notes[0]).toMatchObject({ title: "تازه", append_to: "آداب مطالعه.md" });
		expect(p.notes[0]?.roles["6"]).toBe("source");
		expect(original.notes[0]?.title).toBe("آداب مطالعه");
		expect(setRole(p, "n1", 7, "source")).toBe(p); // not in that note
	});

	it("checks completeness", () => {
		expect(isComplete(plan(), MESSAGES)).toBe(true);
		expect(isComplete(plan(), [...MESSAGES, message(8)])).toBe(false);
	});

	it("parses tags and labels messages", () => {
		expect(parseTags("#مطالعه، تاریخ  history,#تاریخ")).toEqual(["مطالعه", "تاریخ", "history"]);
		expect(messageLabel(message(1, { kind: "document", file_name: "book.pdf" }))).toBe("book.pdf");
		expect(messageLabel(message(2, { text: "\nخط اول\nخط دوم" }))).toBe("خط اول");
		expect(messageLabel(message(3, { text: "", kind: "photo" }))).toBe("photo");
	});
});
