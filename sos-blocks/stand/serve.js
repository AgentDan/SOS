import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = 5173;

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml"
};

function insideRoot(file) {
  const relative = path.relative(root, file);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    if (url.pathname === "/") {
      res.writeHead(302, { Location: "/stand/index.html" });
      res.end();
      return;
    }
    const pathname = decodeURIComponent(url.pathname);
    const file = path.normalize(path.join(root, pathname));
    if (!insideRoot(file)) {
      res.writeHead(403);
      res.end("forbidden");
      return;
    }
    const data = await readFile(file);
    const type = types[path.extname(file)] ?? "application/octet-stream";
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end("not found");
  }
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Порт ${port} занят. Остановите другой сервер и запустите стенд снова.`);
    process.exit(1);
  }
  throw error;
});

// Без host Node слушает IPv6 с IPv4, и localhost (::1) доходит до стенда.
server.listen(port, () => {
  console.log(`Стенд: http://localhost:${port}`);
});
