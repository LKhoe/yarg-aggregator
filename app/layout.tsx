import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { TranslationProvider } from "@/contexts/TranslationContext";
import { AuthProvider } from "@/contexts/AuthContext";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { ServiceWorkerRegistration } from "@/components/pwa/ServiceWorkerRegistration";
import { Metrics } from "@/app/components/Metrics";
import { getMessages, getLocale } from "next-intl/server";
import type { Locale } from "@/lib/i18n-locales";
import { getMetadataBase } from "@/lib/public-metadata";
import { REDUCE_EFFECTS_INIT_SCRIPT } from "@/lib/visual-effects";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  // Resolves relative og:image / canonical URLs; same env var the auth client uses.
  metadataBase: getMetadataBase(),
  title: "YARG Aggregator - Music Chart Library",
  description:
    "Browse, search, and download music charts from multiple sources for YARG (Yet Another Rhythm Game). Create collections and share with other players.",
  keywords: [
    "YARG",
    "rhythm game",
    "music charts",
    "enchor",
    "rhythmverse",
    "guitar hero",
    "clone hero",
  ],
  authors: [{ name: "YARG Aggregator" }],
  openGraph: {
    title: "YARG Aggregator",
    description: "Your ultimate music chart library for YARG",
    type: "website",
  },
  ...(process.env.GOOGLE_SITE_VERIFICATION && {
    verification: {
      google: process.env.GOOGLE_SITE_VERIFICATION,
    },
  }),
  manifest: "/manifest.json",
  icons: {
    icon: "/icons/icon-192.png",
    // iOS also probes /apple-touch-icon.png at the root, so serve it there
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const messages = await getMessages();
  const locale = await getLocale();

  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        {/* Applies "reduce visual effects" before the first paint */}
        <script dangerouslySetInnerHTML={{ __html: REDUCE_EFFECTS_INIT_SCRIPT }} />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta
          name="apple-mobile-web-app-status-bar-style"
          content="black-translucent"
        />
        <meta name="apple-mobile-web-app-title" content="YargAggregator" />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
          <ThemeProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange
          >
            <AuthProvider>
              <MotionProvider>
                <TranslationProvider
                  initialLocale={locale as Locale}
                  initialMessages={messages as Record<string, unknown>}
                >
                  {children}
                </TranslationProvider>
              </MotionProvider>
            </AuthProvider>
            <Toaster />
          </ThemeProvider>
        <ServiceWorkerRegistration />
        <Metrics />
      </body>
    </html>
  );
}
