// Version checks against the installed Versline (no Obsidian imports, unit-tested).

export function compareVersions(a: string, b: string): number {
	const parse = (v: string) => v.replace(/^v/i, "").split(".").map((p) => parseInt(p, 10) || 0);
	const x = parse(a);
	const y = parse(b);
	for (let i = 0; i < Math.max(x.length, y.length); i++) {
		const diff = (x[i] ?? 0) - (y[i] ?? 0);
		if (diff) return diff;
	}
	return 0;
}

/** The first Versline that converts Ogg audio to mp3 before sending it to the AI provider. */
export const OGG_VERSLINE = "1.11.2";

/** Whether any of these files is Ogg audio the installed Versline is too old for (links are not checked). */
export function oggNeedsUpdate(inputs: string[], version: string, hasAudioIndex = false): boolean {
	const ogg = inputs.some((i) => !/^https?:\/\//i.test(i) && /\.(ogg|opus)$/i.test(i));
	// The newer bridge with audio.index can report a lower version than 1.11.2.
	return ogg && !hasAudioIndex && compareVersions(version, OGG_VERSLINE) < 0;
}
