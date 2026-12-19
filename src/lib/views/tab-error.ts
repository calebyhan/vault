// What a tab says when it couldn't load (plan: M5, loading and error states). Pure, so the words
// are tested; the boundary (app/(tabs)/error.tsx) only renders them.

export type TabErrorView = {
  /** The page title, kept so the screen still says where I am. */
  title: string;
  heading: string;
  body: string;
  /** The server's digest, to find the error in the Vercel function log. Never the message: it can carry data. */
  reference: string | null;
  /** Offline: load again by itself when the connection comes back. */
  retryOnReconnect: boolean;
};

function digestOf(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("digest" in error)) return null;
  const digest = (error as { digest: unknown }).digest;
  return typeof digest === "string" && digest !== "" ? digest : null;
}

export function tabErrorView({ tab, online, error }: { tab: string | null; online: boolean; error: unknown }): TabErrorView {
  return {
    title: tab ?? "Vault",
    heading: `Couldn’t load ${tab ?? "this page"}`,
    body: online
      ? "Something went wrong getting this page. Trying again usually fixes it."
      : "You’re offline. It’ll load again once you’re back online.",
    reference: digestOf(error),
    retryOnReconnect: !online,
  };
}
