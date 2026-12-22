import { locale, signal } from "nsh";
import { en } from "./messages/en";
import { ja } from "./messages/ja";
import { ko } from "./messages/ko";

export const LANGUAGES = [
  { id: "zh-Hans", autonym: "简体中文" },
  { id: "en", autonym: "English" },
  { id: "ja", autonym: "日本語" },
  { id: "ko", autonym: "한국어" },
] as const;

export type Language = (typeof LANGUAGES)[number]["id"];

const catalogs: Record<string, Record<string, unknown>> = { en, ja, ko };

export function resolveLanguage(choice: string): Language {
  if (choice === "zh-Hans" || choice === "en" || choice === "ja" || choice === "ko") return choice;
  const tag = String(locale() ?? "en").toLowerCase();
  if (tag.startsWith("ja")) return "ja";
  if (tag.startsWith("ko")) return "ko";
  if (tag.startsWith("zh")) return "zh-Hans";
  return "en";
}

export const language = signal<Language>(resolveLanguage("auto"));
export const languageChoice = signal("auto");

export function setLanguageChoice(choice: string) {
  languageChoice.set(choice || "auto");
  language.set(resolveLanguage(choice || "auto"));
}

function fill(text: string, args: Array<string | number>) {
  return text.replace(/\{(\d+)\}/g, (_, index) => String(args[Number(index)] ?? ""));
}

function sourceText(key: string) {
  return key.replace(/^[a-z][a-z-]*\|/, "");
}

export function tr(key: string, ...args: Array<string | number>): string {
  const lang = language();
  if (lang === "zh-Hans") return fill(sourceText(key), args);
  const entry = catalogs[lang]?.[key];
  if (typeof entry === "string") return fill(entry, args);
  if (entry && typeof entry === "object" && "other" in entry) {
    const plural = entry as { one?: string; other: string };
    const count = typeof args[0] === "number" ? args[0] : Number(args[0]);
    return fill(count === 1 && plural.one ? plural.one : plural.other, args);
  }
  const fallback = catalogs.en?.[key];
  if (typeof fallback === "string") return fill(fallback, args);
  return fill(sourceText(key), args);
}
