import type { Metadata } from "next";
import Header from "@/components/layout/Header";
import BackgroundOrbs from "@/components/layout/BackgroundOrbs";
import Footer from "@/components/layout/Footer";

// Shared events are private: keep them out of search engines.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function SharedEventLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <BackgroundOrbs />
      <Header />
      <main className="container mx-auto px-4 py-8">{children}</main>
      <Footer />
    </div>
  );
}
