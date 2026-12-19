import { describe, expect, it } from "vitest";
import { parseSettingsForm } from "../form";

const valid = {
  buffer: "200",
  billsHorizonDays: "30",
  nextIncomeDate: "",
  largeCharge: "250.00",
  medianMultiple: "3",
  utilizationPct: "30",
  quietStart: "22:00",
  quietEnd: "08:00",
  timeZone: "America/New_York",
};

describe("parseSettingsForm", () => {
  it("turns the form into a settings row, money as exact decimal strings", () => {
    expect(parseSettingsForm(valid)).toEqual({
      ok: true,
      row: {
        safe_to_spend_buffer: "200.00",
        bills_horizon_days: 30,
        next_income_date: null,
        large_charge_amount: "250.00",
        large_charge_median_multiple: 3,
        utilization_alert_pct: 30,
        quiet_hours_start: "22:00",
        quiet_hours_end: "08:00",
        time_zone: "America/New_York",
      },
    });
  });

  it("accepts $ and commas in amounts, and a next income date", () => {
    const result = parseSettingsForm({ ...valid, buffer: "$1,250.5", nextIncomeDate: "2027-01-02" });
    expect(result).toMatchObject({ ok: true, row: { safe_to_spend_buffer: "1250.50", next_income_date: "2027-01-02" } });
  });

  it("says what's wrong with each bad field", () => {
    const result = parseSettingsForm({
      ...valid,
      buffer: "-5",
      billsHorizonDays: "400",
      largeCharge: "lots",
      utilizationPct: "0",
      quietStart: "25:00",
      timeZone: "Mars/Olympus",
      nextIncomeDate: "Jan 2",
    });
    expect(result).toEqual({
      ok: false,
      errors: {
        buffer: "Enter an amount of $0 or more.",
        billsHorizonDays: "Enter a number of days from 7 to 60.",
        largeCharge: "Enter an amount of $1 or more.",
        utilizationPct: "Enter a percentage from 5 to 90.",
        quietStart: "Enter a time like 22:00.",
        timeZone: "Choose a time zone from the list.",
        nextIncomeDate: "Enter a date, or leave it empty.",
      },
    });
  });

  it("keeps the median multiple between 1.5 and 10", () => {
    expect(parseSettingsForm({ ...valid, medianMultiple: "1" })).toMatchObject({ ok: false, errors: { medianMultiple: "Enter a multiple from 1.5 to 10." } });
    expect(parseSettingsForm({ ...valid, medianMultiple: "2.5" })).toMatchObject({ ok: true, row: { large_charge_median_multiple: 2.5 } });
  });
});
