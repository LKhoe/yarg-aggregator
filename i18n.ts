import { getRequestConfig } from "next-intl/server";
import { cookies, headers } from "next/headers";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  isSupportedLocale,
  matchAcceptLanguage,
  type Locale,
} from "@/lib/i18n-locales";

export default getRequestConfig(async () => {
  const cookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  let locale: Locale;
  if (isSupportedLocale(cookie)) {
    locale = cookie;
  } else {
    locale =
      matchAcceptLanguage((await headers()).get("accept-language")) ??
      DEFAULT_LOCALE;
  }

  return {
    locale,
    // locale is validated against the supported list above
    messages: (await import(`./messages/${locale}.json`)).default,
  };
});
