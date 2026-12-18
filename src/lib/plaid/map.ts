import type { Plaid } from "plaid";
import { merchantKey } from "@/lib/finance/merchant-key";

type Transaction = Plaid.Transaction;

/** One row of apply_transactions_sync's p_added / p_modified arrays (see migration 003). */
export type ApplyRow = {
  plaid_transaction_id: string;
  plaid_account_id: string;
  pending_transaction_id: string | null;
  pending: boolean;
  date: string;
  authorized_date: string | null;
  amount: number;
  merchant_name: string | null;
  name: string | null;
  merchant_key: string | null;
  pfc_primary: string | null;
  pfc_detailed: string | null;
  pfc_confidence: string | null;
  location: { city?: string; region?: string; country?: string; lat?: number; lon?: number } | null;
};

function compactLocation(location: Transaction["location"] | null | undefined): ApplyRow["location"] {
  if (!location) return null;
  const picked = {
    city: location.city ?? undefined,
    region: location.region ?? undefined,
    country: location.country ?? undefined,
    lat: location.lat ?? undefined,
    lon: location.lon ?? undefined,
  };
  const present = Object.fromEntries(Object.entries(picked).filter(([, value]) => value !== undefined));
  return Object.keys(present).length > 0 ? (present as ApplyRow["location"]) : null;
}

export function toApplyRow(tx: Transaction): ApplyRow {
  const pfc = tx.personal_finance_category;
  return {
    plaid_transaction_id: tx.transaction_id,
    plaid_account_id: tx.account_id,
    pending_transaction_id: tx.pending_transaction_id ?? null,
    pending: tx.pending,
    date: tx.date,
    authorized_date: tx.authorized_date ?? null,
    // A JSON number keeps Plaid's decimal text exactly (12.99 → "12.99"); Postgres stores it as numeric.
    amount: tx.amount,
    merchant_name: tx.merchant_name ?? null,
    name: tx.name ?? null,
    merchant_key: merchantKey(tx.merchant_name ?? tx.name),
    pfc_primary: pfc?.primary ?? null,
    pfc_detailed: pfc?.detailed ?? null,
    pfc_confidence: pfc?.confidence_level ?? null,
    location: compactLocation(tx.location),
  };
}
