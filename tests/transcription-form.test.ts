import { beforeEach, expect, it, vi } from "vitest";
import type { ToolSpec } from "../src/bridge/protocol";
import { openForm } from "../src/ui/schema-form-modal";

const ui = vi.hoisted(() => ({
	input: { value: "", dir: "", focus: vi.fn(), closest: () => ({ open: false }) },
	buttons: [] as (() => void)[],
	textareas: 0,
}));

vi.mock("obsidian", () => {
	class Element {
		createEl() { return new Element(); }
		addClass() {}
		empty() {}
	}
	class Modal {
		contentEl = new Element();
		modalEl = new Element();
		setTitle() {}
		open() { this.onOpen(); }
		close() { this.onClose(); }
		onOpen() {}
		onClose() {}
	}
	class Setting {
		setClass() { return this; }
		setName() { return this; }
		setDesc() { return this; }
		addTextArea(render: (field: object) => void) {
			ui.textareas++;
			render({ inputEl: ui.input, setPlaceholder: vi.fn() });
			return this;
		}
		addButton(render: (button: object) => void) {
			render({
				setButtonText() { return this; },
				setCta() { return this; },
				onClick(handler: () => void) { ui.buttons.push(handler); },
			});
			return this;
		}
	}
	return { Modal, Setting, Notice: class {}, AbstractInputSuggest: class {}, SuggestModal: class {} };
});

beforeEach(() => {
	ui.input.value = "";
	ui.input.dir = "";
	ui.input.focus.mockClear();
	ui.buttons = [];
	ui.textareas = 0;
});

function form(name: string, retryExtraBody = false) {
	const spec = { name, params: { type: "object", properties: {} } } as ToolSpec;
	return openForm({} as never, { spec, values: {}, retryExtraBody });
}

it("validates the latest text before closing and never returns JSON as tool params", async () => {
	const result = form("transcribe");
	expect(ui.textareas).toBe(1);
	expect(ui.input.dir).toBe("ltr");
	ui.input.value = '{"key":1';
	ui.buttons[0]!();
	expect(ui.input.focus).toHaveBeenCalledOnce();
	ui.input.value = '{"key":12}';
	ui.buttons[0]!();
	expect(await result).toEqual({ values: {}, extraBody: '{"key":12}' });
	expect(ui.input.value).toBe("");
});

it("discards the draft when the transcription window is cancelled", async () => {
	const result = form("transcribe");
	ui.input.value = '{"private":true}';
	ui.buttons[1]!();
	expect(await result).toBeNull();
	expect(ui.input.value).toBe("");
});

it("requires an explicit value after restart and accepts an empty object", async () => {
	const result = form("transcribe", true);
	ui.buttons[0]!();
	expect(ui.input.focus).toHaveBeenCalledOnce();
	ui.input.value = "{}";
	ui.buttons[0]!();
	expect((await result)?.extraBody).toBe("{}");
});

it("does not add a request body control to other tools", async () => {
	const result = form("audio.index");
	expect(ui.textareas).toBe(0);
	ui.buttons[0]!();
	expect((await result)?.extraBody).toBeUndefined();
});
