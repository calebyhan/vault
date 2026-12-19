import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatResult } from "@/lib/ai/llm";
import { createTestUser, deleteTestUser, localAdmin } from "@/test/db";
import { collegeStudent } from "@/test/scenario";
import { seedScenario } from "@/test/seed-scenario";
import { runRecaps } from "../recap";

// Layer 3: the recap step of the notifications tick against the seeded scenario. The scenario's
// Items last synced Fri Dec 18 17:00Z; the recap for the week of Dec 14 is due Mon Dec 21 08:00 EST.
// Other users may be in the database (the E2E seed), so assertions look at this user only.

let db: SupabaseClient;
let userId: string;
const scenario = collegeStudent();

const SUNDAY_NIGHT = new Date("2026-12-21T04:00:00Z"); // Sun 23:00 EST: last week's recap isn't due yet
const MONDAY_9AM = new Date("2026-12-21T14:00:00Z");
const WEDNESDAY_8AM = new Date("2026-12-23T13:00:00Z");

// Hand-checked in recap-template.test.ts: the same facts give the same text from the database.
const DEC_14_TEMPLATE =
  "You spent $464 last week, 349% above your usual $103. " +
  "Travel came to $310, where a usual week has none. " +
  "Shopping came to $92, where a usual week has none. " +
  "Food and drink came to $62, 40% under its usual $103. " +
  "Your Amex payment is due Monday.";

const GOOD_LLM =
  "Last week came to $464, about 349% above your usual $103 for everyday spending. " +
  "Most of it was travel: a $310 charge at Skyward Air, in a category that's usually empty. " +
  "Shopping added $92, all at Campus Bookstore across two charges, while food and drink came in lighter " +
  "at $62, 40% under its usual $103. Your Amex payment is due Monday.";

async function markSynced(at: Date) {
  const { error } = await db.from("plaid_items").update({ last_synced_at: at.toISOString() }).eq("user_id", userId);
  if (error) throw error;
}

async function recaps() {
  const { data, error } = await db
    .from("ai_recaps")
    .select("week_start, status, body, source, model, prompt_version, facts, regenerations")
    .eq("user_id", userId)
    .order("week_start");
  if (error) throw error;
  return data;
}

async function recapAlerts() {
  const { data, error } = await db.from("alerts").select("dedupe_key, payload, pushed_at").eq("user_id", userId).eq("type", "weekly_recap");
  if (error) throw error;
  return data;
}

beforeEach(async () => {
  db = localAdmin();
  if (userId) await deleteTestUser(db, userId);
  userId = await createTestUser(db);
  await seedScenario(db, userId, scenario);
});

afterAll(async () => {
  if (userId) await deleteTestUser(db, userId);
});

describe("runRecaps", () => {
  it("does nothing before 08:00 Monday", async () => {
    await runRecaps({ db, now: () => SUNDAY_NIGHT, llm: null });
    // The recap due on Sunday night is the week before last, written by now in real life.
    expect((await recaps()).map((r) => r.week_start)).not.toContain("2026-12-14");
  });

  it("waits on stale data with an incomplete row naming each Item, and records no push", async () => {
    await runRecaps({ db, now: () => MONDAY_9AM, llm: null });
    const [row] = (await recaps()).filter((r) => r.week_start === "2026-12-14");
    expect(row).toMatchObject({ status: "incomplete", source: "template" });
    expect(row.body).toBe("Last week's recap is waiting on fresh data. Chase hasn't synced since Friday. Amex hasn't synced since Friday.");
    expect(await recapAlerts()).toEqual([]);
  });

  it("writes the template recap when the data is fresh, and records one weekly_recap push", async () => {
    await markSynced(new Date("2026-12-21T06:00:00Z"));
    await runRecaps({ db, now: () => MONDAY_9AM, llm: null });

    const [row] = (await recaps()).filter((r) => r.week_start === "2026-12-14");
    expect(row).toMatchObject({ status: "ready", source: "template", model: null, prompt_version: null, body: DEC_14_TEMPLATE, regenerations: 0 });
    expect(row.facts).toMatchObject({ weekStart: "2026-12-14", spentCents: 46_363, baselineWeeks: 8, baselineCents: 10_330 });
    expect(await recapAlerts()).toEqual([
      {
        dedupe_key: "2026-12-14",
        payload: { title: "Last week: $464 spent, 349% above usual", body: "You spent $464 last week, 349% above your usual $103.", url: "/home#recap" },
        pushed_at: null,
      },
    ]);
  });

  it("replaces an incomplete row once the data catches up, and never rewrites a ready one", async () => {
    await runRecaps({ db, now: () => MONDAY_9AM, llm: null });
    await markSynced(new Date("2026-12-21T06:00:00Z"));
    await runRecaps({ db, now: () => MONDAY_9AM, llm: null });
    expect((await recaps()).find((r) => r.week_start === "2026-12-14")?.status).toBe("ready");

    const llm = vi.fn(async (): Promise<ChatResult> => ({ text: GOOD_LLM, model: "openai/gpt-oss-120b", promptTokens: 1, completionTokens: 1 }));
    await runRecaps({ db, now: () => new Date("2026-12-22T14:00:00Z"), llm });
    expect(llm).not.toHaveBeenCalled();
    expect((await recaps()).find((r) => r.week_start === "2026-12-14")?.body).toBe(DEC_14_TEMPLATE);
  });

  it("writes it anyway from Wednesday 08:00, saying what may be missing", async () => {
    await runRecaps({ db, now: () => WEDNESDAY_8AM, llm: null });
    const [row] = (await recaps()).filter((r) => r.week_start === "2026-12-14");
    expect(row.status).toBe("ready");
    expect(row.body).toBe(
      `${DEC_14_TEMPLATE} Chase hasn't synced since Friday, so this recap may be missing its charges. Amex hasn't synced since Friday, so this recap may be missing its charges.`
    );
  });

  it("keeps the model's text when it passes the validator", async () => {
    await markSynced(new Date("2026-12-21T06:00:00Z"));
    const llm = vi.fn(async (): Promise<ChatResult> => ({ text: GOOD_LLM, model: "openai/gpt-oss-120b", promptTokens: 1, completionTokens: 1 }));
    await runRecaps({ db, now: () => MONDAY_9AM, llm });
    expect((await recaps()).find((r) => r.week_start === "2026-12-14")).toMatchObject({
      status: "ready",
      source: "llm",
      model: "openai/gpt-oss-120b",
      prompt_version: 1,
      body: GOOD_LLM,
    });
  });

  it("a manual run writes the week it's given, rewrites a ready one, and records no push", async () => {
    await markSynced(new Date("2026-12-21T06:00:00Z"));
    await runRecaps({ db, now: () => MONDAY_9AM, llm: null }, { userId, weekStart: "2026-12-07" });
    await runRecaps({ db, now: () => MONDAY_9AM, llm: null }, { userId, weekStart: "2026-12-07" });
    const rows = (await recaps()).filter((r) => r.week_start === "2026-12-07");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "ready", source: "template" });
    expect(rows[0].body).toMatch(/^You spent \$103 last week, right at your usual \$103\. \$388 came in from Campus Dining Payroll on Friday\./);
    expect(await recapAlerts()).toEqual([]);
  });

  it("regenerates a ready recap at most 3 times, counting each, and refuses one that isn't ready", async () => {
    await markSynced(new Date("2026-12-21T06:00:00Z"));
    const regenerate = () => runRecaps({ db, now: () => MONDAY_9AM, llm: null }, { userId, weekStart: "2026-12-14", regenerate: true });
    expect(await regenerate()).toEqual([]); // nothing to regenerate yet

    await runRecaps({ db, now: () => MONDAY_9AM, llm: null });
    for (let i = 1; i <= 3; i++) {
      expect(await regenerate()).toHaveLength(1);
      expect((await recaps()).find((r) => r.week_start === "2026-12-14")?.regenerations).toBe(i);
    }
    expect(await regenerate()).toEqual([]);
    expect((await recaps()).find((r) => r.week_start === "2026-12-14")?.regenerations).toBe(3);
    expect(await recapAlerts()).toHaveLength(1);
  });

  it("uses my alias and never stores the sender's name", async () => {
    await markSynced(new Date("2026-12-21T06:00:00Z"));
    await runRecaps({ db, now: () => MONDAY_9AM, llm: null }, { userId, weekStart: "2026-11-30" });
    let row = (await recaps()).find((r) => r.week_start === "2026-11-30")!;
    expect(JSON.stringify(row)).not.toMatch(/DOE/i);
    expect(row.body).toContain("$300 came in from a Zelle transfer on Tuesday.");

    const { error } = await db.from("counterparty_aliases").insert({ user_id: userId, merchant_key: "zelle from j doe", alias: "Parents" });
    if (error) throw error;
    await runRecaps({ db, now: () => MONDAY_9AM, llm: null }, { userId, weekStart: "2026-11-30" });
    row = (await recaps()).find((r) => r.week_start === "2026-11-30")!;
    expect(row.body).toContain("$300 came in from Parents on Tuesday.");
  });
});
