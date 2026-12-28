import { z } from "zod";
import { CHANNEL_IDS } from "./channels.mjs";

const line = (max) => z.string().trim().max(max);

export const profileSchema = z.object({
  name: line(80).min(1),
  about: line(2000).min(1),
  audience: line(1000).min(1),
  topics: line(1500).default(""),
  goal: line(500).default(""),
  tone: line(1000).default(""),
  examples: line(12000).default(""),
  banned: line(2000).default(""),
  avoid: line(2000).default(""),
  language: line(60).min(1).default("Español"),
  channel: z.enum(CHANNEL_IDS).default("instagram"),
});

export const settingsSchema = z.object({
  weekly: z.boolean(),
  model: line(200).min(1),
});

export const hintSchema = z.object({ hint: line(500).default("") });
export const ownIdeaSchema = z.object({ title: line(200).min(1), angle: line(1000).default("") });
export const reasonSchema = z.object({ reason: line(500).default("") });
export const feedbackSchema = z.object({ feedback: line(2000).min(1) });
export const editSchema = z.object({
  text: z.string().max(25000),
});
export const loginSchema = z.object({ password: z.string().min(1).max(500) });

// Model answers. Lengths are cut instead of rejected: a long reason is not worth a second paid call.
const answer = (max) =>
  z
    .string()
    .trim()
    .min(1)
    .transform((value) => value.slice(0, max));
const imageSchema = z.object({ description: answer(2000), alt: answer(500) });

export const ideasAnswer = z.object({
  ideas: z
    .array(z.object({ title: answer(200), angle: answer(1000), reason: answer(600) }))
    .min(1)
    .transform((ideas) => ideas.slice(0, 5)),
});
export const draftAnswer = z.object({ text: answer(25000), image: imageSchema });
export const critiqueAnswer = z.object({
  score: z.coerce.number().min(0).max(10),
  issues: z.array(answer(400)).default([]),
});
export const revisionAnswer = z.object({
  text: answer(25000),
  image: imageSchema.nullish(),
  changes: answer(600),
  lesson: z.string().trim().max(300).nullish(),
});
export const lessonAnswer = z.object({ lesson: z.string().trim().max(300).nullish() });
