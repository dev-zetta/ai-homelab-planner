import { existsSync } from "node:fs";
import { delimiter } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "@tauri-apps/cli";

const args = process.argv.slice(2);
if (process.platform === "linux" && existsSync("/usr/bin/dpkg-query")) {
  const packageTools = fileURLToPath(new URL("./appimage-tools/", import.meta.url));
  process.env.PATH = [packageTools, process.env.PATH].filter(Boolean).join(delimiter);

  const commonLicenses = "/usr/share/common-licenses";
  if (existsSync(commonLicenses)) {
    args.unshift("--config", JSON.stringify({
      bundle: { linux: { appimage: { files: { [commonLicenses]: commonLicenses } } } },
    }));
  }
}

try {
  await run(["build", ...args], "npm run desktop:build");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
