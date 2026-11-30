# Developing Spotter

Setup, configuration, checks, and deployment for contributors. For how to use the app, see the [README](../README.md).

## Run it locally

You need Node.js 24 and a Convex account. The Next.js app and the Convex backend run as two processes.

```bash
npm install
cp .env.example .env.local
npx convex dev
```

`npx convex dev` logs you into Convex, creates a dev deployment, and writes these into `.env.local`:

- `CONVEX_DEPLOYMENT`
- `NEXT_PUBLIC_CONVEX_URL`
- `NEXT_PUBLIC_CONVEX_SITE_URL` (the HTTP actions origin; the Google redirect URI is this origin plus `/api/auth/callback/google`)

Leave `.env.local` gitignored. The app code reads `NEXT_PUBLIC_CONVEX_URL`. You do not set `NEXT_PUBLIC_CONVEX_SITE_URL` by hand.

In a second terminal:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Google sign-in stays broken until the Convex deployment variables and the Google OAuth client below are set. The rest of the app builds without them.

## Required keys and dashboard settings

Nothing secret belongs in the repo. `.env.example` only has placeholders.

### Next.js: `.env.local`, and the Vercel project environment

| Name | Where it comes from |
| --- | --- |
| `NEXT_PUBLIC_CONVEX_URL` | Printed by `npx convex dev`. Same value as the deployment URL in the Convex dashboard under Settings → URL & Deploy Key. It looks like `https://<name>.convex.cloud`. |
| `CONVEX_DEPLOYMENT` | Written by `npx convex dev`. The CLI uses it to find the dev deployment. Do not invent this yourself. |
| `GEMINI_API_KEY` | A Gemini API key from Google AI Studio. Server-only: `.env.local` locally, and the Vercel project environment when you deploy. Do not put it on the Convex deployment, and do not prefix it with `NEXT_PUBLIC_`. Voice logging shows a clear message and the manual form still works when it is missing. |
| `GEMINI_MODEL` | Optional. Overrides the Flash model id in `lib/voice/model.ts` (`gemini-3.8-flash`). Same Next.js server environment as `GEMINI_API_KEY`. |

### Convex deployment environment

Set these in the Convex dashboard for the dev deployment (Settings → Environment Variables), or with `npx convex env set`. They are not Next.js variables.

| Name | Value |
| --- | --- |
| `SITE_URL` | `http://localhost:3000` while you run locally. On the **production** Convex deployment it is the main site origin, `https://repsandsets.vercel.app`. Relative sign-in redirects go here. |
| `ADDITIONAL_SITE_URLS` | Optional. Comma-separated extra origins that Google sign-in may return to, such as `https://spotter.kessler.llc`. Leave it unset locally. See [Multiple domains](#multiple-domains). |
| `JWT_PRIVATE_KEY` | Generated locally. Run `node scripts/generateAuthKeys.mjs` and paste the printed value. Do not commit the output. |
| `JWKS` | Printed by the same script. Paste the whole JSON object. |
| `AUTH_GOOGLE_ID` | OAuth client ID from Google Cloud. |
| `AUTH_GOOGLE_SECRET` | OAuth client secret from Google Cloud. |

`CONVEX_SITE_URL` is provided by Convex. Do not set it yourself.

Example:

```bash
npx convex env set SITE_URL http://localhost:3000
npx convex env set AUTH_GOOGLE_ID your-client-id
npx convex env set AUTH_GOOGLE_SECRET your-client-secret
npx convex env set JWT_PRIVATE_KEY -- "paste the generated PKCS8 key"
npx convex env set JWKS -- 'paste the generated JSON'
```

Quote the JWT and JWKS values so the shell does not split them.

### Google Cloud OAuth client

In Google Cloud Console, configure the OAuth consent screen, then create an OAuth client ID of type **Web application**.

- Authorized JavaScript origin: `http://localhost:3000`
- Authorized redirect URI: `https://<your-deployment>.convex.site/api/auth/callback/google`

The host is the Convex HTTP Actions URL (the deployment URL with `.convex.site` instead of `.convex.cloud`). Find it in the Convex dashboard under Settings → URL & Deploy Key. If the consent screen is in testing, add the Google account you sign in with as a test user.

Sign-in uses [Convex Auth](https://labs.convex.dev/auth) with the Google provider, so there is no second auth vendor.

## Voice logging

The mic records a short clip in the browser (up to 20 seconds) and sends it to `POST /api/voice`. That route checks the Convex Auth session, then calls Gemini Flash (`gemini-3.8-flash` unless `GEMINI_MODEL` is set) with structured output. The key is read on the server from `GEMINI_API_KEY`.

A typed set goes to the same route as `{ "text": "..." }` (up to 300 characters) and gets the same preview. The audio and text paths share the response schema and the confirm step.

Mobile Safari records `audio/mp4`, which the server sends to Gemini as `audio/m4a`. Mobile Chrome records `audio/webm`. The microphone needs a secure page, so use localhost or HTTPS. If permission is denied, recording is unavailable, or the key is missing, the message says so and you can still type the set.

## Offline

Gym signal is often too weak for voice or for Convex. A set logged by hand is written to this phone first, with an id generated here, and shown as pending until it syncs. Sending it again uses that same id, so reconnecting cannot create a second copy. Finish, keep going, discard, edits, and a past workout use the same queue. Voice and typed parsing need a connection; the manual form does not. The installed app keeps a network-first copy of its shell so it can open offline, then picks up the live site the next time it loads. History and the weekly summary wait for the network.

## Check the project

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

`npm run build` succeeds before the Convex URL and Google keys exist. Signing in and saving workouts needs those values and `npx convex dev` running (or a deployed Convex backend).

Pull requests and pushes to `main` run these same commands in GitHub Actions. That workflow does not use a Convex URL, a Gemini key, or any other secret.

`tests/statsFuzz.vitest.ts` runs random mixes of logging, edits, deletes, offline batches, merges, cron ticks, and repeated or late rebuild pages, and checks the stats after every step. It uses a few fixed seeds. To search longer, run `STATS_FUZZ_SEEDS=1-200 STATS_FUZZ_STEPS=300 npx vitest run tests/statsFuzz.vitest.ts`. A failure names its seed, step, and the operations before it.

### Checking exercise stats

Each exercise keeps a stats row (its bests, set count, and newest set), and each set keeps the records it set. Writes update them in place or rebuild them in the background. Two internal queries recompute them from the sets and list what disagrees. They only read, and they are not callable from the app.

```bash
npx convex run --prod exerciseStats:auditUser '{"userId":"<user id>","cursor":null}'
npx convex run --prod exerciseStats:auditExercise '{"userId":"<user id>","exerciseId":"<exercise id>"}'
```

The user id is the `_id` of your row in the `users` table: Convex dashboard → the production deployment → Data → `users`. Exercise ids are in the `exercises` table. The dashboard's Functions page can run the same queries.

`auditUser` checks up to ten exercises per call, fewer when their histories are long. Pass its `continueCursor` back as `cursor` until it is `null`. `clean` counts exercises that match their sets, and `flagged` lists the rest with their mismatches:

- `"rebuilding"`: a rebuild is still running. Run it again in a minute; the cron restarts a rebuild that stalls.
- `"2 stats rows"`: left by older code. The next set logged, edited, or deleted for that exercise keeps one row and rebuilds it.
- `"too many sets"` or `"too many marks"`: more than 4,000 sets, or 2,000 record marks, which is more than one query should read. It is not checked.
- Anything else, such as a wrong best or a set's record stamps, is a bug. Open an issue with the output.

### Before merging changes to logging, sync, or stats

The tests run against a simulated backend, so check these on a phone too. Use a dev deployment where you can: previews write to the live data.

- Offline, then reconnect: in airplane mode, log three sets and undo one, then reconnect. Each set shows once, nothing stays pending, and the workout shows two sets.
- Two tabs: log a set in one tab and edit or delete it in the other. Both show the same sets, and the exercise page shows the same best.
- Finish, then log a past workout: finish today's workout, then log one for an earlier day with a heavier set. The exercise page shows the heavier best, and today's lighter set no longer shows as a record.
- Merge in a superset: during a superset, merge one of its exercises into another in Settings. The workout, History, and the kept exercise's best all show the merged sets.
- Delete, then log again: delete the set that holds an exercise's best, then log it again. The record is announced once and the exercise page matches.
- Rest timer on iPhone: log a set and wait out the rest with the app open. It chimes. Switch to another app and back, log again, and it still chimes.

## Deployment

Production is the Vercel project `workout-app` at [repsandsets.vercel.app](https://repsandsets.vercel.app) and [spotter.kessler.llc](https://spotter.kessler.llc) (see [Multiple domains](#multiple-domains)). It is linked to this GitHub repo, so every push to `main` deploys to production, and other branches get preview deployments. Do not commit a `.vercel` directory.

The production build runs `npx convex deploy` first. That pushes the functions in `convex/` to the production Convex deployment (`honorable-tern-770`), then builds the site. Backend and site changes ship together, so there is no separate Convex push. If the Convex step fails, the build fails and the previous version stays live. The build command is set in Vercel under Project Settings → Build and Deployment.

Vercel environment variables:

| Name | Environments | What it is |
| --- | --- | --- |
| `NEXT_PUBLIC_CONVEX_URL` | Production, Preview | `https://honorable-tern-770.convex.cloud` |
| `CONVEX_DEPLOY_KEY` | Production | A production deploy key from the Convex dashboard, used by the build. Keep it secret. |
| `GEMINI_API_KEY` | Production | Server-only Gemini key for voice and typed sets. Do not expose it to the browser. |

Preview deployments point at the same Convex deployment, so they read and write the live data. Voice and typed sets do not work in previews, because `GEMINI_API_KEY` is set for production only.

On the production Convex deployment, `SITE_URL` must be `https://repsandsets.vercel.app` and `ADDITIONAL_SITE_URLS` must be `https://spotter.kessler.llc`. The Google OAuth client needs `https://honorable-tern-770.convex.site/api/auth/callback/google` as an authorized redirect URI. Dev and production Convex deployments do not share environment variables, so set these on production separately.

### Multiple domains

The same Vercel project, Convex deployment and user accounts are served on two production domains:

- https://repsandsets.vercel.app (the original, set as `SITE_URL`)
- https://spotter.kessler.llc (a Cloudflare CNAME to Vercel, DNS only, listed in `ADDITIONAL_SITE_URLS`)

**How sign-in returns to the right domain.** The sign-in page passes Convex Auth an absolute `redirectTo` built from its own origin (`signInReturnUrl` in `lib/safeNext.ts`). Google always calls back to the Convex HTTP actions origin (`https://honorable-tern-770.convex.site/api/auth/callback/google`), whichever domain started. Convex Auth then calls the `redirect` callback in `convex/auth.ts`, which uses `convex/lib/authRedirect.ts` to check the destination: it parses the URL and accepts it only if its exact origin (scheme, host and port) is `SITE_URL` or one of `ADDITIONAL_SITE_URLS`. Relative paths resolve against `SITE_URL`. Anything else is refused. The browser lands on `<origin>/?code=…`, and the Next.js middleware on that domain exchanges the code using the verifier cookie it set when sign-in started.

That cookie is why the return has to be the same domain. Before this was fixed, a relative `redirectTo` sent every sign-in back to `SITE_URL`, where the verifier cookie did not exist, so the code exchange failed and the user saw the sign-in page again on the other domain.

The same Google account resolves to the same Convex user on every domain, because the user is keyed by the Google account, not by the site. Each domain keeps its own session cookies, so signing in or out on one does not affect the other.

**`ADDITIONAL_SITE_URLS` format.** Comma-separated origins with no path, for example `https://spotter.kessler.llc` or `https://a.example,https://b.example`. Each must be `https`, except `localhost`, `127.0.0.1` and `[::1]`. Wildcards such as `*.vercel.app` are rejected on purpose, so preview deployments cannot finish a Google sign-in (they never could: `SITE_URL` was always production).

**Adding another domain.**

1. Add the domain to the Vercel project (Settings → Domains) as an extra production domain, not a redirect, and create its DNS record.
2. Append its origin to `ADDITIONAL_SITE_URLS` on the production Convex deployment: `npx convex env set --prod ADDITIONAL_SITE_URLS "https://spotter.kessler.llc,https://new.example"`. This takes effect at once, with no deploy.
3. Nothing changes in Google Cloud: the redirect URI stays on `.convex.site`, and sign-in does not use the authorized JavaScript origins. The consent screen's authorized domains only matter for the home page and privacy policy links shown on it.

**PWA and offline data.** Each domain is a separate browser origin with its own service worker, caches, local storage, IndexedDB, offline queue and sign-in. An app installed from `repsandsets.vercel.app` keeps working as it is. To use the new domain, open it and install Spotter from there (Settings → App). Nothing local moves between the two: before switching, open the old install while online and wait until no sets show as pending, so its offline queue has synced.

**Troubleshooting.**

- *Back on the sign-in page after Google, on the other domain:* the backend is older than this change, or the domain is missing from `ADDITIONAL_SITE_URLS`. Check `npx convex env list --prod`.
- *An error page on `honorable-tern-770.convex.site` after Google:* the `redirect` callback refused the destination. The Convex production logs show an "Invalid redirectTo" error, or an "ADDITIONAL_SITE_URLS entry" error if the variable is malformed. Fix the variable; no deploy is needed.
- *Google says `redirect_uri_mismatch`:* the OAuth client is missing the `.convex.site` callback URI above. This is not domain-specific.

## Implementation notes

- **Exercise demos.** Photos and steps come from [free-exercise-db](https://github.com/yuhonas/free-exercise-db), a public domain (Unlicense) dataset. `node scripts/generate-exercise-demos.mjs` rebuilds `lib/demos/catalogue.json` from the commit pinned there and in `lib/demos/match.ts`. The photos are served by jsDelivr, so they need a connection.
- **File import.** The phone turns spreadsheets and documents into text and splits long ones into parts. `POST /api/import` sends each part (or the PDF or photo itself) to the same Gemini model as voice and returns workouts and body entries. Nothing is saved until the user confirms the preview.
- **App shortcuts.** The installed app's icon menu has four fixed shortcuts (New workout, Repeat last workout, Routines, Log body weight), defined in the manifest, so they cannot list a user's named routines. A specific routine opens with `/start?routine=<id>`; a signed-out visit waits on the sign-in page and comes back, and an open workout is continued instead of starting a second one.
- **Theme.** The weight unit is saved with the account. The theme is saved in a `theme` cookie on that device, so the server renders the right one on the first paint.
