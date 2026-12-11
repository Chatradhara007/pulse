import { Kitchen } from "./kitchen";

export const metadata = { title: "Kitchen", robots: { index: false, follow: false } };

export default async function KitchenPage({ params }: PageProps<"/kitchen/[token]">) {
  const { token } = await params;
  return <Kitchen token={token} />;
}
