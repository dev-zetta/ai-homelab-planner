import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, relative, resolve } from "node:path";

const root = resolve("out");
const types = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
};

createServer(async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405).end();
    return;
  }

  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
    let file = resolve(root, "." + pathname);
    if (relative(root, file).startsWith("..")) {
      response.writeHead(404).end();
      return;
    }
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
    const info = await stat(file);
    if (!info.isFile()) {
      response.writeHead(404).end();
      return;
    }

    response.writeHead(200, {
      "Content-Type": types[extname(file)] ?? "application/octet-stream",
      "Content-Length": info.size,
    });
    if (request.method === "HEAD") response.end();
    else createReadStream(file).on("error", error => response.destroy(error)).pipe(response);
  } catch {
    response.writeHead(404).end();
  }
}).listen(3102, "127.0.0.1");
