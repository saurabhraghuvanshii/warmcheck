import type { Metadata } from "next";
import { ElderPage } from "@/components/ElderPage";

export const metadata: Metadata = {
  title: "Warm Check",
  robots: { index: false, follow: false },
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ElderPage token={token} />;
}
