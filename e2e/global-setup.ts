import { createClient } from "@supabase/supabase-js";
import { E2E } from "./support/constants";

// Creates the two local test users with fixed ids, so ALLOWED_USER_ID is known up front.
export default async function globalSetup() {
  const admin = createClient(E2E.supabaseUrl, E2E.secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  for (const user of [E2E.allowedUser, E2E.otherUser]) {
    await admin.auth.admin.deleteUser(user.id).catch(() => undefined);
    const { error } = await admin.auth.admin.createUser({
      id: user.id,
      email: user.email,
      password: user.password,
      email_confirm: true,
    });
    if (error && !/already/i.test(error.message)) {
      throw new Error(`Could not create E2E user ${user.email}: ${error.message}`);
    }
  }
}
