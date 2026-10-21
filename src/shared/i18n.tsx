/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import english from "./locales/en";
import { platformEnglish } from "./locales/platform";
import { syncNativeLocale } from "../infrastructure/platform/localeService";

export type Locale = "zh-CN" | "en";
type Params = Record<string, string | number>;
type Translator = (source: string, params?: Params) => string;
interface Language { t: Translator; locale: Locale; setLocale(locale: Locale): void }
const interpolate = (source = "", params?: Params) => source.replace(/\{(\w+)\}/g, (match, key: string) => String(params?.[key] ?? match));
// Native services return human-readable messages rather than error codes. Match
// only our known templates; unknown diagnostics remain intact for debugging.
const nativeMessagePrefixes = ["反馈快照已更新：", "创建 v11 一致安全副本失败：", "计划包 JSON 无效：", "计划操作失败："];
const messageTemplates = Object.entries(english).filter(([source]) => /\{\w+\}/.test(source) && (Object.hasOwn(platformEnglish, source) || source.includes("。") || nativeMessagePrefixes.some((prefix) => source.startsWith(prefix)))).map(([source, translation]) => {
  const names: string[] = [];
  const pattern = source.split(/(\{\w+\})/).map((part) => {
    const parameter = /^\{(\w+)\}$/.exec(part);
    if (parameter) { names.push(parameter[1]); return "([\\s\\S]*?)"; }
    return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }).join("");
  return { pattern: new RegExp(`^${pattern}$`), translation, names, platform: Object.hasOwn(platformEnglish, source) };
});
function translate(source: string, locale: Locale, params?: Params, depth = 0, diagnosticOnly = false): string {
  if (locale !== "en") return interpolate(source, params);
  const dictionary = diagnosticOnly ? platformEnglish : english;
  if (Object.hasOwn(dictionary, source)) return interpolate(dictionary[source], params);
  if (!params && depth < 4) for (const template of messageTemplates) {
    if (diagnosticOnly && !template.platform) continue;
    const match = template.pattern.exec(source);
    if (match) return interpolate(template.translation, Object.fromEntries(template.names.map((name, index) => [name, template.platform && ["stage", "detail", "error"].includes(name) ? translate(match[index + 1], locale, undefined, depth + 1, true) : match[index + 1]])));
  }
  return interpolate(source, params);
}
const fallback: Language = { t: interpolate, locale: "zh-CN", setLocale: () => {} };
const LanguageContext = createContext<Language>(fallback);
function savedLocale(): Locale {
  try { return localStorage.getItem("scheduleos.locale") === "en" ? "en" : "zh-CN"; } catch { return "zh-CN"; }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, updateLocale] = useState<Locale>(savedLocale);
  const setLocale = useCallback((next: Locale) => {
    updateLocale(next);
    try { localStorage.setItem("scheduleos.locale", next); } catch { /* Storage can be unavailable; language still changes for this session. */ }
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
    // A menu failure must not discard an editor or prevent changing React UI.
    void syncNativeLocale(locale).catch((error: unknown) => console.warn("Native interface language synchronization failed", error));
  }, [locale]);
  useEffect(() => {
    const sync = (event: StorageEvent) => { if (event.key === "scheduleos.locale") updateLocale(event.newValue === "en" ? "en" : "zh-CN"); };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const t = useCallback<Translator>((source, params) => translate(source, locale, params), [locale]);
  const value = useMemo(() => ({ t, locale, setLocale }), [t, locale, setLocale]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useI18n(): Language { return useContext(LanguageContext); }
