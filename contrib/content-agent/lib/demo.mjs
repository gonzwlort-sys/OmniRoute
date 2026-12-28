import { emptyData, weekKey } from "./engine.mjs";

// Invented bakery used only by the demonstration mode.
const IDEAS = [
  [
    "Por qué el pan de ayer hace mejores tostadas",
    "Explicar qué le pasa a la miga en 24 horas y a qué grosor cortarla.",
    "Mucha gente tira pan que aún está en su mejor momento para otra cosa.",
  ],
  [
    "Lo que hacemos mientras duermes",
    "Contar una madrugada en el obrador, de encender el horno a abrir la puerta.",
    "Tus vecinos ven el pan, pero nunca han visto quién lo hace ni a qué hora.",
  ],
  [
    "¿Congelar el pan lo estropea?",
    "Responder con un método de tres pasos: cortar, bolsa cerrada, directo a la tostadora.",
    "Es una duda habitual en el mostrador y ahorra desperdicio.",
  ],
  [
    "No hacemos veinte tipos de pan",
    "Defender una carta corta y contar qué se gana al repetir cada día lo mismo.",
    "Tomar postura ayuda a que te recuerden por algo concreto.",
  ],
  [
    "Cómo pedir la hogaza que necesitas",
    "Relacionar el tamaño con cuántos sois y cuántos días queréis que dure.",
    "Quita la vergüenza de preguntar a quien viene por primera vez.",
  ],
];
const TEXTS = [
  "El pan de ayer no está peor. Está listo para otra cosa.\n\nAl día siguiente la miga ha perdido algo de agua, y por eso se tuesta en lugar de cocerse por dentro. Córtala de un dedo de ancho, tostadora fuerte y poco rato.\n\nSi te queda media hogaza en casa, mañana desayunas mejor que hoy.\n\n#masamadre #pandeverdad #desayunos",
  "A las cuatro el barrio está a oscuras y nosotros ya hemos encendido el horno.\n\nPrimero salen las hogazas grandes, que llevan toda la noche reposando. Después, las barras. Cuando subimos la persiana, el primer pan ya se ha enfriado lo justo para cortarlo.\n\nSi pasas temprano, asómate. Huele desde la esquina.\n\n#obrador #panaderiadebarrio #masamadre",
  "Congelar el pan no lo estropea. Congelarlo tarde, sí.\n\nHazlo el mismo día que lo compras: córtalo en rebanadas, mételo en una bolsa bien cerrada y sácale el aire. Cuando te apetezca, de la bolsa a la tostadora, sin descongelar.\n\nAsí una hogaza grande también sirve si vives solo.\n\n#masamadre #conservarpan #cocinaencasa",
  "Nos preguntan por qué no hacemos veinte tipos de pan.\n\nPorque hacemos pocos, todos los días. Repetir la misma masa nos deja notar cuándo va lenta, cuándo pide agua y cuándo hay que esperar.\n\nPreferimos que vuelvas por el mismo pan de siempre.\n\n#panaderiadebarrio #masamadre #oficio",
  "No hace falta saber de pan para pedirlo bien. Dinos dos cosas.\n\nCuántos sois en casa y cuántos días quieres que te dure. Con eso te decimos si te llevas media hogaza, una entera o si te la cortamos para congelar.\n\nPreguntar en el mostrador es gratis.\n\n#panaderiadebarrio #hogaza #masamadre",
];
const IMAGE = {
  description:
    "Una hogaza cortada sobre un paño claro, con una rebanada delante. Foto desde arriba, con luz de ventana por la izquierda.",
  alt: "Hogaza cortada sobre un paño claro con una rebanada delante",
};
const tagged = (prompt, tag) => prompt.split(`<${tag}>\n`)[1]?.split(`\n</${tag}>`)[0] ?? "";

/** Drops the paragraph before the hashtags, so asking for changes visibly shortens the piece. */
function shorten(text) {
  const paragraphs = text.split("\n\n");
  if (paragraphs.length > 2) paragraphs.splice(-2, 1);
  return paragraphs.join("\n\n");
}

export function createDemoLlm(delayMs = 1100) {
  const answers = {
    ideas: () => ({ ideas: IDEAS.map(([title, angle, reason]) => ({ title, angle, reason })) }),
    draft: (prompt) => {
      const [title] = tagged(prompt, "idea").split("\n");
      const index = IDEAS.findIndex((idea) => idea[0] === title);
      const text =
        TEXTS[index] ??
        `${title}\n\nEste es un texto de demostración. Con OmniRoute conectado, aquí verás la pieza escrita a partir de tu idea.`;
      return { text, image: IMAGE };
    },
    critique: () => ({ score: 9, issues: [] }),
    revise: (prompt) => ({
      text: shorten(tagged(prompt, "pieza")),
      changes: "He quitado un párrafo para ir antes al grano.",
      lesson: "Ve al grano: mejor un párrafo menos.",
    }),
    lesson: () => ({ lesson: "Prefiere frases cortas y sin exclamaciones." }),
  };
  const llm = async ({ task, prompt, schema }) => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return schema.parse(answers[task](prompt));
  };
  return llm;
}

export function demoData(now = new Date()) {
  const data = emptyData();
  const at = now.toISOString();
  const week = weekKey(now);
  data.profile = {
    name: "Masa Viva",
    about: "Panadería de barrio. Pan de masa madre hecho en el obrador, carta corta.",
    audience: "Vecinos que compran a diario y gente que está dejando el pan industrial.",
    topics: "Pan, conservación, vida en el obrador, desayunos",
    goal: "Que pasen por la tienda",
    tone: "Cercano, tranquilo y con humor seco. Tuteamos.",
    examples: "Hoy hay menos barras porque la masa ha ido lenta. Preferimos avisar a correr.",
    banned: "artesanal\ngourmet",
    avoid: "No hablar mal de otras panaderías. Nada de consejos médicos.",
    language: "Español",
    channel: "instagram",
  };
  data.ideas = IDEAS.map(([title, angle, reason], i) => ({
    id: `idea-${i}`,
    title,
    angle,
    reason,
    status: i === 0 ? "used" : "new",
    week,
    at,
  }));
  const base = {
    channel: "instagram",
    image: IMAGE,
    error: null,
    stage: null,
    createdAt: at,
    updatedAt: at,
  };
  data.drafts = [
    {
      ...base,
      id: "draft-0",
      ideaId: "idea-0",
      title: IDEAS[0][0],
      text: TEXTS[0],
      aiText: TEXTS[0],
      note: "He quitado una frase hecha y he acortado el cierre.",
      versions: [
        {
          text: TEXTS[0].replace(
            "Está listo para otra cosa.",
            "Descubre todo lo que puede hacer por ti."
          ),
          at,
        },
      ],
      status: "review",
    },
    {
      ...base,
      id: "draft-1",
      ideaId: "old-1",
      title: "La masa también tiene días lentos",
      text: "Hoy la masa ha ido despacio.\n\nCuando refresca, la levadura se toma su tiempo y nosotros con ella. Por eso esta mañana el pan ha salido más tarde.\n\nPreferimos que esperes diez minutos a que te lleves un pan a medias.\n\n#masamadre #obrador",
      aiText: "",
      note: null,
      versions: [],
      status: "approved",
      approvedAt: at,
    },
  ];
  data.drafts[1].aiText = data.drafts[1].text;
  data.lessons = [{ id: "lesson-0", text: "Tutea siempre y evita las exclamaciones.", at }];
  data.weekly = { lastWeek: week, lastAttempt: now.getTime() };
  return data;
}
