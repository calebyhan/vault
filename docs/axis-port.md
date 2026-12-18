# Axis port log

Vault v2 copies plumbing from [axis](https://github.com/calebyhan/axis) once, at a fixed commit, and then lets it drift. This file records every file taken, so a later axis fix can be diffed and ported by hand:

```sh
# what changed in axis since the port, for one file
git -C ../axis diff 4aa8b3c..HEAD -- src/lib/time-zone.ts
```

**Axis commit:** `4aa8b3c` ("see previous exercises"), ported Dec 17, 2026.

Axis's own contributor notes are out of date (they say "No LLM APIs", but axis has a Gemini client). The code at `4aa8b3c` was the reference, not those notes.

## Copied as-is

Renamed axis → vault and nothing else in the port commit. Where a later vault commit changed the file, the "Changed since" column says why.

| Vault path | Axis path | Changed since |
| --- | --- | --- |
| `src/lib/supabase/client.ts` | same | |
| `src/lib/supabase/server.ts` | same | |
| `src/lib/time-zone.ts` | same | Cookie name `vault-time-zone` |
| `src/lib/dates.ts` | same | |
| `src/lib/format-relative-time.ts` | same | |
| `src/lib/__tests__/dates.test.ts` | same | Test for the ported `dates.ts` |
| `src/lib/pwa/push-subscription.ts` | same | |
| `src/app/api/notifications/subscriptions/route.ts` | same | |
| `src/components/pwa/ServiceWorkerRegistration.tsx` | same | |
| `src/components/pwa/OfflineBanner.tsx` | same | Restyled to Security paper; copy no longer mentions Strava or drafts. Effect rewritten: axis called `setDismissed` inside a `setIsOffline` updater and set state after `await` without an unmount guard (React Doctor) |
| `src/components/nav/BottomTabBar.tsx` | same | Vault's five tabs; restyled to Security paper (no blur) |
| `src/components/nav/Sidebar.tsx` | same | Vault's five tabs; restyled |
| `src/components/nav/TabTransition.tsx` | same | Vault's tab order; honors `prefers-reduced-motion` through CSS |
| `src/components/nav/MobileTopFade.tsx` | same | Fade color is `ground` (in `globals.css`) |
| `src/app/(tabs)/layout.tsx` | same | Dropped axis's `SessionProvider` (workout sessions) |
| `tsconfig.json` | same | Excludes v1 leftovers (`dist`, `out`, `build`) |
| `eslint.config.mjs` | same | Also ignores `dist/**`, `playwright-report/**` |
| `postcss.config.mjs` | same | |
| `tailwind.config.ts` | same | Security paper tokens and Mona Sans replace axis's palette and Geist |
| `vitest.config.ts` | same | Coverage list points at `lib/finance` and `lib/ai`; setup sets `TZ=UTC` |
| `next.config.ts` | same | |
| `.nvmrc` | same | Node 24 (Vercel's current LTS) instead of 22.13 |

## Adapted

| Vault path | Axis path | Change |
| --- | --- | --- |
| `src/proxy.ts` | `src/proxy.ts` | Allow-list logic pulled into `src/lib/auth/access.ts` (pure, tested). `ALLOWED_USER_ID` check: any other session is signed out and gets a 403; missing in production fails closed. Public paths are `/login`, `/auth/callback`, `/api/plaid/webhook`, `/api/cron/*`. Strava and `/api/v1` dropped |
| `src/lib/env.ts` | `src/lib/env.ts` | Strava getters swapped for Plaid, token key, allowed user and LLM getters. Refuses `PLAID_ENV=production` unless `VERCEL_ENV=production` |
| `src/app/auth/callback/route.ts` | same | Kept Google sign-in and `sanitizeNextPath` (now in `src/lib/auth/next-path.ts`). Dropped the onboarding redirect. Signs out right away if the user isn't `ALLOWED_USER_ID` |
| `src/app/login/page.tsx`, `layout.tsx` | same | Same flow; vault copy and Security paper look |
| `src/app/api/cron/[job]/route.ts` | `src/app/api/notifications/cron/route.ts` | One route for `notifications`, `snapshot`, `recap`. Keeps "no secret in production means reject". Bearer comparison uses `crypto.timingSafeEqual` (`src/lib/cron/auth.ts`, tested) |
| `src/lib/notifications/send.ts` | same | Vault's alert types and preference columns instead of axis's notification kinds. In M0 it only delivers a push (`sendPushToUser`); writing every alert to `alerts` lands with that table in M1/M3. Quiet hours are a pure helper (`src/lib/notifications/quiet-hours.ts`, tested). Preference check and payload moved to `push.ts` (pure, tested). web-push 4 is ESM with named exports, so `import webpush from "web-push"` became named imports |
| `public/sw.js` | same | Cache prefix `vault-pwa-v1`. Never caches `/api/plaid/*` (or any `/api/*`). Clear-cache message renamed `CLEAR_VAULT_CACHE`; push and notification-click handlers unchanged apart from the default URL `/home` |
| `public/manifest.json`, `public/offline.html`, `public/icons/*` | same | Vault name, Security paper colors, vault-dial icon. Icons are PNG renders of `icon.svg` (iOS ignores SVG manifest icons), plus a maskable entry and a monochrome badge |
| `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css` | same | Mona Sans through `next/font/local`, paper theme color, redirect to `/home`. Axis's accent switching, glass surfaces, uppercase labels, per-class contrast overrides and global `user-select: none` are not carried over. Zoom is no longer disabled (`user-scalable=no` is an axe violation) |
| `supabase/migrations/001_push_and_preferences.sql` | `030_notifications.sql` (+ grants pattern of `011`/`013`/`017`) | `push_subscriptions` as in axis. `notification_preferences` has one toggle per vault alert type. Rows reference `auth.users` (vault has no `profiles`). Explicit grants to `authenticated` and `service_role` |

## Patterns only

Read for structure; vault's code is new.

| Axis file | Used for |
| --- | --- |
| `src/components/settings/SettingsClient.tsx` (notifications section) | Enable/disable push flow in `src/components/settings/PushSettings.tsx` |
| `src/lib/notifications/scheduled.ts` | Runner shape for the notifications cron (M3) |
| `src/lib/data-portability.ts` | Export (M4) |
| `src/lib/ai/summary-eligibility.ts`, `WeeklyAiSummaryCard.tsx` | Weekly recap (M4) |
| `src/lib/gemini/client.ts`, `src/lib/gemini/usage.ts` | `lib/ai/llm.ts` and `lib/ai/usage.ts` (M4) |

## Left behind

`next-pwa`, `@supabase/auth-helpers-nextjs`, `strava-v3`, `leaflet`/`react-leaflet`, `fuse.js`, `idb`, `swr`, `@types/leaflet`, onboarding, coach, API tokens, `TimeZoneSync`, `SessionContext`, and every Strava file.
