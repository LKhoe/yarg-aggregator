"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  isSupportedLocale,
  type Locale,
} from "@/lib/i18n-locales";

type Messages = Record<string, unknown>;

const loaders: Record<Locale, () => Promise<Messages>> = {
  en: () => import("../messages/en.json").then((m) => m.default),
  es: () => import("../messages/es.json").then((m) => m.default),
  fr: () => import("../messages/fr.json").then((m) => m.default),
  de: () => import("../messages/de.json").then((m) => m.default),
  ja: () => import("../messages/ja.json").then((m) => m.default),
  zh: () => import("../messages/zh.json").then((m) => m.default),
  "pt-BR": () => import("../messages/pt-BR.json").then((m) => m.default),
};

type TranslationValues = Record<string, string | number>;

interface TranslationContextType {
  t: (key: string, values?: TranslationValues) => string;
  locale: string;
  changeLanguage: (locale: string) => void;
  /** Always false: messages come from the server on first render. Kept for API compatibility. */
  loading: boolean;
}

const TranslationContext = createContext<TranslationContextType | undefined>(
  undefined,
);

interface TranslationProviderProps {
  children: ReactNode;
  initialLocale: Locale;
  initialMessages: Messages;
}

function hasLocaleCookie(): boolean {
  return document.cookie
    .split("; ")
    .some((c) => c.startsWith(`${LOCALE_COOKIE}=`));
}

function writeLocaleCookie(locale: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax`;
}

function readStoredLocale(): Locale | null {
  try {
    const stored = localStorage.getItem(LOCALE_COOKIE);
    return isSupportedLocale(stored) ? stored : null;
  } catch {
    return null;
  }
}

function storeLocale(locale: Locale) {
  try {
    localStorage.setItem(LOCALE_COOKIE, locale);
  } catch {
    // storage unavailable (private mode); the cookie is the source of truth
  }
}

export function TranslationProvider({
  children,
  initialLocale,
  initialMessages,
}: TranslationProviderProps) {
  const router = useRouter();
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const [messages, setMessages] = useState<Messages>(initialMessages);
  const requestId = useRef(0);

  const applyLocale = useCallback(
    async (target: Locale) => {
      const id = ++requestId.current;
      writeLocaleCookie(target);
      storeLocale(target);
      try {
        const next = await loaders[target]();
        if (id !== requestId.current) return;
        setMessages(next);
        setLocale(target);
      } catch (error) {
        console.error("Failed to load translations:", error);
      }
      // Re-render server components and <html lang> in the new locale
      router.refresh();
    },
    [router],
  );

  // Migration: a choice kept only in localStorage (before the cookie existed) wins once.
  // The old provider also stored its auto-detected fallback, which was "en" for every
  // pt-BR browser (it matched only the bare "pt"), so a stored "en" is not trusted as a
  // choice: the server's Accept-Language match stands and the user can still pick English.
  useEffect(() => {
    if (hasLocaleCookie()) return;
    const stored = readStoredLocale();
    if (stored && stored !== "en" && stored !== initialLocale) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-off migration of the stored choice on mount
      void applyLocale(stored);
    }
  }, [initialLocale, applyLocale]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const t = (key: string, values?: TranslationValues): string => {
    const keys = key.split(".");
    let value: unknown = messages;

    for (const k of keys) {
      value = (value as Record<string, unknown>)?.[k];
    }

    if (typeof value !== "string") {
      return key;
    }

    // Handle ICU message format placeholders like {count}, {name}, etc.
    if (values) {
      return value.replace(/\{(\w+)\}/g, (_, placeholder: string) => {
        return placeholder in values
          ? String(values[placeholder])
          : `{${placeholder}}`;
      });
    }

    return value;
  };

  const changeLanguage = (newLocale: string) => {
    if (isSupportedLocale(newLocale)) void applyLocale(newLocale);
  };

  const value = { t, locale, changeLanguage, loading: false };

  return (
    <TranslationContext.Provider value={value}>
      {children}
    </TranslationContext.Provider>
  );
}

export function useTranslations() {
  const context = useContext(TranslationContext);
  if (context === undefined) {
    throw new Error(
      "useTranslations must be used within a TranslationProvider",
    );
  }
  return context;
}
