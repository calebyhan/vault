import type { Metadata } from "next";
import { TabPage } from "@/components/layout/TabPage";

export const metadata: Metadata = { title: "Accounts – Vault" };

export default function AccountsPage() {
  return <TabPage title="Accounts" intro="No banks linked yet. Linking a bank isn’t available yet." />;
}
