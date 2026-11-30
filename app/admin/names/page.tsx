"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { ArrowLeft, Combine } from "lucide-react";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { useTranslations } from "@/hooks/use-translations";
import { Button } from "@/components/ui/button";

const NameReview = dynamic(() => import("@/components/admin/NameReview"), {
  loading: () => <div className="animate-pulse bg-muted h-32 rounded-lg" />,
  ssr: false,
});

function NamesContent() {
  const { t } = useTranslations();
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
            <Combine className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold leading-none">{t("admin.names.title")}</h1>
            <p className="text-sm text-muted-foreground mt-0.5">{t("admin.names.description")}</p>
          </div>
        </div>
      </div>
      <NameReview />
    </div>
  );
}

export default function AdminNamesPage() {
  return (
    <ProtectedRoute requiredRole="admin">
      <NamesContent />
    </ProtectedRoute>
  );
}
