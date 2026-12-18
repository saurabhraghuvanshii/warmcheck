import type { Metadata } from "next";
import { FamilyPage } from "@/components/FamilyPage";

export const metadata: Metadata = {
  title: "Warm Check family page",
  robots: { index: false, follow: false },
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <FamilyPage token={token} />;
}
