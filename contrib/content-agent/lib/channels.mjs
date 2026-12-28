// `fold` is the approximate length shown before "ver más". Platforms do not publish it and it
// varies by device, so it only drives the preview and the prompt, never a blocking check.
export const CHANNELS = {
  instagram: {
    label: "Instagram",
    limit: 2200,
    fold: 125,
    guide:
      "Pie de foto. La primera frase debe funcionar sola. Párrafos cortos. Entre 3 y 5 hashtags concretos al final.",
    maxHashtags: 5,
  },
  linkedin: {
    label: "LinkedIn",
    limit: 3000,
    fold: 210,
    guide:
      "Publicación profesional en primera persona. Una sola idea, con un ejemplo concreto. Máximo 3 hashtags.",
    maxHashtags: 3,
  },
  facebook: {
    label: "Facebook",
    limit: 5000,
    fold: null,
    guide: "Tono cercano, entre 40 y 120 palabras. Sin hashtags o con uno como mucho.",
    maxHashtags: 2,
  },
  x: {
    label: "X",
    limit: 280,
    fold: null,
    guide: "Un único mensaje de menos de 280 caracteres. Sin hilo. Como mucho un hashtag.",
    maxHashtags: 1,
  },
  blog: {
    label: "Blog",
    limit: 20000,
    fold: null,
    guide:
      "Artículo de 500 a 900 palabras con título, entrada y subtítulos en líneas propias. Sin hashtags.",
    maxHashtags: 0,
  },
  email: {
    label: "Boletín",
    limit: 10000,
    fold: null,
    guide:
      "Correo de 150 a 300 palabras. La primera línea es «Asunto: …». Una sola llamada a la acción. Sin hashtags.",
    maxHashtags: 0,
  },
};

export const CHANNEL_IDS = Object.keys(CHANNELS);

export function countCharacters(text, channel) {
  if (channel !== "x") return [...text].length;
  // X counts every link as 23 and emoji or wide scripts as 2.
  const withoutLinks = text.replace(/https?:\/\/\S+/g, "");
  const links = (text.match(/https?:\/\/\S+/g) ?? []).length;
  let total = links * 23;
  for (const char of withoutLinks) total += char.codePointAt(0) > 0x10ff ? 2 : 1;
  return total;
}
