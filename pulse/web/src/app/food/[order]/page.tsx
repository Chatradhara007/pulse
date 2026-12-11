import { OrderTracker } from "./tracker";

export const metadata = { title: "Your food order" };

export default async function OrderPage({ params, searchParams }: PageProps<"/food/[order]">) {
  const { order } = await params;
  const sp = await searchParams;
  const code = typeof sp.code === "string" ? sp.code : "";
  return (
    <div className="mx-auto max-w-lg">
      <OrderTracker order={order} code={code} payFirst={sp.pay === "1"} />
    </div>
  );
}
