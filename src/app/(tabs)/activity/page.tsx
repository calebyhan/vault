import type { Metadata } from "next";
import { TabPage } from "@/components/layout/TabPage";

export const metadata: Metadata = { title: "Activity – Vault" };

export default function ActivityPage() {
  return <TabPage title="Activity" intro="Every transaction shows up here once a bank is linked." />;
}
