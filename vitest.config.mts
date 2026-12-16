import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { defineConfig } from "vitest/config";

// Local, git-ignored settings, such as those of the integration test (README, "Tests").
const localEnvFile = ".env.local";
const localEnv = existsSync(localEnvFile) ? parseEnv(readFileSync(localEnvFile, "utf8")) : {};

export default defineConfig({
    test: {
        environment: "jsdom",
        env: localEnv,
        include: ["src/**/*.spec.{ts,tsx}"],
        setupFiles: ["./src/tests/setup.ts"],
    },
});
