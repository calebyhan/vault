import { describe, expect, it } from "vitest";
import { tabErrorView } from "../tab-error";

describe("tabErrorView: what a tab says when it couldn't load", () => {
  it("names the tab and says trying again usually works", () => {
    expect(tabErrorView({ tab: "Activity", online: true, error: new Error("boom") })).toEqual({
      title: "Activity",
      heading: "Couldn’t load Activity",
      body: "Something went wrong getting this page. Trying again usually fixes it.",
      reference: null,
      retryOnReconnect: false,
    });
  });

  it("offline, says so and retries by itself once the connection is back", () => {
    expect(tabErrorView({ tab: "Home", online: false, error: new Error("fetch failed") })).toMatchObject({
      heading: "Couldn’t load Home",
      body: "You’re offline. It’ll load again once you’re back online.",
      retryOnReconnect: true,
    });
  });

  it("gives the server's digest as a reference, so the function log can be searched for it", () => {
    const error = Object.assign(new Error("An error occurred in the Server Components render."), { digest: "2617431906" });
    expect(tabErrorView({ tab: "Accounts", online: true, error }).reference).toBe("2617431906");
  });

  it("never shows the message itself (it could carry data), and copes with a thrown non-Error", () => {
    const view = tabErrorView({ tab: "Settings", online: true, error: new Error("activity: page failed: secret detail") });
    expect(JSON.stringify(view)).not.toContain("secret detail");
    expect(tabErrorView({ tab: "Settings", online: true, error: "a string" }).reference).toBeNull();
    expect(tabErrorView({ tab: "Settings", online: true, error: { digest: 42 } }).reference).toBeNull();
  });

  it("outside a known tab, says 'this page'", () => {
    expect(tabErrorView({ tab: null, online: true, error: null })).toMatchObject({ title: "Vault", heading: "Couldn’t load this page" });
  });
});
