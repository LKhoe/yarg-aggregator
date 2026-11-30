import { redirect } from "next/navigation";

// Moved: the name review is now a tab of /admin/decisions.
export default function AdminNamesPage() {
  redirect("/admin/decisions");
}
