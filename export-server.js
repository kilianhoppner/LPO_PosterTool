const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const ROOT = __dirname;
const SVG_DIR = path.join(ROOT, "svgs");
const PORT = Number(process.env.PORT || 8123);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".mp3": "audio/mpeg",
  ".woff": "font/woff",
  ".otf": "font/otf",
  ".ttf": "font/ttf",
  ".json": "application/json; charset=utf-8"
};

function send(res, status, body, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type });
  res.end(body);
}

function safeJoin(root, pathname) {
  const target = path.normalize(path.join(root, pathname));
  if (!target.startsWith(root)) return null;
  return target;
}

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      send(res, 404, "Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    send(res, 200, data, MIME_TYPES[ext] || "application/octet-stream");
  });
}

function handleSaveSvg(req, res) {
  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
    if (body.length > 20 * 1024 * 1024) req.destroy();
  });
  req.on("end", () => {
    try {
      const { filename, svg } = JSON.parse(body);
      if (!filename || !svg) {
        send(res, 400, "Missing filename or svg");
        return;
      }
      const safeName = path.basename(filename);
      const filePath = path.join(SVG_DIR, safeName);
      fs.writeFileSync(filePath, svg, "utf8");
      send(res, 200, JSON.stringify({ ok: true, filename: safeName }), MIME_TYPES[".json"]);
    } catch (error) {
      send(res, 500, error.message || "Save failed");
    }
  });
}

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (req.method === "POST" && reqUrl.pathname === "/save-svg") {
    handleSaveSvg(req, res);
    return;
  }

  const pathname = reqUrl.pathname === "/" ? "/batch-export.html" : reqUrl.pathname;
  const filePath = safeJoin(ROOT, pathname);
  if (!filePath) {
    send(res, 403, "Forbidden");
    return;
  }
  serveFile(res, filePath);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Export server listening on http://127.0.0.1:${PORT}`);
});
