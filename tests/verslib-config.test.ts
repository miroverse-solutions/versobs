import { describe, expect, it } from "vitest";
import { resolveVerslibConfig } from "../src/verslib/config";

describe("resolveVerslibConfig", () => {
	it("falls back to env then PATH/default mount", () => {
		expect(resolveVerslibConfig({}, {})).toEqual({ bridgePath: "verslib", mountRoot: "/mnt/win-c", javaDir: undefined });
		expect(
			resolveVerslibConfig({}, { VERSLIB_BRIDGE_BIN: "/opt/verslib", VERSLIB_MOUNT_ROOT: "/data/noor" }),
		).toEqual({ bridgePath: "/opt/verslib", mountRoot: "/data/noor", javaDir: undefined });
	});

	it("stored settings win over env, and blank settings fall through", () => {
		const config = resolveVerslibConfig(
			{ verslibBridgePath: "/home/x/projects/verslib/target/debug/verslib", verslibMountRoot: "  " },
			{ VERSLIB_BRIDGE_BIN: "/ignored", VERSLIB_MOUNT_ROOT: "/mnt/win-c" },
		);
		expect(config.bridgePath).toBe("/home/x/projects/verslib/target/debug/verslib");
		expect(config.mountRoot).toBe("/mnt/win-c");
		expect(config.javaDir).toBe("/home/x/projects/verslib/java");
	});

	it("env javaDir wins over the derived one", () => {
		const config = resolveVerslibConfig(
			{ verslibBridgePath: "/x/target/release/verslib" },
			{ VERSLIB_JAVA_DIR: "/elsewhere/java" },
		);
		expect(config.javaDir).toBe("/elsewhere/java");
	});
});
