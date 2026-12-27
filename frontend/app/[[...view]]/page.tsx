import { notFound, redirect } from "next/navigation";

const views = ["login", "dashboard", "monitoring", "devices", "alerts", "alert-analysis", "incidents", "sla", "reports", "users", "collectors", "tenant-settings", "notifications", "notification-log"];

export const dynamicParams = false;

export function generateStaticParams() {
  return [{ view: [] }, ...views.map((view) => ({ view: [view] }))];
}

export default async function Page({ params }: { params: Promise<{ view?: string[] }> }) {
  const { view = [] } = await params;
  if (view.length === 0) redirect("/dashboard");
  if (view.length !== 1 || !views.includes(view[0])) notFound();
  return null;
}
