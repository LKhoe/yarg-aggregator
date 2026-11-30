import { auth } from "@/lib/auth";
import { toNextJsHandler } from "better-auth/next-js";
import { route } from "@/lib/api/route";
import { RATE_LIMIT_POLICIES } from "@/lib/services/rate-limit";

const { GET: handleGET, POST: handlePOST } = toNextJsHandler(auth);

// Better Auth owns the session, validation and error bodies of these endpoints: the pipeline only adds the
// per-IP limit on POST (sign-in / sign-up / callbacks) and passes its Response through.
export const GET = route({ label: "GET /api/auth", auth: "public" }, ({ request }) => handleGET(request));

export const POST = route(
  {
    label: "POST /api/auth",
    auth: "public",
    rateLimit: RATE_LIMIT_POLICIES.auth,
    rateLimitMessage: "Too many requests. Please try again later.",
  },
  ({ request }) => handlePOST(request),
);
