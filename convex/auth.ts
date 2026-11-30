import Google from "@auth/core/providers/google";
import { convexAuth } from "@convex-dev/auth/server";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { recordSignInAccess } from "./lib/accessControl";
import { resolveAuthRedirect } from "./lib/authRedirect";

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [Google],
  callbacks: {
    // The site has more than one origin. Send the browser back to the one that
    // started sign-in (its verifier cookie lives there), but only if that
    // origin is SITE_URL or listed in ADDITIONAL_SITE_URLS.
    // Read from process.env like Convex Auth's own SITE_URL handling, rather
    // than declaring them in a convex.config.ts (a beta API this app does not
    // use yet), so ADDITIONAL_SITE_URLS stays optional at deploy time.
    async redirect({ redirectTo }) {
      return resolveAuthRedirect(redirectTo, {
        // eslint-disable-next-line @convex-dev/no-process-env
        siteUrl: process.env.SITE_URL,
        // eslint-disable-next-line @convex-dev/no-process-env
        additionalSiteUrls: process.env.ADDITIONAL_SITE_URLS,
      });
    },
    // Keep the sign-in itself. Someone who is not allow-listed still needs a
    // session so they can request access. Workout functions and /api/voice
    // reject them until the admin approves the email.
    async afterUserCreatedOrUpdated(ctx, args) {
      const email = typeof args.profile.email === "string" ? args.profile.email : null;
      await recordSignInAccess(ctx as unknown as MutationCtx, {
        userId: args.userId as Id<"users">,
        email,
      });
    },
  },
});
