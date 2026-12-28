import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApi } from "./lib/api.mjs";
import { createDemoLlm, demoData } from "./lib/demo.mjs";
import { createEngine } from "./lib/engine.mjs";
import { AppError, publicMessage } from "./lib/errors.mjs";
import { createLlm } from "./lib/llm.mjs";
import { loginSchema } from "./lib/schemas.mjs";
import { fileStore, memoryStore } from "./lib/store.mjs";

const PUBLIC = fileURLToPath(new URL("./public/", import.meta.url));
const FILES = new Set([
  "index.html",
  "app.css",
  "app.js",
  "manifest.webmanifest",
  "icon-180.png",
  "icon-512.png",
]);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
};
const SECURITY_HEADERS = {
  "Content-Security-Policy":
    "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const MAX_BODY = 256 * 1024;
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 60_000;
const LOGIN_ATTEMPTS = 5;

const digest = (value) => createHash("sha256").update(value).digest();
const hostName = (host = "") => host.replace(/:\d+$/, "").toLowerCase();

async function readJson(request) {
  if (!/^application\/json\b/i.test(request.headers["content-type"] ?? ""))
    throw new AppError(415, "La petición debe ser JSON.");
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new AppError(413, "El texto es demasiado largo.");
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    throw new AppError(400, "La petición no es JSON válido.", { cause: error });
  }
}

export function createHttpServer({ engine, password = "", log = console }) {
  const handle = createApi(engine);
  const sessions = new Map();
  let failures = [];

  function isLoggedIn(request) {
    const token = /(?:^|;\s*)agent_session=([a-f0-9]{64})/.exec(request.headers.cookie ?? "")?.[1];
    return (sessions.get(token) ?? 0) > Date.now();
  }

  function guard(request) {
    // Without a password only this machine may talk to us, also when a web page rebinds its DNS here.
    if (!password && !LOOPBACK.has(hostName(request.headers.host)))
      throw new AppError(403, "Este agente solo acepta conexiones de este equipo.");
    const { origin } = request.headers;
    if (request.method !== "GET" && origin && URL.parse(origin)?.host !== request.headers.host)
      throw new AppError(403, "Petición bloqueada: viene de otra web.");
  }

  function login(body) {
    failures = failures.filter((time) => time > Date.now() - LOGIN_WINDOW_MS);
    if (failures.length >= LOGIN_ATTEMPTS)
      throw new AppError(429, "Demasiados intentos. Espera un minuto.");
    const parsed = loginSchema.safeParse(body);
    if (
      !password ||
      !parsed.success ||
      !timingSafeEqual(digest(parsed.data.password), digest(password))
    ) {
      failures.push(Date.now());
      throw new AppError(401, "Esa contraseña no es correcta.");
    }
    const token = randomBytes(32).toString("hex");
    sessions.set(token, Date.now() + SESSION_MS);
    return `agent_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`;
  }

  async function serveApi(request, path, reply) {
    const body = request.method === "GET" ? undefined : await readJson(request);
    if (request.method === "POST" && path === "/api/login")
      return reply(200, { ok: true }, { "Set-Cookie": login(body) });
    if (password && !isLoggedIn(request))
      throw new AppError(401, "Escribe la contraseña para entrar.");
    return reply(200, await handle(request.method, path, body));
  }

  return createServer(async (request, response) => {
    const reply = (status, body, headers = {}) => {
      response.writeHead(status, {
        ...SECURITY_HEADERS,
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        ...headers,
      });
      response.end(JSON.stringify(body));
    };
    try {
      guard(request);
      const path = request.url.split("?")[0];
      if (path.startsWith("/api/")) return await serveApi(request, path, reply);
      const file = path === "/" ? "index.html" : path.slice(1);
      if (request.method !== "GET" || !FILES.has(file))
        throw new AppError(404, "Esa página no existe.");
      const content = await readFile(join(PUBLIC, file));
      response.writeHead(200, {
        ...SECURITY_HEADERS,
        "Content-Type": TYPES[extname(file)],
        "Cache-Control": "no-cache",
      });
      response.end(content);
    } catch (error) {
      if (!(error instanceof AppError)) log.error("[content-agent]", error);
      reply(error instanceof AppError ? error.status : 500, { error: publicMessage(error) });
    }
  });
}

async function main() {
  const { env } = process;
  const demo = process.argv.includes("--demo");
  const host = env.CONTENT_AGENT_HOST || "127.0.0.1";
  const port = Number(env.CONTENT_AGENT_PORT || 20140);
  const password = env.CONTENT_AGENT_PASSWORD || "";
  if (!LOOPBACK.has(host) && password.length < 10) {
    console.error("Para abrirlo a tu red define CONTENT_AGENT_PASSWORD con 10 caracteres o más.");
    process.exit(1);
  }
  const dataFile = join(
    env.CONTENT_AGENT_DATA_DIR || join(homedir(), ".content-agent"),
    "data.json"
  );
  const store = demo ? memoryStore(demoData()) : await fileStore(dataFile);
  const llm = demo
    ? createDemoLlm()
    : createLlm({
        baseUrl: (env.OMNIROUTE_URL || "http://localhost:20128").replace(/\/+$/, ""),
        apiKey: env.OMNIROUTE_API_KEY,
        getModel: () => store.data.settings.model,
      });
  const engine = createEngine({ store, llm, demo });
  const tick = () =>
    engine.weeklyTick().catch((error) => console.error("[content-agent] weekly", error));
  createHttpServer({ engine, password }).listen(port, host, () => {
    console.log(`Agente de contenido en http://${LOOPBACK.has(host) ? "localhost" : host}:${port}`);
    if (!demo) {
      tick();
      setInterval(tick, 30 * 60 * 1000);
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
