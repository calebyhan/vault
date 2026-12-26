"use client";

import { useActionState, useState, useTransition } from "react";
import { saveSettings, setAlertType, setSpendingCash, type SaveSettingsState } from "@/app/(tabs)/settings/actions";

const input = "mt-1 min-h-11 w-full rounded-[10px] border border-button-edge bg-raised px-3 text-body";
const button =
  "inline-flex min-h-11 items-center justify-center rounded-[10px] border border-button-edge bg-raised px-4 text-secondary font-medium text-ink disabled:opacity-60";

export type SettingsValues = {
  buffer: string;
  billsHorizonDays: string;
  nextIncomeDate: string;
  largeCharge: string;
  medianMultiple: string;
  utilizationPct: string;
  quietStart: string;
  quietEnd: string;
  timeZone: string;
};

function Field({ name, label, hint, error, children }: { name: string; label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={`settings-${name}`} className="text-body">
        {label}
      </label>
      {hint && (
        <p id={`settings-${name}-hint`} className="text-secondary text-ink-soft">
          {hint}
        </p>
      )}
      {children}
      {error && (
        <p id={`settings-${name}-error`} className="text-secondary text-alert">
          {error}
        </p>
      )}
    </div>
  );
}

const INITIAL: SaveSettingsState = { status: "idle", message: "", errors: {} };

/** Safe to spend and alert thresholds: one form, saved together. */
export function SettingsForm({ values, timeZones }: { values: SettingsValues; timeZones: string[] }) {
  const [state, action, pending] = useActionState(saveSettings, INITIAL);
  const described = (name: string, hint: boolean) =>
    [hint ? `settings-${name}-hint` : null, state.errors[name] ? `settings-${name}-error` : null].filter(Boolean).join(" ") || undefined;
  const props = (name: keyof SettingsValues, hint = false) => ({
    id: `settings-${name}`,
    name,
    defaultValue: values[name],
    className: input,
    "aria-invalid": state.errors[name] ? true : undefined,
    "aria-describedby": described(name, hint),
  });

  return (
    <form action={action} className="mt-4 flex max-w-sm flex-col gap-5">
      <Field name="buffer" label="Buffer" hint="Kept aside and never counted as safe to spend." error={state.errors.buffer}>
        <input {...props("buffer", true)} inputMode="decimal" />
      </Field>
      <Field name="billsHorizonDays" label="Bills horizon, in days" error={state.errors.billsHorizonDays}>
        <input {...props("billsHorizonDays")} inputMode="numeric" />
      </Field>
      <Field name="nextIncomeDate" label="Next income date" hint="Optional. When set, Home shows a daily amount until then." error={state.errors.nextIncomeDate}>
        <input {...props("nextIncomeDate", true)} type="date" />
      </Field>

      <h3 className="mt-3 text-body font-semibold">Alert thresholds</h3>
      <Field name="largeCharge" label="Large charge over" error={state.errors.largeCharge}>
        <input {...props("largeCharge")} inputMode="decimal" />
      </Field>
      <Field name="medianMultiple" label="Or more than this many times a category’s usual charge" error={state.errors.medianMultiple}>
        <input {...props("medianMultiple")} inputMode="decimal" />
      </Field>
      <Field name="utilizationPct" label="Card utilization alert, percent" error={state.errors.utilizationPct}>
        <input {...props("utilizationPct")} inputMode="numeric" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field name="quietStart" label="Quiet from" error={state.errors.quietStart}>
          <input {...props("quietStart")} type="time" />
        </Field>
        <Field name="quietEnd" label="Quiet until" error={state.errors.quietEnd}>
          <input {...props("quietEnd")} type="time" />
        </Field>
      </div>
      <Field name="timeZone" label="Time zone" error={state.errors.timeZone}>
        <select {...props("timeZone")}>
          {timeZones.map((tz) => (
            <option key={tz} value={tz}>
              {tz.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </Field>

      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={button}>
          Save settings
        </button>
        <p role="status" aria-live="polite" className={`text-secondary ${state.status === "error" ? "text-alert" : "text-ink-soft"}`}>
          {pending ? "Saving…" : state.message}
        </p>
      </div>
    </form>
  );
}

export function Switch({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 border-b border-rule-soft py-2 last:border-b-0">
      <span className="text-body">{label}</span>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 accent-intaglio" />
    </label>
  );
}

/** Which checking and savings accounts count toward safe to spend. */
export function SpendingCashToggles({ accounts }: { accounts: { id: string; label: string; on: boolean }[] }) {
  const [state, setState] = useState(() => new Map(accounts.map((a) => [a.id, a.on])));
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <fieldset className="mt-4 max-w-sm">
      <legend className="text-body">Counts toward safe to spend</legend>
      {accounts.map((a) => (
        <Switch
          key={a.id}
          label={a.label}
          checked={state.get(a.id) ?? false}
          disabled={pending}
          onChange={(value) => {
            setState((prev) => new Map(prev).set(a.id, value));
            setError(false);
            startTransition(async () => {
              if (!(await setSpendingCash(a.id, value)).ok) {
                setState((prev) => new Map(prev).set(a.id, !value));
                setError(true);
              }
            });
          }}
        />
      ))}
      {error && (
        <p role="status" className="text-secondary text-alert">
          Didn’t save. Try again.
        </p>
      )}
    </fieldset>
  );
}

const ALERT_LABELS: [string, string][] = [
  ["statement_due", "Statement due soon"],
  ["high_utilization", "High utilization before a statement closes"],
  ["price_increase", "Subscription price went up"],
  ["large_charge", "Large charge"],
  ["possible_duplicate", "Possible duplicate charge"],
  ["refund_overdue", "A refund I’m expecting is late"],
  ["connection_broken", "A bank needs reconnecting"],
  ["consent_expiring", "A bank’s access ends in a week"],
  ["snapshot_missed", "The daily balance snapshot missed a day"],
  ["weekly_recap", "Weekly recap on Monday"],
];

/** A push switch per alert type. Alerts still appear on Home when their push is off. */
export function AlertTypeToggles({ initial }: { initial: Record<string, boolean> }) {
  const [state, setState] = useState(initial);
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <fieldset className="mt-4 max-w-sm">
      <legend className="text-body">Push me about</legend>
      {ALERT_LABELS.map(([type, label]) => (
        <Switch
          key={type}
          label={label}
          checked={state[type] ?? true}
          disabled={pending}
          onChange={(value) => {
            setState((prev) => ({ ...prev, [type]: value }));
            setError(false);
            startTransition(async () => {
              if (!(await setAlertType(type, value)).ok) {
                setState((prev) => ({ ...prev, [type]: !value }));
                setError(true);
              }
            });
          }}
        />
      ))}
      {error && (
        <p role="status" className="text-secondary text-alert">
          Didn’t save. Try again.
        </p>
      )}
    </fieldset>
  );
}
