"use client";

export function isTauriDesktop(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function assertExternalUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== "https:") throw new Error("Only HTTPS links may be opened externally.");
  return url;
}

export async function openExternalUrl(value: string): Promise<void> {
  const url = assertExternalUrl(value);
  if (isTauriDesktop()) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url.toString());
    return;
  }
  window.open(url.toString(), "_blank", "noopener,noreferrer");
}

export async function confirmUserAction(message: string): Promise<boolean> {
  if (!isTauriDesktop()) return window.confirm(message) === true;

  try {
    const { confirm } = await import("@tauri-apps/plugin-dialog");
    return (await confirm(message, { title: "AI Homelab Toolkit", kind: "warning" })) === true;
  } catch {
    return false;
  }
}

export async function saveTextDocument(options: {
  suggestedName: string;
  contents: string;
  mimeType: string;
  extensions: string[];
}): Promise<boolean> {
  if (isTauriDesktop()) {
    const [{ save }, { writeTextFile }] = await Promise.all([
      import("@tauri-apps/plugin-dialog"),
      import("@tauri-apps/plugin-fs"),
    ]);
    const path = await save({
      defaultPath: options.suggestedName,
      filters: [{ name: options.extensions[0]?.toUpperCase() ?? "File", extensions: options.extensions }],
    });
    if (!path) return false;
    await writeTextFile(path, options.contents);
    return true;
  }
  const url = URL.createObjectURL(new Blob([options.contents], { type: options.mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = options.suggestedName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
  return true;
}

export async function saveJsonDocument(suggestedName: string, payload: unknown): Promise<boolean> {
  return saveTextDocument({
    suggestedName,
    contents: JSON.stringify(payload, null, 2),
    mimeType: "application/json",
    extensions: ["json"],
  });
}

export async function pickTextDocument(options: {
  extensions: string[];
  maxBytes: number;
}): Promise<string | null> {
  if (isTauriDesktop()) {
    const [{ open }, { readTextFile }] = await Promise.all([
      import("@tauri-apps/plugin-dialog"),
      import("@tauri-apps/plugin-fs"),
    ]);
    const path = await open({
      multiple: false,
      directory: false,
      filters: [{ name: options.extensions[0]?.toUpperCase() ?? "File", extensions: options.extensions }],
    });
    if (!path || Array.isArray(path)) return null;
    const contents = await readTextFile(path);
    if (new Blob([contents]).size > options.maxBytes) throw new Error("The selected file is too large.");
    return contents;
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = options.extensions.map(extension => `.${extension}`).join(",");
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) { resolve(null); return; }
      if (file.size > options.maxBytes) { reject(new Error("The selected file is too large.")); return; }
      resolve(await file.text());
    }, { once: true });
    input.click();
  });
}
