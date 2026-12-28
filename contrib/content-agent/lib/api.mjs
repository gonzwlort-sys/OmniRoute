import { AppError } from "./errors.mjs";
import {
  editSchema,
  feedbackSchema,
  hintSchema,
  ownIdeaSchema,
  profileSchema,
  reasonSchema,
  settingsSchema,
} from "./schemas.mjs";

/** Transport-free routes, shared by the HTTP server and the browser-only preview. */
export function createApi(engine) {
  const routes = [
    ["GET", "/api/health", null, () => engine.health()],
    ["PUT", "/api/profile", profileSchema, (_id, body) => engine.saveProfile(body)],
    ["PUT", "/api/settings", settingsSchema, (_id, body) => engine.saveSettings(body)],
    ["POST", "/api/ideas/generate", hintSchema, (_id, body) => engine.generateIdeas(body.hint)],
    ["POST", "/api/ideas", ownIdeaSchema, (_id, body) => engine.addIdea(body)],
    [
      "POST",
      "/api/ideas/:id/dismiss",
      reasonSchema,
      (id, body) => engine.dismissIdea(id, body.reason),
    ],
    ["POST", "/api/ideas/:id/draft", null, (id) => engine.startDraft(id)],
    ["PUT", "/api/drafts/:id", editSchema, (id, body) => engine.editDraft(id, body.text)],
    [
      "POST",
      "/api/drafts/:id/revise",
      feedbackSchema,
      (id, body) => engine.reviseDraft(id, body.feedback),
    ],
    ["POST", "/api/drafts/:id/retry", null, (id) => engine.retryDraft(id)],
    ["POST", "/api/drafts/:id/approve", null, (id) => engine.approveDraft(id)],
    [
      "POST",
      "/api/drafts/:id/discard",
      reasonSchema,
      (id, body) => engine.discardDraft(id, body.reason),
    ],
    ["POST", "/api/drafts/:id/reopen", null, (id) => engine.reopenDraft(id)],
    ["POST", "/api/drafts/:id/published", null, (id) => engine.publishDraft(id)],
    ["DELETE", "/api/lessons/:id", null, (id) => engine.deleteLesson(id)],
  ].map(([method, pattern, schema, run]) => ({ method, parts: pattern.split("/"), schema, run }));

  return async function handle(method, path, body) {
    if (method === "GET" && path === "/api/state") return engine.state();
    const parts = path.split("/");
    const route = routes.find(
      (entry) =>
        entry.method === method &&
        entry.parts.length === parts.length &&
        entry.parts.every((part, i) => part === ":id" || part === parts[i])
    );
    if (!route) throw new AppError(404, "Esa dirección no existe.");
    const parsed = route.schema?.safeParse(body ?? {});
    if (parsed && !parsed.success)
      throw new AppError(
        400,
        "Hay algún campo vacío o demasiado largo. Revísalo y guarda otra vez."
      );
    const id = parts[route.parts.indexOf(":id")];
    const result = await route.run(id, parsed?.data);
    if (method === "GET") return result;
    return { ...result, state: engine.state() };
  };
}
