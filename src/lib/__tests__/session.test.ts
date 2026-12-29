import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ME = "11111111-1111-4111-8111-111111111111";
const SOMEONE_ELSE = "22222222-2222-4222-8222-222222222222";
const getUser = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => undefined }) }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getUser } }) }));

import { getSession } from "../supabase/server";

const signedInAs = (id: string | null) => getUser.mockResolvedValue({ data: { user: id ? { id } : null } });

// Every page, route and server action asks getSession who is there, so it has to hold the allow-list
// by itself: Next forwards a server action posted to a public page like /login.
describe("getSession", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "key");
    vi.stubEnv("ALLOWED_USER_ID", ME);
    vi.stubEnv("NODE_ENV", "production");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("returns the allowed user", async () => {
    signedInAs(ME);
    expect((await getSession()).user).toEqual({ id: ME });
  });

  it("treats anyone else as signed out", async () => {
    signedInAs(SOMEONE_ELSE);
    expect((await getSession()).user).toBeNull();
    signedInAs(null);
    expect((await getSession()).user).toBeNull();
  });

  it("fails closed in production without an allow-list", async () => {
    vi.stubEnv("ALLOWED_USER_ID", "");
    signedInAs(ME);
    expect((await getSession()).user).toBeNull();
  });

  it("allows any signed-in user in development without an allow-list", async () => {
    vi.stubEnv("ALLOWED_USER_ID", "");
    vi.stubEnv("NODE_ENV", "development");
    signedInAs(SOMEONE_ELSE);
    expect((await getSession()).user).toEqual({ id: SOMEONE_ELSE });
  });
});
