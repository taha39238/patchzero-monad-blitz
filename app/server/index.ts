import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createOceanApiMiddleware } from "./oceanApi.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, "..", "dist");
const PORT = Number(process.env.PORT || 5180);

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".glb": "model/gltf-binary",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

const apiMiddleware = createOceanApiMiddleware();

const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");

  const adminKey = process.env.HOST_ADMIN_KEY;
  if (adminKey && req.url) {
    try {
      const parsed = new URL(req.url, "http://localhost");
      if (parsed.searchParams.get("host") === adminKey) {
        const proto =
          typeof req.headers["x-forwarded-proto"] === "string"
            ? req.headers["x-forwarded-proto"].split(",")[0].trim()
            : "";
        const secureFlag = proto === "https" ? "; Secure" : "";
        res.setHeader(
          "Set-Cookie",
          `patchzero_host=${adminKey}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${secureFlag}`
        );
      }
    } catch {
      /* ignore malformed URL */
    }
  }

  const handled = await apiMiddleware(req, res);
  if (handled) return;

  const reqPath = (req.url || "/").split("?")[0];
  if (reqPath.startsWith("/api/")) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "API route not found" }));
    return;
  }
  const safePath = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, "");
  let filePath = path.join(DIST_DIR, safePath === "/" ? "index.html" : safePath);

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, "index.html");
  }

  if (!fs.existsSync(filePath)) {
    res.statusCode = 404;
    res.end("Not built yet (run npm run build)");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`PatchZero production server listening on http://0.0.0.0:${PORT}`);
});
