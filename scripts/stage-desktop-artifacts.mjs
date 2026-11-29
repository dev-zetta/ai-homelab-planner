import { copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { extname, join } from "node:path";

const target = process.argv[2];
const targets = {
  "x86_64-unknown-linux-gnu": [".deb", ".AppImage"],
  "x86_64-pc-windows-msvc": [".exe"],
  "aarch64-apple-darwin": [".dmg"],
  "x86_64-apple-darwin": [".dmg"],
};
const extensions = Object.hasOwn(targets, target) ? targets[target] : undefined;
if (target !== "--collect" && !extensions) throw new Error("A supported Rust distribution target is required.");

const { version } = JSON.parse(await readFile("package.json", "utf8"));
const tauri = JSON.parse(await readFile("src-tauri/tauri.conf.json", "utf8"));
if (tauri.version !== version) throw new Error("The Tauri installer version must match package.json.");
const output = "desktop-artifacts";
const assetName = (platform, extension) => `ai-homelab-toolkit-${version}-${platform}${extension}`;

async function requireEntries(path, expected, isDirectory = false) {
  const entries = await readdir(path, { withFileTypes: true });
  const invalid = entries.some(entry =>
    !expected.includes(entry.name) || !(isDirectory ? entry.isDirectory() : entry.isFile()),
  );
  if (entries.length !== expected.length || invalid) {
    throw new Error(`Invalid contents of ${path}. Expected ${expected.join(", ")}. Received ${entries.map(entry => entry.name).join(", ")}.`);
  }
}

async function collectInstallers() {
  const download = "downloaded-installers";
  const platforms = Object.entries(targets).map(([platform, types]) => ({
    directory: `ai-homelab-planner-${platform}`,
    names: types.map(extension => assetName(platform, extension)),
  }));
  await requireEntries(download, platforms.map(platform => platform.directory), true);
  for (const { directory, names } of platforms) {
    const source = join(download, directory);
    await requireEntries(source, names);
    for (const name of names) {
      if ((await stat(join(source, name))).size === 0) throw new Error(`Installer ${name} is empty.`);
    }
  }

  const staging = await mkdtemp("desktop-artifacts-");
  try {
    for (const { directory, names } of platforms) {
      for (const name of names) {
        await copyFile(join(download, directory, name), join(staging, name));
      }
    }
    await rename(staging, output);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

if (target === "--collect") {
  await collectInstallers();
} else {
  const bundle = join("src-tauri", "target", target, "release", "bundle");
  const files = await readdir(bundle, { recursive: true, withFileTypes: true });
  const artifacts = extensions.map(extension => {
    const matches = files.filter(file => file.isFile() && extname(file.name) === extension);
    if (matches.length !== 1) throw new Error(`Expected one ${extension} for ${target}, found ${matches.length}.`);
    return { file: matches[0], extension };
  });
  await mkdir(output, { recursive: true });
  await Promise.all(artifacts.map(({ file, extension }) =>
    copyFile(join(file.parentPath, file.name), join(output, assetName(target, extension))),
  ));
}
