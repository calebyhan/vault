"use client";

import { useEffect, useState, useTransition } from "react";
import { sendTestPush } from "@/app/(tabs)/settings/actions";
import { getOrCreatePushSubscription, pushSupported, savePushSubscription } from "@/lib/pwa/push-subscription";

// Enable/disable flow follows axis's SettingsClient notifications section.

const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-[10px] border border-button-edge bg-raised px-4 text-secondary font-medium text-ink disabled:opacity-60";

type Status = { tone: "ok" | "error"; text: string } | null;

export function PushSettings({
  initialEnabled,
  initialDeviceCount,
}: {
  initialEnabled: boolean;
  initialDeviceCount: number;
}) {
  const publicKey = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY ?? "";
  const [enabled, setEnabled] = useState(initialEnabled);
  const [deviceCount, setDeviceCount] = useState(initialDeviceCount);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [testing, startTest] = useTransition();

  useEffect(() => {
    // Push support is only knowable in the browser; read it once after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported(pushSupported(publicKey));
  }, [publicKey]);

  async function turnOn() {
    setBusy(true);
    setStatus(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus({ tone: "error", text: "Notifications are blocked. Allow them for Vault in your device settings." });
        return;
      }
      const subscription = await getOrCreatePushSubscription(publicKey);
      const response = await savePushSubscription(subscription, { enable: true });
      if (!response.ok) throw new Error(`save failed: ${response.status}`);
      setEnabled(true);
      setDeviceCount((count) => Math.max(count, 1));
      setStatus({ tone: "ok", text: "Push is on for this device." });
    } catch (err) {
      console.error("[settings] enable push failed", err instanceof Error ? err.message : String(err));
      setStatus({ tone: "error", text: "Couldn’t turn push on. Try again." });
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setStatus(null);
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = registration ? await registration.pushManager.getSubscription() : null;
      const endpoint = subscription?.endpoint;
      if (subscription) await subscription.unsubscribe();
      const response = await fetch("/api/notifications/subscriptions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(endpoint ? { endpoint } : {}),
      });
      if (!response.ok) throw new Error(`delete failed: ${response.status}`);
      setEnabled(false);
      setDeviceCount((count) => Math.max(count - 1, 0));
      setStatus({ tone: "ok", text: "Push is off for this device." });
    } catch (err) {
      console.error("[settings] disable push failed", err instanceof Error ? err.message : String(err));
      setStatus({ tone: "error", text: "Couldn’t turn push off. Try again." });
    } finally {
      setBusy(false);
    }
  }

  function test() {
    setStatus(null);
    startTest(async () => {
      const result = await sendTestPush();
      setStatus({ tone: result.ok ? "ok" : "error", text: result.message });
    });
  }

  const summary = enabled
    ? `On. ${deviceCount} device${deviceCount === 1 ? "" : "s"} subscribed.`
    : "Off. Alerts and the weekly recap won’t reach this device.";

  return (
    <div className="mt-3">
      <p className="text-body">{summary}</p>

      {supported === false && (
        <p className="mt-2 max-w-prose text-secondary text-ink-soft">
          {publicKey
            ? "This browser can’t receive push. On iPhone, add Vault to your Home Screen and open it from there."
            : "Push isn’t set up for this deployment yet."}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-3">
        {enabled ? (
          <button type="button" className={buttonClass} onClick={turnOff} disabled={busy}>
            Turn off push
          </button>
        ) : (
          <button type="button" className={buttonClass} onClick={turnOn} disabled={busy || !supported}>
            Turn on push
          </button>
        )}
        <button type="button" className={buttonClass} onClick={test} disabled={!enabled || testing}>
          {testing ? "Sending…" : "Send test push"}
        </button>
      </div>

      <p
        role="status"
        aria-live="polite"
        className={`mt-3 min-h-[1.45em] text-secondary ${status?.tone === "error" ? "text-alert" : "text-ink-soft"}`}
      >
        {status?.text}
      </p>
    </div>
  );
}
