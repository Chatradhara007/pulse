import { NotAllowed } from "@/components/not-allowed";
import { getWhoami } from "@/lib/auth";
import { AdminTabs } from "./tabs";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const me = await getWhoami();
  if (!me.is_admin) return <NotAllowed role="admin" signedIn={me.signed_in} />;
  return (
    <div className="space-y-6">
      <AdminTabs />
      {children}
    </div>
  );
}
