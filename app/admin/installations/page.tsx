"use client";

import { useState, useEffect, useCallback } from "react";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { useTranslations } from "@/hooks/use-translations";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { ArrowLeft, Trash2, HardDrive, Music, Plus, Star } from "lucide-react";
import Link from "next/link";

interface InstallationData {
  id: string;
  name: string;
  path: string | null;
  isDefault: boolean;
  createdAt: string;
  songCount: number;
}

function InstallationsContent() {
  const { t } = useTranslations();
  const [installations, setInstallations] = useState<InstallationData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [defaultingId, setDefaultingId] = useState<string | null>(null);

  const fetchInstallations = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch("/api/admin/installations");
      if (response.ok) {
        const data = await response.json();
        setInstallations(data.installations);
      } else {
        toast.error(t("admin.installations.fetchError"));
      }
    } catch {
      toast.error(t("admin.installations.fetchError"));
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data loaded on mount/change; the loader's synchronous loading flag is intentional
    fetchInstallations();
  }, [fetchInstallations]);

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      const response = await fetch(`/api/admin/installations/${id}`, {
        method: "DELETE",
      });

      if (response.ok) {
        setInstallations(installations.filter((i) => i.id !== id));
        toast.success(t("admin.installations.deleted"));
      } else {
        toast.error(t("admin.installations.deleteError"));
      }
    } catch {
      toast.error(t("admin.installations.deleteError"));
    } finally {
      setDeletingId(null);
    }
  };

  const handleToggleDefault = async (inst: InstallationData) => {
    const isDefault = !inst.isDefault;
    setDefaultingId(inst.id);
    try {
      const response = await fetch(`/api/admin/installations/${inst.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isDefault }),
      });
      if (response.ok) {
        // Only one installation is the default: setting one clears the others.
        setInstallations((prev) =>
          prev.map((i) => ({
            ...i,
            isDefault: i.id === inst.id ? isDefault : isDefault ? false : i.isDefault,
          })),
        );
        toast.success(
          t(isDefault ? "admin.installations.defaultSet" : "admin.installations.defaultCleared", {
            name: inst.name,
          }),
        );
      } else {
        toast.error(t("admin.installations.defaultError"));
      }
    } catch {
      toast.error(t("admin.installations.defaultError"));
    } finally {
      setDefaultingId(null);
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" asChild aria-label={t("a11y.goBack")}>
          <Link href="/admin">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="flex flex-1 items-center gap-3">
          <div className="flex items-center justify-center h-10 w-10 rounded-lg bg-primary/10">
            <HardDrive className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold leading-none">
              {t("admin.installations.title")}
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              {t("admin.installations.totalInstallations", {
                count: installations.length,
              })}
            </p>
          </div>
        </div>
        <Button asChild size="sm">
          <Link href="/admin/cache-deserializer">
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">
              {t("installationSelector.addInstallation")}
            </span>
          </Link>
        </Button>
      </div>

      <Card>
        <CardHeader />
        <CardContent>
          {isLoading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((i) => (
                <Skeleton key={`skeleton-${i}`} className="h-16 w-full" />
              ))}
            </div>
          ) : installations.length === 0 ? (
            <p className="text-center text-muted-foreground py-8">
              {t("admin.installations.noInstallations")}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("admin.installations.name")}</TableHead>
                  <TableHead>{t("admin.installations.songs")}</TableHead>
                  <TableHead>{t("admin.installations.created")}</TableHead>
                  <TableHead className="text-right">
                    {t("admin.actions")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {installations.map((inst) => (
                  <TableRow key={inst.id}>
                    <TableCell>
                      <Link
                        href={`/admin/installations/${inst.id}`}
                        className="flex items-center gap-3 hover:underline"
                      >
                        <div className="flex items-center justify-center h-8 w-8 rounded-lg bg-primary/10">
                          <HardDrive className="h-4 w-4 text-primary" />
                        </div>
                        <div>
                          <p className="font-medium flex items-center gap-2">
                            {inst.name}
                            {inst.isDefault && (
                              <Badge variant="outline">
                                {t("admin.installations.default")}
                              </Badge>
                            )}
                          </p>
                          {inst.path && (
                            <p className="text-sm text-muted-foreground truncate max-w-xs">
                              {inst.path}
                            </p>
                          )}
                        </div>
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="secondary"
                        className="flex items-center gap-1 w-fit"
                      >
                        <Music className="h-3 w-3" />
                        {inst.songCount}
                      </Badge>
                    </TableCell>
                    <TableCell>{formatDate(inst.createdAt)}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={defaultingId === inst.id}
                        onClick={() => handleToggleDefault(inst)}
                        aria-pressed={inst.isDefault}
                        aria-label={t(
                          inst.isDefault
                            ? "admin.installations.unsetDefault"
                            : "admin.installations.setDefault",
                        )}
                        title={t(
                          inst.isDefault
                            ? "admin.installations.unsetDefault"
                            : "admin.installations.setDefault",
                        )}
                      >
                        <Star
                          className={`h-4 w-4 ${inst.isDefault ? "fill-primary text-primary" : "text-muted-foreground"}`}
                        />
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={deletingId === inst.id}
                            aria-label={t("a11y.deleteInstallation")}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>
                              {t("admin.installations.deleteConfirm")}
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                              {t("admin.installations.deleteWarning", {
                                name: inst.name,
                              })}
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>
                              {t("admin.cancel")}
                            </AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => handleDelete(inst.id)}
                              variant="destructive"
                            >
                              {t("admin.installations.deleteInstallation")}
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function AdminInstallationsPage() {
  return (
    <ProtectedRoute requiredRole="admin">
      <InstallationsContent />
    </ProtectedRoute>
  );
}
