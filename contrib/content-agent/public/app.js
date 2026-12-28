const CHANNELS = {
  instagram: ["Instagram", 125],
  linkedin: ["LinkedIn", 210],
  facebook: ["Facebook", null],
  x: ["X", null],
  blog: ["Blog", null],
  email: ["Boletín", null],
};
const ICONS = {
  today: "M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4v-5H9v5H5a1 1 0 0 1-1-1z",
  ideas: "M9 18h6M10 21h4M8 14.5a6 6 0 1 1 8 0c-.7.6-1 1.2-1 2H9c0-.8-.3-1.4-1-2z",
  content: "M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM9 11h6M9 15h6",
  brand: "M20 12.5 12.5 20 4 11.5V4h7.5zM8 8h.01",
  chevron: "m9 5 7 7-7 7",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6 6 18",
  alert: "M12 4 2.8 20h18.4zM12 10v4M12 17h.01",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01",
};
const FIELDS = [
  { key: "name", label: "Nombre de la marca", max: 80, required: true, short: true },
  {
    key: "about",
    label: "A qué te dedicas",
    max: 2000,
    required: true,
    help: "Qué ofreces y qué te hace distinto. Dos o tres frases bastan.",
  },
  {
    key: "audience",
    label: "A quién le hablas",
    max: 1000,
    required: true,
    help: "Piensa en una persona concreta: qué busca y qué le preocupa.",
  },
  {
    key: "goal",
    label: "Qué quieres conseguir",
    max: 500,
    help: "Por ejemplo, que reserven mesa o que te pidan presupuesto.",
  },
  { key: "topics", label: "Temas de los que hablas", max: 1500 },
  {
    key: "tone",
    label: "Cómo hablas",
    max: 1000,
    help: "Tutear o no, humor, frases cortas o largas.",
  },
  {
    key: "examples",
    label: "Textos tuyos",
    max: 12000,
    help: "Pega dos o tres publicaciones que te gusten. Es lo que más ayuda a que suene a ti.",
  },
  {
    key: "banned",
    label: "Palabras prohibidas",
    max: 2000,
    help: "Una por línea. Un texto que las use no se puede aprobar.",
  },
  {
    key: "avoid",
    label: "Lo que nunca dirías",
    max: 2000,
    help: "Temas, promesas o comparaciones que no quieres hacer.",
  },
  { key: "language", label: "Idioma", max: 60, required: true, short: true },
  {
    key: "channel",
    label: "Canal",
    options: Object.entries(CHANNELS).map(([id, [label]]) => [id, label]),
  },
];
const STAGES = {
  write: "Escribiendo",
  critique: "Revisando con ojo crítico",
  polish: "Puliendo",
  revise: "Aplicando tus cambios",
};
const SEGMENTS = [
  ["review", "Por revisar", ["writing", "review", "failed"]],
  ["approved", "Listos", ["approved"]],
  ["published", "Publicados", ["published"]],
];

const $ = (id) => document.getElementById(id);
const view = $("view");
const sheet = $("sheet");
let state = null;
let tab = "today";
let segment = "review";
let sheetRefresh = null; // Redraws the open sheet after a state change; null when it holds unsaved text.
let onboarding = null;

/* ---------- Small DOM helpers. Text always goes in as text nodes, never as HTML. ---------- */

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "value" || key === "checked") node[key] = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(
    ...children.flat().filter((child) => child !== null && child !== undefined && child !== false)
  );
  return node;
}
function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}
const button = (label, onclick, kind = "") =>
  h("button", { class: `button ${kind}`, type: "button", onclick }, label);
const row = (title, detail, onclick, extra) =>
  h(
    "button",
    { class: "row", type: "button", onclick },
    h("span", { class: "grow" }, title, detail && h("span", { class: "small" }, detail)),
    extra,
    icon("chevron")
  );
const notice = (kind, text) =>
  h(
    "div",
    { class: `notice ${kind}` },
    icon(kind === "info" ? "info" : "alert"),
    h("span", {}, text)
  );
const group = (title, ...children) =>
  h("section", { class: "group" }, title && h("h2", {}, title), ...children);
const top = (title, ...actions) => h("header", { class: "top" }, h("h1", {}, title), ...actions);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

let toastTimer;
function toast(message) {
  const box = $("toast");
  if (box.matches(":popover-open")) box.hidePopover();
  box.textContent = message;
  box.showPopover(); // The top layer keeps it above an open sheet.
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.hidePopover(), 3500);
}

/* ---------- Server ---------- */

async function httpApi(method, path, body) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: method === "GET" ? {} : { "Content-Type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    });
  } catch {
    throw new Error("No hay conexión con el agente. Comprueba que está encendido.");
  }
  const result = await response.json();
  if (response.ok) return result;
  throw Object.assign(new Error(result.error), { status: response.status });
}
const api = (...args) => (globalThis.contentAgentApi ?? httpApi)(...args);

/** Runs one action. Returns the answer, or null after telling the person what went wrong. */
async function act(method, path, body, done) {
  const trigger = document.activeElement;
  if (trigger?.tagName === "BUTTON") trigger.disabled = true;
  try {
    const result = await api(method, path, body);
    if (done) toast(done);
    setState(result.state);
    return result;
  } catch (error) {
    if (error.status === 401) showLogin();
    else toast(error.message);
    return null;
  } finally {
    if (trigger?.tagName === "BUTTON") trigger.disabled = false;
  }
}

let pollTimer;
function setState(next) {
  const changed = JSON.stringify(next) !== JSON.stringify(state);
  state = next;
  if (changed) {
    render();
    sheetRefresh?.();
  }
  schedulePoll();
}
function schedulePoll() {
  clearTimeout(pollTimer);
  if (document.hidden) return;
  const busy = state.ideasJob.running || state.drafts.some((draft) => draft.status === "writing");
  pollTimer = setTimeout(load, busy ? 1500 : 30_000);
}
async function load() {
  try {
    setState(await api("GET", "/api/state"));
  } catch (error) {
    if (error.status === 401) return showLogin();
    if (state) {
      toast(error.message);
      pollTimer = setTimeout(load, 10_000);
    } else {
      view.replaceChildren(
        h(
          "div",
          { class: "welcome" },
          h("h1", {}, "Sin conexión"),
          h("p", {}, error.message),
          button("Reintentar", load, "primary")
        )
      );
    }
  }
}

/* ---------- Sheet ---------- */

function openSheet(title, build, { refresh = false } = {}) {
  const draw = () => {
    const scroll = sheet.scrollTop;
    const content = build();
    if (!content) return sheet.close();
    sheet.replaceChildren(
      h(
        "div",
        { class: "bar" },
        h("h2", { id: "sheet-title", tabindex: "-1" }, title),
        h(
          "button",
          { class: "round", type: "button", "aria-label": "Cerrar", onclick: () => sheet.close() },
          icon("close")
        )
      ),
      ...content
    );
    sheet.scrollTop = scroll;
  };
  draw();
  sheetRefresh = refresh ? draw : null;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
  $("sheet-title").focus();
}
sheet.addEventListener("close", () => {
  if (sheet.open) return; // "close" arrives late: another sheet may already be showing.
  sheetRefresh = null;
  sheet.replaceChildren();
});
sheet.addEventListener("click", (event) => {
  if (event.target === sheet && event.clientY < sheet.getBoundingClientRect().top) sheet.close();
});

/** A sheet with one text box, used for every short question. */
function askText({ title, label, help, value = "", action, required, onsave }) {
  openSheet(title, () => {
    const input = h("textarea", { maxlength: 2000, required, value });
    return [
      h(
        "form",
        {
          onsubmit: async (event) => {
            event.preventDefault();
            if (await onsave(input.value.trim())) sheet.close();
          },
        },
        h("label", { class: "field" }, h("span", {}, label), input, help && h("small", {}, help)),
        h("div", { class: "actions" }, h("button", { class: "button primary" }, action))
      ),
    ];
  });
}

/* ---------- Pieces ---------- */

function post(draft, { compact = false } = {}) {
  const [channel, fold] = CHANNELS[draft.channel];
  const characters = [...draft.text];
  let cut = fold && characters.length > fold ? fold : null;
  if (cut) while (cut > 0 && !/\s/.test(characters[cut])) cut--;
  const head = cut ? characters.slice(0, cut).join("") : draft.text;
  const rest = cut ? characters.slice(cut).join("").trimStart() : "";
  const preview =
    compact && !cut && characters.length > 220 ? `${characters.slice(0, 220).join("")}…` : head;
  return [
    h(
      "header",
      {},
      h(
        "span",
        { class: "avatar", "aria-hidden": "true" },
        [...state.profile.name][0].toUpperCase()
      ),
      h("span", {}, h("strong", {}, state.profile.name), h("span", { class: "small" }, channel))
    ),
    !compact &&
      draft.image &&
      h("div", { class: "shot" }, h("strong", {}, "Imagen propuesta"), draft.image.description),
    h("div", { class: "text" }, preview),
    cut && h("div", { class: "fold" }, "Aquí aparece «ver más»"),
    cut && !compact && h("div", { class: "text rest" }, rest),
  ];
}
const working = (text) =>
  h("div", { class: "working", role: "status" }, h("span", { class: "spinner" }), text);

function ideaRow(idea) {
  return row(h("strong", {}, idea.title), idea.angle, () => openIdea(idea.id));
}
function openIdea(id) {
  openSheet(
    "Idea",
    () => {
      const idea = state.ideas.find((entry) => entry.id === id);
      if (idea?.status !== "new") return null;
      return [
        h("div", { class: "prose" }, h("h1", {}, idea.title)),
        idea.angle &&
          h("div", { class: "prose" }, h("h3", {}, "Qué contar"), h("p", {}, idea.angle)),
        idea.reason &&
          h(
            "div",
            { class: "prose" },
            h("h3", {}, "Por qué puede interesar"),
            h("p", {}, idea.reason)
          ),
        h(
          "div",
          { class: "actions" },
          button(
            "Escribir borrador",
            async () => {
              const result = await act("POST", `/api/ideas/${id}/draft`);
              if (result) openDraft(result.id);
            },
            "primary"
          ),
          button(
            "Descartar idea",
            () =>
              askText({
                title: "Descartar idea",
                label: "¿Qué no te convence?",
                help: "Si lo cuentas, lo tendré en cuenta en las próximas ideas. Puedes dejarlo vacío.",
                action: "Descartar idea",
                onsave: (reason) =>
                  act("POST", `/api/ideas/${id}/dismiss`, { reason }, "Idea descartada"),
              }),
            "danger"
          )
        ),
      ].filter(Boolean);
    },
    { refresh: true }
  );
}
const addOwnIdea = () =>
  askText({
    title: "Tu idea",
    label: "¿De qué quieres hablar?",
    help: "La primera línea será el título. Debajo puedes añadir detalles.",
    action: "Guardar idea",
    required: true,
    onsave: (value) => {
      const [title, ...rest] = value.split("\n");
      const long = title.length > 200;
      return act(
        "POST",
        "/api/ideas",
        {
          title: title.slice(0, 200),
          angle: (long ? value : rest.join("\n")).trim().slice(0, 1000),
        },
        "Idea guardada"
      );
    },
  });
const askIdeas = () =>
  askText({
    title: "Nuevas ideas",
    label: "¿Algo especial esta semana?",
    help: "Una novedad, una fecha o un producto. Puedes dejarlo vacío.",
    action: "Buscar 5 ideas",
    onsave: (hint) =>
      act("POST", "/api/ideas/generate", { hint: hint.slice(0, 500) }, "Buscando ideas"),
  });

function draftRow(draft) {
  const detail =
    draft.status === "writing"
      ? STAGES[draft.stage]
      : draft.status === "failed"
        ? "No se pudo escribir. Toca para reintentar."
        : draft.text;
  return row(
    h("strong", {}, draft.title),
    detail,
    () => openDraft(draft.id),
    draft.status === "writing" && h("span", { class: "spinner" })
  );
}
function openDraft(id) {
  const path = `/api/drafts/${id}`;
  openSheet(
    "Contenido",
    () => {
      const draft = state.drafts.find((entry) => entry.id === id);
      if (!draft || draft.status === "discarded") return null;
      const title = h("div", { class: "prose" }, h("h1", {}, draft.title));
      if (draft.status === "writing")
        return [
          title,
          working(STAGES[draft.stage]),
          h("p", { class: "footnote" }, "Puedes cerrar esto: el agente sigue trabajando."),
        ];
      const discard = button(
        "Descartar",
        () =>
          askText({
            title: "Descartar",
            label: "¿Qué ha fallado?",
            help: "Si lo cuentas, evitaré repetirlo. Puedes dejarlo vacío.",
            action: "Descartar",
            onsave: (reason) =>
              act("POST", `${path}/discard`, { reason: reason.slice(0, 500) }, "Descartado"),
          }),
        "danger"
      );
      if (draft.status === "failed")
        return [
          title,
          notice("error", draft.error),
          h(
            "div",
            { class: "actions" },
            button("Escribir otra vez", () => act("POST", `${path}/retry`), "primary"),
            discard
          ),
        ];

      const blocked = draft.checks.some((check) => check.level === "error");
      const actions = {
        review: () => [
          button(
            "Aprobar",
            () => act("POST", `${path}/approve`, {}, "Aprobado. Ya puedes publicarlo."),
            "primary"
          ),
          button("Pedir cambios", () =>
            askText({
              title: "Pedir cambios",
              label: "¿Qué cambiarías?",
              help: "Dilo como se lo dirías a una persona. Aprenderé de lo que sirva para otras veces.",
              action: "Pedir cambios",
              required: true,
              onsave: async (feedback) => {
                if (await act("POST", `${path}/revise`, { feedback })) openDraft(id);
              },
            })
          ),
          button("Editar yo", () => editDraft(draft)),
          discard,
        ],
        approved: () => [
          navigator.share && button("Compartir", () => share(draft.text), "primary"),
          button("Copiar texto", () => copy(draft.text), navigator.share ? "" : "primary"),
          button("Ya lo he publicado", () =>
            act("POST", `${path}/published`, {}, "Guardado en Publicados")
          ),
          button("Volver a revisar", () => act("POST", `${path}/reopen`)),
        ],
        published: () => [button("Copiar texto", () => copy(draft.text))],
      }
        [draft.status]()
        .filter(Boolean);
      if (blocked && draft.status === "review") actions[0].disabled = true;

      return [
        title,
        draft.error && notice("error", draft.error),
        ...(draft.status === "review"
          ? draft.checks.map((check) => notice(check.level, check.message))
          : []),
        h("article", { class: "post" }, ...post(draft).filter(Boolean)),
        draft.status === "review" &&
          draft.note &&
          h(
            "div",
            { class: "actions" },
            notice("info", `Última corrección del agente: ${draft.note}`)
          ),
        h("div", { class: "actions" }, ...actions),
        (draft.image || draft.versions.length > 0) &&
          h(
            "div",
            { class: "list actions" },
            draft.image &&
              row("Copiar propuesta de imagen", "Incluye el texto alternativo", () =>
                copy(`${draft.image.description}\n\nTexto alternativo: ${draft.image.alt}`)
              ),
            draft.status === "review" &&
              draft.versions.length > 0 &&
              row(
                "Versiones anteriores",
                plural(draft.versions.length, "versión", "versiones"),
                () => showVersions(draft)
              )
          ),
      ].filter(Boolean);
    },
    { refresh: true }
  );
}
function editDraft(draft) {
  openSheet("Editar", () => {
    const input = h("textarea", { maxlength: 25000, value: draft.text });
    return [
      h("label", { class: "field" }, h("span", {}, draft.title), input),
      h(
        "div",
        { class: "actions" },
        button(
          "Guardar",
          async () => {
            if (await act("PUT", `/api/drafts/${draft.id}`, { text: input.value }, "Guardado"))
              openDraft(draft.id);
          },
          "primary"
        ),
        button("Cancelar", () => openDraft(draft.id))
      ),
    ];
  });
}
function showVersions(draft) {
  openSheet("Versiones anteriores", () =>
    draft.versions.map((version) =>
      h(
        "section",
        { class: "group" },
        h("div", { class: "post text" }, h("div", { class: "text" }, version.text)),
        h(
          "div",
          { class: "actions" },
          button("Usar esta versión", async () => {
            if (
              await act(
                "PUT",
                `/api/drafts/${draft.id}`,
                { text: version.text },
                "Versión recuperada"
              )
            )
              openDraft(draft.id);
          })
        )
      )
    )
  );
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Without HTTPS the clipboard API is missing, which is the normal case on a home network.
    const area = h("textarea", { value: text });
    (sheet.open ? sheet : document.body).append(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    if (!copied)
      return toast("No se ha podido copiar. Mantén pulsado el texto para seleccionarlo.");
  }
  toast("Copiado");
}
async function share(text) {
  try {
    await navigator.share({ text });
  } catch (error) {
    if (error.name !== "AbortError") await copy(text);
  }
}

/* ---------- Tabs ---------- */

const pendingIdeas = () => state.ideas.filter((idea) => idea.status === "new");
const withStatus = (statuses) => state.drafts.filter((draft) => statuses.includes(draft.status));
const goTo = (next, nextSegment) => () => {
  tab = next;
  if (nextSegment) segment = nextSegment;
  render();
  scrollTo(0, 0);
  view.focus({ preventScroll: true });
};
const ideasStatus = () => [
  state.ideasJob.running &&
    h("div", { class: "group" }, working("Buscando cinco ideas para tu marca")),
  state.ideasJob.error && notice("error", `No he podido buscar ideas. ${state.ideasJob.error}`),
];

const TABS = {
  today: [
    "Hoy",
    () => {
      const review = withStatus(["review"]);
      const ideas = pendingIdeas();
      const ready = withStatus(["approved"]);
      const next = review[0]
        ? group(
            "Espera tu visto bueno",
            h(
              "button",
              { class: "post", type: "button", onclick: () => openDraft(review[0].id) },
              ...post(review[0], { compact: true }).filter(Boolean)
            ),
            h(
              "div",
              { class: "actions" },
              button("Revisar", () => openDraft(review[0].id), "primary")
            )
          )
        : ideas[0]
          ? group(
              "Elige la próxima pieza",
              h("div", { class: "list" }, ...ideas.slice(0, 3).map(ideaRow))
            )
          : !state.ideasJob.running &&
            h(
              "div",
              { class: "empty group" },
              h("h2", {}, "Todo al día"),
              h("p", {}, "No queda nada por revisar. Cuando quieras, busco ideas nuevas."),
              button("Buscar ideas", askIdeas, "primary")
            );
      return [
        top("Hoy"),
        ...ideasStatus(),
        next,
        group(
          "Tu contenido",
          h(
            "div",
            { class: "list" },
            row(
              "Ideas por elegir",
              null,
              goTo("ideas"),
              h("span", { class: "count" }, String(ideas.length))
            ),
            row(
              "Por revisar",
              null,
              goTo("content", "review"),
              h("span", { class: "count" }, String(review.length))
            ),
            row(
              "Listos para publicar",
              null,
              goTo("content", "approved"),
              h("span", { class: "count" }, String(ready.length))
            )
          ),
          h(
            "p",
            { class: "footnote" },
            "Nada se publica solo. Tú apruebas cada texto y tú lo publicas."
          )
        ),
      ];
    },
  ],
  ideas: [
    "Ideas",
    () => {
      const ideas = pendingIdeas();
      const current = ideas.filter((idea) => idea.week === state.week);
      const older = ideas.filter((idea) => idea.week !== state.week);
      return [
        top(
          "Ideas",
          h(
            "button",
            {
              class: "round",
              type: "button",
              "aria-label": "Añadir una idea tuya",
              onclick: addOwnIdea,
            },
            icon("plus")
          )
        ),
        ...ideasStatus(),
        current.length > 0 &&
          group("Esta semana", h("div", { class: "list" }, ...current.map(ideaRow))),
        older.length > 0 && group("De antes", h("div", { class: "list" }, ...older.map(ideaRow))),
        !ideas.length &&
          !state.ideasJob.running &&
          h(
            "div",
            { class: "empty group" },
            h("h2", {}, "Sin ideas pendientes"),
            h("p", {}, "Pide cinco nuevas o apunta una tuya con el botón de arriba.")
          ),
        !state.ideasJob.running &&
          button("Buscar 5 ideas nuevas", askIdeas, ideas.length ? "" : "primary"),
      ];
    },
  ],
  content: [
    "Contenido",
    () => {
      const [, , statuses] = SEGMENTS.find(([id]) => id === segment);
      const drafts = withStatus(statuses);
      const empty = {
        review: ["Nada por revisar", "Elige una idea y escribiré el borrador."],
        approved: [
          "Nada listo todavía",
          "Aquí verás los textos que apruebes, para copiarlos y publicarlos.",
        ],
        published: [
          "Aún no hay publicados",
          "Marca un texto como publicado y quedará guardado aquí.",
        ],
      }[segment];
      return [
        top("Contenido"),
        h(
          "div",
          { class: "segments", role: "group", "aria-label": "Filtrar contenido" },
          ...SEGMENTS.map(([id, label]) =>
            h(
              "button",
              {
                type: "button",
                "aria-pressed": String(id === segment),
                onclick: () => {
                  segment = id;
                  render();
                },
              },
              label
            )
          )
        ),
        drafts.length
          ? h("div", { class: "list" }, ...drafts.map(draftRow))
          : h(
              "div",
              { class: "empty" },
              h("h2", {}, empty[0]),
              h("p", {}, empty[1]),
              segment === "review" && button("Ver ideas", goTo("ideas"), "primary")
            ),
      ];
    },
  ],
  brand: [
    "Marca",
    () => [
      top("Marca"),
      group(
        null,
        h(
          "div",
          { class: "list" },
          ...FIELDS.map((field) => row(field.label, shown(field), () => editField(field)))
        )
      ),
      group(
        "Lo que he aprendido de ti",
        state.lessons.length
          ? h(
              "div",
              { class: "list" },
              ...state.lessons.map((lesson) =>
                h(
                  "div",
                  { class: "row" },
                  h("span", { class: "grow" }, lesson.text),
                  h(
                    "button",
                    {
                      class: "link",
                      type: "button",
                      "aria-label": `Olvidar: ${lesson.text}`,
                      onclick: () =>
                        act("DELETE", `/api/lessons/${lesson.id}`, {}, "Regla olvidada"),
                    },
                    "Olvidar"
                  )
                )
              )
            )
          : h("div", { class: "list" }, h("div", { class: "row small" }, "Todavía nada.")),
        h(
          "p",
          { class: "footnote" },
          "Saco estas reglas de los cambios que pides y de lo que corriges a mano."
        )
      ),
      group(
        "Funcionamiento",
        h(
          "div",
          { class: "list" },
          h(
            "label",
            { class: "row" },
            h("span", { class: "grow" }, "Ideas nuevas cada semana"),
            h("input", {
              type: "checkbox",
              role: "switch",
              class: "switch",
              checked: state.settings.weekly,
              onchange: async (event) => {
                const { target } = event;
                if (
                  !(await act("PUT", "/api/settings", {
                    ...state.settings,
                    weekly: target.checked,
                  }))
                )
                  target.checked = !target.checked;
              },
            })
          ),
          row("Modelo", state.settings.model, editModel),
          row("Comprobar conexión", null, async () => {
            try {
              toast((await api("GET", "/api/health")).message);
            } catch (error) {
              toast(error.message);
            }
          })
        ),
        h(
          "p",
          { class: "footnote" },
          "Las ideas semanales se buscan desde el lunes, mientras el agente esté encendido."
        )
      ),
    ],
  ],
};

const shown = (field) =>
  (field.options ? CHANNELS[state.profile[field.key]][0] : state.profile[field.key]) ||
  "Sin rellenar";
function control(field, value) {
  if (field.options)
    return h(
      "select",
      { name: field.key },
      ...field.options.map(([id, label]) =>
        h("option", { value: id, selected: id === value }, label)
      )
    );
  return h(field.short ? "input" : "textarea", {
    name: field.key,
    maxlength: field.max,
    required: field.required,
    value: value ?? "",
    autocomplete: "off",
  });
}
const labelled = (field, value) =>
  h(
    "label",
    { class: "field" },
    h("span", {}, field.label),
    control(field, value),
    field.help && h("small", {}, field.help)
  );

function editField(field) {
  openSheet(field.label, () => [
    h(
      "form",
      {
        onsubmit: async (event) => {
          event.preventDefault();
          const value = event.target.elements[field.key].value;
          if (
            await act("PUT", "/api/profile", { ...state.profile, [field.key]: value }, "Guardado")
          )
            sheet.close();
        },
      },
      labelled(field, state.profile[field.key]),
      h("button", { class: "button primary" }, "Guardar")
    ),
  ]);
}
function editModel() {
  const field = {
    key: "model",
    label: "Modelo",
    max: 200,
    required: true,
    short: true,
    help: "«auto» deja que OmniRoute elija. También puedes escribir el nombre de un modelo o de un combo.",
  };
  openSheet("Modelo", () => [
    h(
      "form",
      {
        onsubmit: async (event) => {
          event.preventDefault();
          if (
            await act(
              "PUT",
              "/api/settings",
              { ...state.settings, model: event.target.elements.model.value },
              "Guardado"
            )
          )
            sheet.close();
        },
      },
      labelled(field, state.settings.model),
      h("button", { class: "button primary" }, "Guardar")
    ),
  ]);
}

/* ---------- First run and login ---------- */

const STEPS = [
  [
    "Háblame de tu marca",
    "Con esto escribiré textos que solo podrías firmar tú.",
    ["name", "about"],
  ],
  ["¿Para quién escribimos?", "Cuanto más concreto, mejores ideas.", ["audience", "goal"]],
  [
    "¿Cómo suenas?",
    "Todo esto es opcional y lo puedes cambiar luego en Marca.",
    ["examples", "banned", "channel"],
  ],
];
function renderOnboarding() {
  onboarding ??= { step: 0, values: { channel: "instagram", language: "Español" } };
  const { step, values } = onboarding;
  const [title, intro, keys] = STEPS[step];
  const last = step === STEPS.length - 1;
  const form = h(
    "form",
    {
      class: "welcome",
      onsubmit: async (event) => {
        event.preventDefault();
        remember(form);
        if (!last) onboarding.step++;
        else if (await act("PUT", "/api/profile", values)) onboarding = null;
        render();
        scrollTo(0, 0);
      },
    },
    h(
      "div",
      { class: "steps", role: "img", "aria-label": `Paso ${step + 1} de ${STEPS.length}` },
      ...STEPS.map((_, i) => h("i", { class: i <= step ? "done" : "" }))
    ),
    h("h1", {}, title),
    h("p", {}, intro),
    ...keys.map((key) =>
      labelled(
        FIELDS.find((field) => field.key === key),
        values[key]
      )
    ),
    h(
      "div",
      { class: "actions" },
      h("button", { class: "button primary" }, last ? "Guardar y buscar ideas" : "Continuar"),
      step > 0 &&
        button("Atrás", () => {
          remember(form);
          onboarding.step--;
          render();
        })
    )
  );
  view.replaceChildren(form);
}
function remember(form) {
  Object.assign(onboarding.values, Object.fromEntries(new FormData(form)));
}
function showLogin() {
  clearTimeout(pollTimer);
  if (sheet.open) sheet.close();
  $("tabs").hidden = true;
  const input = h("input", { type: "password", autocomplete: "current-password", required: true });
  view.replaceChildren(
    h(
      "form",
      {
        class: "welcome",
        onsubmit: async (event) => {
          event.preventDefault();
          try {
            await api("POST", "/api/login", { password: input.value });
            state = null;
            await load();
          } catch (error) {
            toast(error.message);
          }
        },
      },
      h("h1", {}, "Tu agente de contenido"),
      h("p", {}, "Escribe la contraseña que pusiste al encenderlo."),
      h("label", { class: "field" }, h("span", {}, "Contraseña"), input),
      h("button", { class: "button primary" }, "Entrar")
    )
  );
}

function render() {
  const tabs = $("tabs");
  tabs.hidden = !state.profile;
  if (!state.profile) {
    if (!view.querySelector("form.welcome .steps") || onboarding?.drawn !== onboarding?.step) {
      renderOnboarding();
      onboarding.drawn = onboarding.step;
    }
    return;
  }
  const focused = view.contains(document.activeElement) && document.activeElement !== view;
  view.replaceChildren(
    ...[
      state.demo &&
        h(
          "p",
          { class: "demo" },
          "Demostración con una panadería inventada. Los textos son de ejemplo y no se guarda nada."
        ),
      ...TABS[tab][1](),
    ].filter(Boolean)
  );
  if (focused) view.focus({ preventScroll: true });
  const waiting = withStatus(["review"]).length;
  tabs.replaceChildren(
    ...Object.entries(TABS).map(([id, [label]]) =>
      h(
        "button",
        { type: "button", "aria-current": id === tab ? "page" : null, onclick: goTo(id) },
        icon(id),
        label,
        id === "content" &&
          waiting > 0 &&
          h(
            "span",
            { class: "badge" },
            String(waiting),
            h("span", { hidden: true }, " por revisar")
          )
      )
    )
  );
}

document.addEventListener("visibilitychange", () => {
  if (state && !document.hidden) load();
});
load();
