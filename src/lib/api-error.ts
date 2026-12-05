// AccountStoreOne — canonical API error handling (WS3 R-5/R-6).
//
// Canonical error dialect for API routes is dialect A:
//     Response.json({ error: "<human sentence>" }, { status })
// Success responses return the bare payload (some routes add `ok: true`).
// ONE grandfathered exception: /api/db/[table] speaks the PostgREST-style
// dialect B ({ data, error: { message, code? } | null }) because
// src/lib/dbclient.ts is written against it — do not "unify" that route.
//
// serverError() is the ONLY way a route should answer an unexpected throw:
// the real error is logged server-side with route scope, and the client
// receives a fixed safe sentence. Raw driver/Prisma/Neon messages must
// never reach clients — they leak schema and infrastructure detail.
// Errors authored for users (ServiceError, PaymentClaimError) keep their
// own branches at each call site and never pass through here.

export function serverError(scope: string, err: unknown): Response {
  console.error(`[${scope}]`, err);
  return Response.json(
    { error: "Something went wrong on our side — please try again." },
    { status: 500 },
  );
}
