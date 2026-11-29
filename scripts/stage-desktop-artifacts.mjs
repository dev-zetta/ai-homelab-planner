import { copyFile, mkdir, readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";

const target = process.argv[2];
const extensions = {
  "x86_64-unknown-linux-gnu": [".deb", ".AppImage"],
  "x86_64-pc-windows-msvc": [".exe"],
  "aarch64-apple-darwin": [".dmg"],
  "x86_64-apple-darwin": [".dmg"],
}[target];
if (!extensions) throw new Error("A supported Rust distribution target is required.");

const { version } = JSON.parse(await readFile("package.json", "utf8"));
const tauri = JSON.parse(await readFile("src-tauri/tauri.conf.json", "utf8"));
if (tauri.version !== version) throw new Error("The Tauri installer version must match package.json.");
const bundle = join("src-tauri", "target", target, "release", "bundle");
const files = await readdir(bundle, { recursive: true, withFileTypes: true });
const artifacts = extensions.map(extension => {
  const matches = files.filter(file => file.isFile() && extname(file.name) === extension);
  if (matches.length !== 1) throw new Error(`Expected one ${extension} for ${target}, found ${matches.length}.`);
  return { file: matches[0], extension };
});
await mkdir("desktop-artifacts", { recursive: true });
await Promise.all(artifacts.map(({ file, extension }) =>
  copyFile(join(file.parentPath, file.name), join("desktop-artifacts", `ai-homelab-toolkit-${version}-${target}${extension}`)),
));
