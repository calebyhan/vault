import type { Metadata } from "next";
import { TabPage } from "@/components/layout/TabPage";

export const metadata: Metadata = { title: "Recurring – Vault" };

export default function RecurringPage() {
  return <TabPage title="Recurring" intro="Subscriptions, bills and income show up here once a bank is linked." />;
}
