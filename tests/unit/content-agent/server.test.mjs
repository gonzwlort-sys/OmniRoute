import assert from "node:assert/strict";
import { request } from "node:http";
import test from "node:test";
import { createDemoLlm, demoData } from "../../../contrib/content-agent/lib/demo.mjs";
import { createEngine } from "../../../contrib/content-agent/lib/engine.mjs";
import { memoryStore } from "../../../contrib/content-agent/lib/store.mjs";
import { createHttpServer } from "../../../contrib/content-agent/server.mjs";

async function start(t, password) {
  const engine = createEngine({
    store: memoryStore(demoData()),
    llm: createDemoLlm(0),
    demo: true,
  });
  const server = createHttpServer({ engine, password, log: { error() {} } });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const { port } = server.address();
  const send = (method, path, { body, headers = {} } = {}) =>
    new Promise((resolve, reject) => {
      const outgoing = request(
        {
          port,
          host: "127.0.0.1",
          method,
          path,
          headers: { "Content-Type": "application/json", ...headers },
        },
        (response) => {
          let text = "";
          response.on("data", (chunk) => (text += chunk));
          response.on("end", () =>
            resolve({ status: response.statusCode, headers: response.headers, text })
          );
        }
      );
      outgoing.on("error", reject);
      outgoing.end(
        body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body)
      );
    });
  return { send, engine };
}

test("serves the app and nothing outside its file list", async (t) => {
  const { send } = await start(t);
  const page = await send("GET", "/");
  assert.equal(page.status, 200);
  assert.match(page.headers["content-security-policy"], /default-src 'self'/);
  for (const path of ["/../server.mjs", "/%2e%2e/server.mjs", "/lib/llm.mjs"])
    assert.equal((await send("GET", path)).status, 404);
});

test("runs a whole piece through the API", async (t) => {
  const { send, engine } = await start(t);
  const started = JSON.parse((await send("POST", "/api/ideas/idea-1/draft", { body: {} })).text);
  await engine.idle();
  const approved = JSON.parse(
    (await send("POST", `/api/drafts/${started.id}/approve`, { body: {} })).text
  );
  assert.equal(approved.state.drafts.find((draft) => draft.id === started.id).status, "approved");
  assert.equal("aiText" in approved.state.drafts[0], false);
});

test("rejects foreign hosts, foreign origins, non-JSON and invalid bodies", async (t) => {
  const { send } = await start(t);
  const path = "/api/ideas/generate";
  assert.equal((await send("GET", "/api/state", { headers: { Host: "evil.test" } })).status, 403);
  assert.equal(
    (await send("POST", path, { body: {}, headers: { Origin: "https://evil.test" } })).status,
    403
  );
  assert.equal((await send("POST", path, { body: {}, headers: { Origin: "null" } })).status, 403);
  assert.equal(
    (await send("POST", path, { body: "{}", headers: { "Content-Type": "text/plain" } })).status,
    415
  );
  assert.equal((await send("POST", path, { body: "{" })).status, 400);
  assert.equal((await send("PUT", "/api/profile", { body: { name: "" } })).status, 400);
  assert.equal(
    (await send("PUT", "/api/drafts/draft-0", { body: { text: "a".repeat(300_000) } })).status,
    413
  );
});

test("a password protects the data and slows guessing", async (t) => {
  const { send } = await start(t, "correct-horse");
  assert.equal((await send("GET", "/api/state")).status, 401);
  const login = await send("POST", "/api/login", { body: { password: "correct-horse" } });
  const cookie = login.headers["set-cookie"][0];
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  assert.equal(
    (await send("GET", "/api/state", { headers: { Cookie: cookie.split(";")[0] } })).status,
    200
  );
  for (let i = 0; i < 5; i++)
    assert.equal((await send("POST", "/api/login", { body: { password: "no" } })).status, 401);
  assert.equal(
    (await send("POST", "/api/login", { body: { password: "correct-horse" } })).status,
    429
  );
});
