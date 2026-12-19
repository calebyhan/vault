import { describe, expect, it } from "vitest";
import { validateRecap } from "@/lib/ai/recap-validate";
import { recapFacts } from "@/lib/finance/recap-facts";
import { collegeStudent } from "@/test/scenario";

const s = collegeStudent();
const facts = recapFacts(
  { accounts: s.accounts, txs: s.txs, streams: s.streams, liabilities: s.liabilities, snapshots: [], aliases: new Map(), historyStart: null, notes: [] },
  "2026-12-14"
);

// A hand-written note in the model's voice for the Dec 14 week: every number is in the facts.
const GOOD =
  "Last week came to $464, about 349% above your usual $103 for everyday spending. " +
  "Most of it was travel: a $310 charge at Skyward Air, in a category that's usually empty. " +
  "Shopping added $92, all at Campus Bookstore across two charges, while food and drink came in lighter " +
  "at $62, 40% under its usual $103. Your Amex payment is due Monday.";

describe("validateRecap", () => {
  it("accepts a known-good note", () => {
    expect(validateRecap(GOOD, facts)).toEqual({ ok: true });
  });

  it("accepts amounts within $1 of a fact, with or without cents", () => {
    expect(validateRecap(GOOD.replace("$464", "$463.63"), facts)).toEqual({ ok: true });
    expect(validateRecap(GOOD.replace("$464", "$463"), facts)).toEqual({ ok: true });
  });

  it("rejects a made-up dollar amount", () => {
    expect(validateRecap(GOOD.replace("$92", "$275"), facts)).toEqual({ ok: false, reason: "$275 isn't in the facts" });
  });

  it("rejects a made-up percentage, in either spelling", () => {
    expect(validateRecap(GOOD.replace("349%", "300%"), facts)).toEqual({ ok: false, reason: "300% isn't in the facts" });
    expect(validateRecap(GOOD.replace("349%", "300 percent"), facts)).toEqual({ ok: false, reason: "300% isn't in the facts" });
    expect(validateRecap(GOOD.replace("349%", "350%"), facts)).toEqual({ ok: true });
  });

  it("rejects bullets, line-start dashes and markdown", () => {
    expect(validateRecap(`- ${GOOD}`, facts)).toEqual({ ok: false, reason: "it uses markdown or a list" });
    expect(validateRecap(GOOD.replace("Shopping", "\n• Shopping"), facts)).toEqual({ ok: false, reason: "it uses markdown or a list" });
    expect(validateRecap(GOOD.replace("Shopping", "\n2. Shopping"), facts)).toEqual({ ok: false, reason: "it uses markdown or a list" });
    expect(validateRecap(GOOD.replace("travel", "**travel**"), facts)).toEqual({ ok: false, reason: "it uses markdown or a list" });
    expect(validateRecap(`# Week\n${GOOD}`, facts)).toEqual({ ok: false, reason: "it uses markdown or a list" });
  });

  it("allows a dash inside a sentence", () => {
    expect(validateRecap(GOOD.replace("Most of it was travel:", "Most of it was travel - "), facts)).toEqual({ ok: true });
  });

  it("rejects advice and judgment", () => {
    expect(validateRecap(`${GOOD} You should cook more.`, facts)).toEqual({ ok: false, reason: 'it uses "you should"' });
    expect(validateRecap(`${GOOD} Consider a budget.`, facts)).toEqual({ ok: false, reason: 'it uses "consider"' });
    expect(validateRecap(GOOD.replace("Most of it was travel", "Quite a splurge on travel"), facts)).toEqual({ ok: false, reason: 'it uses "splurge"' });
    expect(validateRecap(`${GOOD} Great job!`, facts)).toEqual({ ok: false, reason: 'it uses "great job"' });
  });

  it("needs 200 to 900 characters", () => {
    expect(validateRecap("You spent $464 last week.", facts)).toEqual({ ok: false, reason: "it's 25 characters; it must be 200 to 900" });
    const long = `${GOOD} ${"Food and drink came in lighter at $62. ".repeat(20)}`;
    expect(validateRecap(long, facts)).toMatchObject({ ok: false, reason: expect.stringMatching(/must be 200 to 900/) });
  });
});
