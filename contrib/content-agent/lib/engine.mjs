import { checkText } from "./checks.mjs";
import { AppError, publicMessage } from "./errors.mjs";
import {
  critiquePrompt,
  draftPrompt,
  ideasPrompt,
  lessonPrompt,
  revisionPrompt,
} from "./prompts.mjs";
import {
  critiqueAnswer,
  draftAnswer,
  ideasAnswer,
  lessonAnswer,
  revisionAnswer,
} from "./schemas.mjs";

const GOOD_ENOUGH = 8;
const RETRY_WEEKLY_MS = 6 * 60 * 60 * 1000;
const INTERRUPTED = "Se interrumpió al reiniciar. Vuelve a intentarlo.";

export const emptyData = () => ({
  version: 1,
  profile: null,
  settings: { weekly: true, model: "auto" },
  ideas: [],
  drafts: [],
  lessons: [],
  ideasJob: { running: false, error: null },
  weekly: { lastWeek: null, lastAttempt: 0 },
});

/** ISO week in local time, for example 2026-W53. */
export function weekKey(date) {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  day.setDate(day.getDate() + 4 - (day.getDay() || 7));
  const yearStart = new Date(day.getFullYear(), 0, 1);
  const week = Math.ceil((Math.round((day - yearStart) / 86_400_000) + 1) / 7);
  return `${day.getFullYear()}-W${String(week).padStart(2, "0")}`;
}

export function createEngine({ store, llm, now = () => new Date(), log = console, demo = false }) {
  const { data } = store;
  const jobs = new Set();
  const newId = () => globalThis.crypto.randomUUID();
  const stamp = () => now().toISOString();

  for (const draft of data.drafts) {
    if (draft.status !== "writing") continue;
    draft.status = draft.text ? "review" : "failed";
    draft.error = INTERRUPTED;
  }
  if (data.ideasJob.running) data.ideasJob = { running: false, error: INTERRUPTED };

  function background(work) {
    const job = work()
      .catch((error) => log.error("[content-agent]", error))
      .finally(() => jobs.delete(job));
    jobs.add(job);
  }

  function requireProfile() {
    if (!data.profile) throw new AppError(409, "Primero rellena la ficha de tu marca.");
  }
  function find(list, id, what) {
    const item = list.find((entry) => entry.id === id);
    if (!item) throw new AppError(404, `No encuentro ${what}.`);
    return item;
  }
  function draftIn(id, statuses) {
    const draft = find(data.drafts, id, "ese contenido");
    if (!statuses.includes(draft.status))
      throw new AppError(409, "Ese contenido ha cambiado de estado. Ciérralo y ábrelo de nuevo.");
    return draft;
  }
  const checks = (draft) => checkText(draft.text, draft.channel, data.profile);

  function keepVersion(draft) {
    if (!draft.text || draft.versions[0]?.text === draft.text) return;
    draft.versions = [{ text: draft.text, at: stamp() }, ...draft.versions].slice(0, 10);
  }
  function addLesson(text) {
    const lesson = text?.trim();
    if (!lesson || data.lessons.some((l) => l.text.toLowerCase() === lesson.toLowerCase())) return;
    data.lessons = [{ id: newId(), text: lesson, at: stamp() }, ...data.lessons].slice(0, 60);
  }

  async function generateIdeas(hint = "") {
    requireProfile();
    if (data.ideasJob.running) throw new AppError(409, "Ya estoy buscando ideas.");
    data.ideasJob = { running: true, error: null };
    data.weekly.lastAttempt = now().getTime();
    await store.save();
    background(async () => {
      let failure = null;
      try {
        const today = now().toLocaleDateString("es-ES", { dateStyle: "full" });
        const { ideas } = await llm({
          task: "ideas",
          ...ideasPrompt(data, hint, today),
          schema: ideasAnswer,
        });
        const week = weekKey(now());
        const fresh = ideas.map((idea) => ({
          id: newId(),
          ...idea,
          status: "new",
          week,
          at: stamp(),
        }));
        data.ideas = [...fresh, ...data.ideas].slice(0, 300);
        data.weekly.lastWeek = week;
      } catch (error) {
        log.error("[content-agent] ideas", error);
        failure = publicMessage(error);
      }
      data.ideasJob = { running: false, error: failure };
      await store.save();
    });
  }

  /** Writer, critic and at most one correction. A failing critic never loses the written text. */
  async function write(draft, idea) {
    try {
      const first = await llm({
        task: "draft",
        ...draftPrompt(data, idea, draft.channel),
        schema: draftAnswer,
      });
      Object.assign(draft, {
        text: first.text,
        image: first.image,
        aiText: first.text,
        stage: "critique",
      });
      await store.save();
      const findings = checks(draft);
      const critique = await llm({
        task: "critique",
        ...critiquePrompt(data, draft, findings),
        schema: critiqueAnswer,
      });
      const issues = [...findings.map((item) => item.message), ...critique.issues];
      if (issues.length && (critique.score < GOOD_ENOUGH || findings.length)) {
        draft.stage = "polish";
        await store.save();
        const better = await llm({
          task: "polish",
          ...revisionPrompt(data, draft, issues.map((issue) => `- ${issue}`).join("\n"), false),
          schema: revisionAnswer,
        });
        keepVersion(draft);
        Object.assign(draft, {
          text: better.text,
          aiText: better.text,
          image: better.image ?? draft.image,
        });
        draft.note = better.changes;
      }
      draft.status = "review";
    } catch (error) {
      log.error("[content-agent] draft", error);
      draft.status = draft.text ? "review" : "failed";
      draft.error = draft.text
        ? `Sin segunda revisión. ${publicMessage(error)}`
        : publicMessage(error);
    }
    draft.stage = null;
    draft.updatedAt = stamp();
    await store.save();
  }

  async function startDraft(ideaId) {
    requireProfile();
    const idea = find(data.ideas, ideaId, "esa idea");
    if (idea.status === "used") throw new AppError(409, "Esa idea ya tiene un borrador.");
    idea.status = "used";
    const draft = {
      id: newId(),
      ideaId,
      title: idea.title,
      channel: data.profile.channel,
      text: "",
      aiText: "",
      image: null,
      note: null,
      error: null,
      versions: [],
      status: "writing",
      stage: "write",
      createdAt: stamp(),
      updatedAt: stamp(),
    };
    data.drafts.unshift(draft);
    await store.save();
    background(() => write(draft, idea));
    return { id: draft.id };
  }

  async function retryDraft(id) {
    const draft = draftIn(id, ["failed"]);
    const idea = find(data.ideas, draft.ideaId, "la idea original");
    Object.assign(draft, { status: "writing", stage: "write", error: null, updatedAt: stamp() });
    await store.save();
    background(() => write(draft, idea));
  }

  async function reviseDraft(id, feedback) {
    const draft = draftIn(id, ["review"]);
    Object.assign(draft, { status: "writing", stage: "revise", error: null, updatedAt: stamp() });
    await store.save();
    background(async () => {
      try {
        const result = await llm({
          task: "revise",
          ...revisionPrompt(data, draft, feedback, true),
          schema: revisionAnswer,
        });
        keepVersion(draft);
        Object.assign(draft, {
          text: result.text,
          aiText: result.text,
          image: result.image ?? draft.image,
        });
        draft.note = result.changes;
        addLesson(result.lesson);
      } catch (error) {
        log.error("[content-agent] revise", error);
        draft.error = publicMessage(error);
      }
      Object.assign(draft, { status: "review", stage: null, updatedAt: stamp() });
      await store.save();
    });
  }

  async function editDraft(id, text) {
    const draft = draftIn(id, ["review"]);
    if (text !== draft.text) keepVersion(draft);
    Object.assign(draft, { text, error: null, updatedAt: stamp() });
    await store.save();
  }

  async function approveDraft(id) {
    const draft = draftIn(id, ["review"]);
    const blocking = checks(draft).find((item) => item.level === "error");
    if (blocking) throw new AppError(422, blocking.message);
    Object.assign(draft, {
      status: "approved",
      error: null,
      approvedAt: stamp(),
      updatedAt: stamp(),
    });
    const before = draft.aiText;
    const after = draft.text;
    await store.save();
    if (before.trim() === after.trim()) return;
    draft.aiText = after; // Approving again must not learn the same edit twice.
    background(async () => {
      const { lesson } = await llm({
        task: "lesson",
        ...lessonPrompt(data, before, after),
        schema: lessonAnswer,
      });
      addLesson(lesson);
      await store.save();
    });
  }

  async function moveDraft(id, from, to, extra = {}) {
    Object.assign(draftIn(id, from), { status: to, updatedAt: stamp(), ...extra });
    await store.save();
  }

  return {
    state: () => ({
      demo,
      profile: data.profile,
      settings: data.settings,
      ideas: data.ideas,
      drafts: data.drafts.map(({ aiText: _aiText, ...draft }) => ({
        ...draft,
        checks: draft.text ? checks(draft) : [],
      })),
      lessons: data.lessons,
      ideasJob: data.ideasJob,
      week: weekKey(now()),
    }),
    async saveProfile(profile) {
      const isFirst = !data.profile;
      data.profile = profile;
      await store.save();
      if (isFirst) await generateIdeas();
    },
    async saveSettings(settings) {
      data.settings = settings;
      await store.save();
    },
    generateIdeas,
    async addIdea({ title, angle }) {
      requireProfile();
      const idea = { id: newId(), title, angle, reason: "", status: "new", own: true };
      data.ideas.unshift({ ...idea, week: weekKey(now()), at: stamp() });
      await store.save();
      return { id: idea.id };
    },
    async dismissIdea(id, reason) {
      const idea = find(data.ideas, id, "esa idea");
      if (idea.status !== "new") throw new AppError(409, "Esa idea ya no está pendiente.");
      Object.assign(idea, { status: "dismissed", dismissReason: reason });
      await store.save();
    },
    startDraft,
    retryDraft,
    reviseDraft,
    editDraft,
    approveDraft,
    discardDraft: (id, reason) =>
      moveDraft(id, ["review", "failed"], "discarded", { discardReason: reason }),
    reopenDraft: (id) => moveDraft(id, ["approved", "discarded"], "review", { discardReason: "" }),
    publishDraft: (id) => moveDraft(id, ["approved"], "published", { publishedAt: stamp() }),
    async deleteLesson(id) {
      find(data.lessons, id, "esa regla");
      data.lessons = data.lessons.filter((lesson) => lesson.id !== id);
      await store.save();
    },
    async weeklyTick() {
      const due =
        data.settings.weekly &&
        data.profile &&
        !data.ideasJob.running &&
        data.weekly.lastWeek !== weekKey(now()) &&
        now().getTime() - data.weekly.lastAttempt >= RETRY_WEEKLY_MS;
      if (due) await generateIdeas();
      return Boolean(due);
    },
    async health() {
      if (demo) return { ok: true, message: "Demostración sin conexión a modelos" };
      try {
        await llm.ping();
        return { ok: true, message: "Conectado a OmniRoute" };
      } catch (error) {
        return { ok: false, message: publicMessage(error) };
      }
    },
    async idle() {
      while (jobs.size) await Promise.all(jobs);
    },
  };
}
