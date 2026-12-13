# Betoch Rentals: assessment and update suggestions

## Scope and current flow

This is a React 19/Vite client with an Express 5 API, Prisma/PostgreSQL persistence, Clerk authentication and user synchronization, Cloudinary direct image uploads, and Chapa checkout/refunds. The main flows are:

1. Clerk authenticates a user; the Clerk webhook creates/updates the local user record.
2. Hosts submit properties and availability; admins review hosts/listings.
3. Guests browse approved listings, create date-based bookings, and start Chapa checkout.
4. Chapa callbacks/webhooks and the guest confirmation route verify payment with Chapa before updating local booking/payment state.
5. Guests cancel bookings; guests/hosts can raise disputes and admins resolve them.

The repository has role-specific pages and workflows, database migrations, profile completion, calendar overrides, payment retry, and soft deletion. This is a substantial personal-project showcase already. The findings below are based on a static code review and the checks listed at the end; provider-backed and database-backed behavior still needs end-to-end validation.

## High priority work completed in this pass

- Booking creation now locks the property row before checking overlapping bookings, serializing competing requests for that property.
- Payment state updates now require both payment and booking to still be pending. All success/failure confirmation paths use the same Chapa verification function, which checks the exact transaction reference and, on success, the expected amount and currency.
- Refund intents are persisted before the Chapa request, and provider requests run outside database transactions. Refunds stay `PENDING` and bookings stay `REFUNDING` until final provider status is reconciled; the initial Chapa response is no longer treated as completed settlement. Ambiguous outcomes need operator reconciliation because this repository does not yet have a refund reconciliation screen/job.
- Unexpected API errors now return generic messages. Request IDs are added to responses from the Express error handler and included in structured error logs; caught controller errors are logged with request metadata.

These changes are code-reviewed but still require database/provider integration tests before production use.

## Medium priority work status

- Date-only booking inputs are strictly parsed as UTC calendar dates; invalid dates are rejected.
- Unpaid pending bookings expire after a configurable TTL (`PENDING_BOOKING_TTL_MINUTES`, default 30).
- A guarded `backend/scripts/provision-admin.js` command promotes only a Clerk-synced user whose Clerk ID and email both match explicit environment values.
- Payment callbacks, retry, and guest confirmation share Chapa verification for transaction reference, amount, and currency. Provider initialization and reference-persistence errors return safe responses; unresolved pending bookings are eventually expired.
- Fixed deployment host entries were removed; configure CORS origins and `VITE_DEV_ALLOWED_HOSTS` through environment settings.
- Shared body/pagination validators, JSON size limits, and explicit client-error statuses are applied across booking, dispute, user, and property request paths. Validation is still hand-maintained rather than generated from a formal schema package.

Syntax checks pass. PostgreSQL concurrency/expiry and Clerk/Chapa provider behavior still need integration verification.

## Findings to check

### High priority

1. **Concurrent booking protection needs integration coverage.** `createBooking` now locks the property row before checking existing bookings, so all creates using this code path serialize per property. Exercise competing requests against PostgreSQL and confirm the lock is held through commit. A database exclusion constraint would also protect against future write paths that bypass this service.

2. **Late payment requires an operator reconciliation path.** Payment transitions now only apply while both records are pending, preventing a delayed callback from reviving canceled or refunded bookings. A provider success arriving after cancellation is rejected and logged; add a visible admin workflow to reconcile such a payment and issue/track a refund.

3. **Refunds need automated reconciliation.** Cancellation and dispute resolution now persist a `PENDING` refund intent before calling Chapa, and provider requests run outside DB transactions. An accepted response records the provider reference but does not mark the refund complete. Add a scheduled reconciliation worker or admin action that queries final Chapa refund status, transitions refund/payment/booking/dispute together, and handles retries idempotently.

4. **Error response sanitation needs a pass on expected client errors.** Unexpected API errors now return generic text and are logged with request metadata. Some expected service errors still become generic 500 responses because domain errors do not yet carry explicit safe status codes. Add typed domain errors so clients get consistent 4xx responses without exposing database/provider details.

### Medium priority

5. **Booking dates and availability use mixed UTC/local semantics.** Booking duration is computed in 24-hour milliseconds and dates are compared through ISO UTC date keys, while client-supplied dates and database `DateTime` values can be interpreted in local time. Normalize date-only values at API boundaries (or use database `DATE` values consistently) and test timezones around midnight and daylight-saving transitions.

6. **Payment initialization leaves a booking behind if transaction-reference persistence fails.** Booking creation commits before the Chapa call and reference update. If provider initialization or attaching the reference fails, a pending booking/payment can remain and affect availability. Add explicit expiry/cleanup for unpaid bookings and recovery for provider initialization outcomes.

7. **Clerk user synchronization is operationally required but not locally reproducible.** A new Clerk user needs webhook delivery to create the local user row. There is no seed/provisioning workflow for local development or first-admin setup. Add a documented, safe dev bootstrap command and an auditable first-admin promotion process; never ship a default admin credential.

8. **Chapa verification paths need consistent validation and idempotency.** `verifyAndUpdatePayment` checks amount/currency and optionally transaction reference; the guest return confirmation path calls `verifyPayment` and updates status without the same amount/currency/reference checks. Route both paths through one verified, idempotent transition function. Test duplicate, delayed, malformed, and out-of-order callbacks, as well as missing webhook secrets.

9. **Request validation and response status codes are uneven.** Several endpoints accept unbounded strings/arrays or return `500` for expected validation/authorization conditions. Adopt shared request schemas (for example Zod), explicit limits, and a consistent error/status mapping.

10. **Deployment configuration contains fixed origins and proxy assumptions.** The API CORS allowlist includes a hard-coded Vercel origin, while Vite allows a fixed Cloudflare host. Remove deployment-specific values from source and configure exact hosts in environment/deployment settings. Confirm SPA rewrites and API origin settings per deployment.

## Checks run

- `node --check` passed for every backend JavaScript file.
- Frontend production build could not run because frontend dependencies are not installed (`vite: not found`).
- Frontend lint could not run with the available environment: the local ESLint dependency is absent, so the command resolved to system ESLint 6.4.0, which does not understand this project's flat ESLint configuration.
- No live PostgreSQL, Clerk, Cloudinary, or Chapa credentials/provider environment were exercised. Payment, webhook, refund, and migration behavior therefore still need integration checks.

## Suggested professional upgrades

Prioritize changes that show production engineering judgment and make a strong portfolio demo:

1. **Automated quality gate:** Add focused unit/integration tests for date pricing, availability conflicts, role/ownership authorization, payment transitions, refund idempotency, and Clerk/Chapa webhook signatures. Add CI to install dependencies, lint/build the frontend, validate Prisma migrations, and run tests against a disposable PostgreSQL service.
2. **Reliable booking/payment lifecycle:** Add unpaid-booking expiry, concurrency-safe reservations, idempotency keys, durable payment/refund reconciliation, and an admin view for stuck transactions.
3. **Observability and operations:** Add request IDs, structured logs, readiness/liveness checks, error monitoring, and a small admin health/transaction dashboard. Keep secrets and personally identifying data out of logs.
4. **Seed/demo environment:** Provide realistic but clearly fictional demo listings and a repeatable local setup. Document how to create the first admin without embedding credentials in source control.
5. **Guest confidence and host tools:** Add reviews after completed stays, saved-search alerts, host response metrics, booking messaging/notifications, and clearer cancellation/refund policy surfaces. Reviews should be limited to completed bookings and protected against duplicates.
6. **Listing quality and search:** Add map/location data, filters for guest capacity and amenities, availability-aware search, image validation/optimization, and accessibility checks for forms, keyboard navigation, and contrast.
7. **Security and privacy polish:** Add rate limits on authentication-sensitive and payment endpoints, upload restrictions, security headers, request schema validation, account/data export and deletion workflows, and reviewed Terms/Privacy pages.

For a concise portfolio story, the strongest next slice is **concurrency-safe booking plus idempotent payment/refund reconciliation with integration tests and CI**. It demonstrates correctness across the hardest system boundary, not just additional screens.
