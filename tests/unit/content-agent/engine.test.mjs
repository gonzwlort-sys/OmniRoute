import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { countCharacters } from "../../../contrib/content-agent/lib/channels.mjs";
import { checkText, containsPhrase } from "../../../contrib/content-agent/lib/checks.mjs";
import { createEngine, emptyData, weekKey } from "../../../contrib/content-agent/lib/engine.mjs";
import { AppError } from "../../../contrib/content-agent/lib/errors.mjs";
import { createLlm, extractJson } from "../../../contrib/content-agent/lib/llm.mjs";
import { profileSchema } from "../../../contrib/content-agent/lib/schemas.mjs";
import { fileStore, memoryStore } from "../../../contrib/content-agent/lib/store.mjs";

const silent = { error() {} };
const profile = profileSchema.parse({
  name: "Masa Viva",
  about: "Panadería",
  audience: "Vecinos",
  banned: "artesanal",
});
const IDEA = { title: "Pan de ayer", angle: "Tostadas", reason: "Se tira pan" };
const IMAGE = { description: "Una hogaza", alt: "Hogaza" };

function setup(overrides = {}, { data = emptyData(), now } = {}) {
  data.profile ??= profile;
  const calls = [];
  const answers = {
    ideas: { ideas: Array.from({ length: 7 }, (_, i) => ({ ...IDEA, title: `Idea ${i}` })) },
    draft: { text: "Primer texto", image: IMAGE },
    critique: { score: 9, issues: [] },
    polish: { text: "Texto pulido", changes: "Más concreto" },
    revise: { text: "Texto cambiado", changes: "Más corto", lesson: "Escribe corto." },
    lesson: { lesson: "Sin exclamaciones." },
    ...overrides,
  };
  const llm = async (request) => {
    calls.push(request);
    const answer = answers[request.task];
    if (answer instanceof Error) throw answer;
    if (answer instanceof Promise) return request.schema.parse(await answer);
    return request.schema.parse(answer);
  };
  return { engine: createEngine({ store: memoryStore(data), llm, now, log: silent }), data, calls };
}

async function withDraft(overrides) {
  const context = setup(overrides);
  const { id: ideaId } = await context.engine.addIdea({ title: "Pan de ayer", angle: "" });
  const { id } = await context.engine.startDraft(ideaId);
  await context.engine.idle();
  return {
    ...context,
    id,
    ideaId,
    draft: () => context.engine.state().drafts.find((d) => d.id === id),
  };
}

test("proposes five ideas with a reason", async () => {
  const { engine } = setup();
  await engine.generateIdeas();
  await engine.idle();
  const { ideas, ideasJob } = engine.state();
  assert.equal(ideas.length, 5);
  assert.ok(ideas.every((idea) => idea.reason && idea.status === "new"));
  assert.deepEqual(ideasJob, { running: false, error: null });
});

test("a finished draft waits for approval and cannot skip to published", async () => {
  const { engine, id, draft } = await withDraft();
  assert.equal(draft().status, "review");
  await assert.rejects(engine.publishDraft(id), { status: 409 });
  await engine.approveDraft(id);
  await engine.publishDraft(id);
  assert.equal(draft().status, "published");
});

test("the critic triggers one correction and the first version is kept", async () => {
  const { draft, calls } = await withDraft({ critique: { score: 5, issues: ["Vago"] } });
  assert.deepEqual(
    calls.map((call) => call.task),
    ["draft", "critique", "polish"]
  );
  assert.equal(draft().text, "Texto pulido");
  assert.equal(draft().versions[0].text, "Primer texto");
});

test("a banned word forces a correction even with a high score", async () => {
  const { calls } = await withDraft({ draft: { text: "Pan artesanal", image: IMAGE } });
  assert.equal(calls.at(-1).task, "polish");
});

test("a failing critic keeps the text and says so", async () => {
  const { draft } = await withDraft({ critique: new AppError(502, "Sin cupo.") });
  assert.equal(draft().text, "Primer texto");
  assert.equal(draft().status, "review");
  assert.match(draft().error, /Sin segunda revisión.*Sin cupo/);
});

test("a failed draft can be tried again and hides internal errors", async () => {
  const overrides = { draft: new Error("secret /srv/path") };
  const { engine, id, draft } = await withDraft(overrides);
  assert.equal(draft().status, "failed");
  assert.doesNotMatch(draft().error, /secret/);
  await engine.retryDraft(id);
  await engine.idle();
  assert.equal(draft().status, "failed");
});

test("approval is refused while something blocking remains", async () => {
  const { engine, id, draft } = await withDraft();
  for (const text of ["Pan ARTESANAL", "Cuesta [COMPLETAR: precio]", "   ", "a".repeat(2201)]) {
    await engine.editDraft(id, text);
    await assert.rejects(engine.approveDraft(id), { status: 422 });
  }
  assert.equal(draft().status, "review");
});

test("requested changes are learned and reach the next prompt", async () => {
  const { engine, id, data, calls } = await withDraft();
  await engine.reviseDraft(id, "Más corto");
  await engine.idle();
  assert.equal(data.lessons[0].text, "Escribe corto.");
  await engine.generateIdeas();
  await engine.idle();
  assert.match(calls.at(-1).prompt, /Escribe corto\./);
});

test("a manual edit is learned once, on approval", async () => {
  const { engine, id, data, calls } = await withDraft();
  await engine.editDraft(id, "Mi versión");
  assert.equal(data.drafts[0].versions[0].text, "Primer texto");
  await engine.approveDraft(id);
  await engine.idle();
  await engine.reopenDraft(id);
  await engine.approveDraft(id);
  await engine.idle();
  assert.equal(calls.filter((call) => call.task === "lesson").length, 1);
  assert.equal(data.lessons[0].text, "Sin exclamaciones.");
});

test("a text cannot be edited while the agent is writing it", async () => {
  const { promise, resolve } = Promise.withResolvers();
  const { engine, id } = await withDraft({ revise: promise });
  await engine.reviseDraft(id, "Más corto");
  await assert.rejects(engine.editDraft(id, "x"), { status: 409 });
  resolve({ text: "Texto cambiado", changes: "Más corto" });
  await engine.idle();
});

test("weekly ideas run once a week and wait after a failure", async () => {
  let time = new Date(2026, 11, 28, 9);
  const now = () => time;
  const { engine } = setup({}, { now });
  assert.equal(await engine.weeklyTick(), true);
  await engine.idle();
  time = new Date(2027, 0, 3, 23);
  assert.equal(await engine.weeklyTick(), false);
  time = new Date(2027, 0, 4, 0);
  assert.equal(await engine.weeklyTick(), true);
  await engine.idle();

  const failing = setup({ ideas: new Error("x") }, { now }).engine;
  assert.equal(await failing.weeklyTick(), true);
  await failing.idle();
  assert.equal(await failing.weeklyTick(), false);
  time = new Date(2027, 0, 4, 7);
  assert.equal(await failing.weeklyTick(), true);
  await failing.idle();
});

test("a restart releases interrupted work", () => {
  const data = emptyData();
  data.ideasJob.running = true;
  data.drafts = [
    { id: "a", status: "writing", text: "", channel: "x" },
    { id: "b", status: "writing", text: "Hola", channel: "x" },
  ];
  const state = setup({}, { data }).engine.state();
  assert.deepEqual(
    state.drafts.map((draft) => draft.status),
    ["failed", "review"]
  );
  assert.equal(state.ideasJob.running, false);
});

test("week keys follow ISO across the year boundary", () => {
  assert.equal(weekKey(new Date(2026, 11, 31)), "2026-W53");
  assert.equal(weekKey(new Date(2027, 0, 3)), "2026-W53");
  assert.equal(weekKey(new Date(2027, 0, 4)), "2027-W01");
  assert.equal(weekKey(new Date(2026, 5, 15)), "2026-W25");
});

test("banned words match whole words, ignore accents and respect ñ", () => {
  assert.ok(containsPhrase("Es ÚNICO.", "unico"));
  assert.ok(!containsPhrase("unicornio", "unico"));
  assert.ok(!containsPhrase("un año", "ano"));
  assert.ok(containsPhrase("vale 100% ya", "100%"));
});

test("X counts links as 23 and emoji as two", () => {
  assert.equal(countCharacters("hola https://example.com/una/ruta/muy/larga", "x"), 28);
  assert.equal(countCharacters("🍞", "x"), 2);
  assert.equal(checkText("a".repeat(281), "x", profile)[0].level, "error");
});

test("extracts JSON surrounded by prose, fences and stray braces", () => {
  assert.deepEqual(extractJson('Claro {así}:\n```json\n{"a":"} \\" {"}\n```'), { a: '} " {' });
  assert.equal(extractJson("nada"), undefined);
});

test("the client asks once more after a malformed answer", async () => {
  const contents = ["no", '{"lesson":null}'];
  const bodies = [];
  const fetchImpl = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return Response.json({ choices: [{ message: { content: contents.shift() } }] });
  };
  const llm = createLlm({ baseUrl: "http://omni", getModel: () => "auto", fetchImpl });
  const { lessonAnswer } = await import("../../../contrib/content-agent/lib/schemas.mjs");
  assert.deepEqual(await llm({ system: "s", prompt: "p", schema: lessonAnswer }), { lesson: null });
  assert.equal(bodies[0].stream, false);
  assert.equal(bodies[1].messages.length, 4);
});

test("upstream failures become messages a person can act on", async () => {
  const fails = (fetchImpl) =>
    createLlm({ baseUrl: "http://omni", getModel: () => "auto", fetchImpl })({
      system: "",
      prompt: "",
    });
  await assert.rejects(
    fails(async () => new Response("key sk-1", { status: 401 })),
    /OMNIROUTE_API_KEY/
  );
  await assert.rejects(
    fails(async () => Promise.reject(new TypeError("fetch failed"))),
    /encendido/
  );
});

test("the file store survives reloads and never overwrites a damaged file", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "content-agent-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const path = join(folder, "data.json");
  const store = await fileStore(path);
  store.data.settings.model = "uno";
  const first = store.save();
  store.data.settings.model = "dos";
  await Promise.all([first, store.save()]);
  assert.equal((await fileStore(path)).data.settings.model, "dos");
  await writeFile(path, "{roto");
  await assert.rejects(fileStore(path));
  assert.equal(await readFile(path, "utf8"), "{roto");
});
