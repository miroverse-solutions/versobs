// Verslib reader configuration: stored settings win, then environment, then
// the local-development defaults. Pure and unit-testable; no Obsidian imports.
import { dirname, join, resolve } from "node:path";

export interface VerslibConfig {
	/** Path to the verslib bridge binary (empty setting = `verslib` on PATH). */
	bridgePath: string;
	/** Read-only source mount root (currently a Noor installation). */
	mountRoot: string;
	/** Directory holding the Java helpers, when derivable. */
	javaDir?: string;
}

type VerslibSettingsLike = {
	verslibBridgePath?: string;
	verslibMountRoot?: string;
};

type EnvLike = {
	VERSLIB_BRIDGE_BIN?: string;
	VERSLIB_MOUNT_ROOT?: string;
	VERSLIB_JAVA_DIR?: string;
} | undefined;

function deriveJavaDir(bridgePath: string): string | undefined {
	// <repo>/target/debug/verslib -> <repo>/java (same layout as the verslib checkout).
	const dir = dirname(bridgePath);
	const base = dirname(dir);
	if (/(^|[\\/])target[\\/](debug|release)$/.test(dir)) return join(base, "..", "java");
	return undefined;
}

export function resolveVerslibConfig(settings: VerslibSettingsLike, env: EnvLike = process.env): VerslibConfig {
	const bridgePath = settings.verslibBridgePath?.trim() || env?.VERSLIB_BRIDGE_BIN?.trim() || "verslib";
	const mountRoot = settings.verslibMountRoot?.trim() || env?.VERSLIB_MOUNT_ROOT?.trim() || "/mnt/win-c";
	const javaDir = env?.VERSLIB_JAVA_DIR?.trim() || (/[\\/]/.test(bridgePath) ? deriveJavaDir(resolve(bridgePath)) : undefined);
	return { bridgePath, mountRoot, javaDir };
}
