"use client";

import { Suspense } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Scale } from "lucide-react";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { useTranslations } from "@/hooks/use-translations";
import { Button } from "@/components/ui/button";

const loading = () => <div className="animate-pulse bg-muted h-32 rounded-lg" />;
const NameReview = dynamic(() => import("@/components/admin/NameReview"), { loading, ssr: false });
const OriginReview = dynamic(() => import("@/components/admin/OriginReview"), { loading, ssr: false });

const TABS = ["names", "origin"] as const;
type Tab = (typeof TABS)[number];

function DecisionsContent() {
  const { t } = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab: Tab = params.get("tab") === "origin" ? "origin" : "names";

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" asChild aria-label={t("a11y.goBack")}>
          <Link href="/admin">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center h-10 w-10 rounded-lg bg-primary/10">
            <Scale className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold leading-none">{t("admin.decisions.title")}</h1>
            <p className="text-sm text-muted-foreground mt-0.5">{t("admin.decisions.description")}</p>
          </div>
        </div>
      </div>

      <div className="flex gap-1 border-b" role="tablist">
        {TABS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={k === tab}
            onClick={() => router.replace(k === "names" ? pathname : `${pathname}?tab=${k}`, { scroll: false })}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
              k === tab ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {t(`admin.decisions.tabs.${k}`)}
          </button>
        ))}
      </div>

      {tab === "names" ? <NameReview /> : <OriginReview />}
    </div>
  );
}

export default function AdminDecisionsPage() {
  return (
    <ProtectedRoute requiredRole="admin">
      <Suspense>
        <DecisionsContent />
      </Suspense>
    </ProtectedRoute>
  );
}
