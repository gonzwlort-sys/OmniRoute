import { CHANNELS, countCharacters } from "./channels.mjs";

const CLICHES = [
  "en el mundo actual",
  "en un mundo donde",
  "en la era digital",
  "sumérgete en",
  "lleva tu negocio al siguiente nivel",
  "al siguiente nivel",
  "descubre el poder de",
  "no es solo",
  "desbloquea",
  "potencia tu",
  "marca la diferencia",
  "sin más dilación",
];

/** Lowercase without accents, keeping ñ so that «año» and «ano» stay different words. */
export function normalize(text) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/n\u0303/g, "ñ")
    .replace(/[\u0300-\u036f]/g, "");
}

const isWordChar = (char) => char !== undefined && /[\p{L}\p{N}]/u.test(char);

/** Whole-word search without building a regular expression from user input. */
export function containsPhrase(text, phrase) {
  const haystack = normalize(text).replace(/\s+/g, " ");
  const needle = normalize(phrase).replace(/\s+/g, " ").trim();
  if (!needle) return false;
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    const before = haystack[index - 1];
    const after = haystack[index + needle.length];
    const startsClean = !isWordChar(needle[0]) || !isWordChar(before);
    const endsClean = !isWordChar(needle.at(-1)) || !isWordChar(after);
    if (startsClean && endsClean) return true;
    index = haystack.indexOf(needle, index + 1);
  }
  return false;
}

export function bannedPhrases(profile) {
  return (profile?.banned ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

/** `error` blocks approval; `warning` is only advice. */
export function checkText(text, channelId, profile) {
  const channel = CHANNELS[channelId];
  const found = [];
  if (!text.trim()) found.push({ level: "error", message: "El texto está vacío." });

  const length = countCharacters(text, channelId);
  if (length > channel.limit) {
    found.push({
      level: "error",
      message: `Sobran ${length - channel.limit} caracteres para ${channel.label} (máximo ${channel.limit}).`,
    });
  }
  for (const phrase of bannedPhrases(profile)) {
    if (containsPhrase(text, phrase)) {
      found.push({
        level: "error",
        message: `Usa «${phrase}», que está en tu lista de prohibidas.`,
      });
    }
  }
  if (/\[\s*completar/i.test(text)) {
    found.push({
      level: "error",
      message: "Falta un dato que solo tú sabes. Busca [COMPLETAR] en el texto y cámbialo.",
    });
  }
  const hashtags = text.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? [];
  if (hashtags.length > channel.maxHashtags) {
    found.push({
      level: "warning",
      message: `Lleva ${hashtags.length} hashtags; para ${channel.label} recomendamos ${channel.maxHashtags} como mucho.`,
    });
  }
  for (const cliche of CLICHES) {
    if (containsPhrase(text, cliche)) {
      found.push({ level: "warning", message: `«${cliche}» suena a frase hecha.` });
    }
  }
  return found;
}
