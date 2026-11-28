import { NotAllowed } from "@/components/not-allowed";
import { getWhoami } from "@/lib/auth";
import { AdminTabs } from "./tabs";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const me = await getWhoami();
  if (!me.is_admin) return <NotAllowed role="admin" signedIn={me.signed_in} />;
  return (
    <div className="lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-8">
      <AdminTabs />
      <div className="min-w-0 space-y-6">{children}</div>
    </div>
  );
}
