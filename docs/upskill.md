# E-Commerce Storefront Upskill Lab

This guide uses the storefront to teach catalog modeling, guest carts, login cart merge, Stripe Checkout, webhooks, inventory transactions, and interview prep for commerce systems.

## Before You Start: This Repo Is Not Runnable On Its Own

This repo is a standalone copy of `apps/19-ecommerce-storefront` from the parent monorepo [elirc/newcodex3](https://github.com/elirc/newcodex3). It depends on things that live only there:

- `@learning/shared` (`packages/shared` in newcodex3) provides `asyncRoute`, `errorHandler`, `requireAuth`, `requireRoles`, and the `ConflictError` / `NotFoundError` classes.
- [server/tsconfig.json](../server/tsconfig.json) extends `../../../tsconfig.base.json`, which only resolves inside the monorepo.
- The `-w` workspace commands need the monorepo root `package.json`.

There are no tests and no migrations. Every exercise below is checkable by reading, `grep`, or `node -e`, with nothing installed.

**Inferred commands (not run; only work from the newcodex3 root):**

| Goal | Command |
| --- | --- |
| Install | `npm install` |
| Run API (port 4019 by default) | `npm run dev -w @learning/ecommerce-storefront-server` |
| Run UI | `npm run dev -w @learning/ecommerce-storefront-client` |
| Seed (needs `DATABASE_URL` and migrations) | `npm run seed -w @learning/ecommerce-storefront-server` |
| Typecheck | `npm run typecheck -w @learning/ecommerce-storefront-server` |

First files to open:

1. [index.ts](../server/src/index.ts) - middleware order, the header-based demo user, and the raw-body webhook mount.
2. [schema.prisma](../server/prisma/schema.prisma#L10-L104) - products, variants, carts, orders, webhook events.
3. [cart/service.ts](../server/src/cart/service.ts#L7-L59) and [cart/routes.ts](../server/src/cart/routes.ts) - guest/user carts and merge.
4. [checkout/service.ts](../server/src/checkout/service.ts#L8-L76) and [checkout/routes.ts](../server/src/checkout/routes.ts) - inventory decrement, Stripe session, webhook.
5. [catalog/service.ts](../server/src/catalog/service.ts#L6-L41) - product listing and admin upsert.
6. [App.tsx](../client/src/App.tsx#L17-L63) - variant picker and cart mock (local state only, no API calls).

Shared helpers referenced below are in the parent repo: [rbac.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/rbac.ts), [http.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/http.ts), [errors.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/errors.ts).

## System Map

```text
client/App.tsx                     (mock: hardcoded variants, no fetch)

server/src/index.ts                helmet, cors, cookieParser(secret), demo user from headers,
                                   express.raw for the webhook path, express.json
  -> /api/cart      cart/routes.ts      signed cartId cookie, zod
  -> /api/catalog   catalog/routes.ts   public list, admin upsert
  -> /api/checkout  checkout/routes.ts  requireAuth sessions, unauthenticated webhook
     -> services -> Prisma (Product, ProductVariant, Cart, CartItem, Order, OrderItem, WebhookEvent)
     -> Stripe (sessions.create, webhooks.constructEvent)
```

| Layer | Owns | Anchors | Must not own |
| --- | --- | --- | --- |
| UI | Variant choice, display total | [App.tsx](../client/src/App.tsx#L17-L63) | Inventory or price truth |
| Catalog service | Product reads and admin writes | [catalog/service.ts](../server/src/catalog/service.ts#L6-L35) | Payment side effects |
| Cart service | Guest/user cart identity and merge | [cart/service.ts](../server/src/cart/service.ts#L7-L59) | Order payment status |
| Checkout service | Stock decrement, order creation, Stripe session, webhook | [checkout/service.ts](../server/src/checkout/service.ts#L8-L76) | UI rendering |
| Persistence | Uniqueness (`sku`, `userId`, `guestToken`, `[cartId, variantId]`, webhook `id`) | [schema.prisma](../server/prisma/schema.prisma#L38-L104) | Provider behavior |

## Domain Glossary

| Term | Meaning | Where |
| --- | --- | --- |
| Product | Marketed item | [schema.prisma](../server/prisma/schema.prisma#L27-L36) |
| ProductVariant | Sellable SKU with its own price and stock | [schema.prisma](../server/prisma/schema.prisma#L38-L51) |
| Cart | Owned by either a `userId` or a `guestToken` (both unique, both optional) | [schema.prisma](../server/prisma/schema.prisma#L53-L63) |
| CartItem | Quantity of one variant in one cart | [schema.prisma](../server/prisma/schema.prisma#L65-L74) |
| Order / OrderItem | Purchase record with price and SKU snapshotted per line | [schema.prisma](../server/prisma/schema.prisma#L76-L98) |
| WebhookEvent | Provider event id, used for dedupe | [schema.prisma](../server/prisma/schema.prisma#L100-L104) |

## Key Flows

### Flow: Identity (Demo Only)

There is no login or JWT here. [index.ts](../server/src/index.ts#L15-L20) builds `req.user` from request headers: `x-user-id` makes you that user, and any `x-admin` header makes you `admin`. Treat every "requires admin" claim below as "requires sending a header". This is the first thing to replace before anything is real.

### Flow: Guest Cart And Add Item

| Step | File | What happens | Risk |
| --- | --- | --- | --- |
| Identify cart | [cart/service.ts](../server/src/cart/service.ts#L7-L24) | Upserts by `userId`, or by `guestToken` (a new UUID if none) | |
| Set cookie | [cart/routes.ts](../server/src/cart/routes.ts#L13-L17) | Only `GET /api/cart` sets the signed `cartId` cookie | `POST /items` with no cookie creates a fresh guest cart and never tells the browser its token, so the items are orphaned |
| Check stock | [cart/service.ts](../server/src/cart/service.ts#L27-L28) | Rejects if `variant.stock < input.quantity` | Ignores what is already in the cart; a missing variant is reported as 409, not 404 |
| Upsert item | [cart/service.ts](../server/src/cart/service.ts#L30-L34) | Creates or increments the line | Repeated adds can exceed stock |

### Flow: Merge Guest Cart On Login

[mergeGuestCartIntoUserCart](../server/src/cart/service.ts#L37-L59) runs in one transaction: find guest cart, upsert user cart, upsert each line with `increment`, delete guest cart. It does not re-check stock, and its return value includes `items` only (no `variant`/`product`), a different shape from `getOrCreateCart`. The route ([cart/routes.ts](../server/src/cart/routes.ts#L26-L32)) does not clear the now-dangling cookie.

### Flow: Checkout And Inventory Decrement

| Step | File | What happens | Risk |
| --- | --- | --- | --- |
| Load cart | [checkout/service.ts](../server/src/checkout/service.ts#L9-L13) | Loads any cart by the `cartId` in the body | No ownership check: any authenticated user can check out any cart id |
| Allocate | [checkout/service.ts](../server/src/checkout/service.ts#L15-L40) | Creates order, re-reads each variant, checks stock, decrements, snapshots line, clears cart | Read-then-decrement is not conditional and not locked, so two checkouts can both pass the check |
| Stripe session | [checkout/service.ts](../server/src/checkout/service.ts#L42-L55) | Line items use `item.variant.priceCents` from the cart read **before** the transaction | Order total uses the price read inside the transaction (L24); if a price changed in between, Stripe charges a different amount than `totalCents` |
| Store session | [checkout/service.ts](../server/src/checkout/service.ts#L57-L58) | Saves session id | If Stripe fails, stock is already decremented and the order stays `PENDING` forever |

### Flow: Stripe Webhook Marks Order Paid

| Step | File | What happens | Risk |
| --- | --- | --- | --- |
| Body | [index.ts](../server/src/index.ts#L21-L22) | `express.raw` runs first on the webhook path, so `req.body` is a `Buffer`; `express.json` then skips it | Correct for signature verification |
| Verify | [checkout/routes.ts](../server/src/checkout/routes.ts#L17-L24) | Verifies only if `STRIPE_WEBHOOK_SECRET` **and** a signature header exist; otherwise uses `req.body` as the event | In the fallback the "event" is a raw Buffer, so `event.id` is `undefined` and the handler fails. Even if it parsed, an unsigned path would let anyone mark orders paid |
| Dedupe | [checkout/service.ts](../server/src/checkout/service.ts#L62-L65) | `findUnique` then `create` | Two concurrent deliveries can both pass `findUnique`; the second `create` hits the primary key and returns 500 |
| Effect | [checkout/service.ts](../server/src/checkout/service.ts#L67-L73) | Sets order `PAID` | The event row is written **before** the effect. If the update fails, Stripe's retry is answered `{ duplicate: true }` and the order is never paid |

## Stack Mastery

**Transactions:** [checkout/service.ts](../server/src/checkout/service.ts#L15-L40) groups stock decrement, order lines, and cart clearing. A transaction gives atomicity, not mutual exclusion. Senior answer: conditional decrement (`updateMany where stock >= qty`, check `count`), or `SELECT ... FOR UPDATE`, plus a reservation/compensation story for payment failure.

**Idempotency:** two different kinds live here. Client-side: Stripe `idempotencyKey: checkout:${order.id}` ([L55](../server/src/checkout/service.ts#L55)), which only protects retries of the same order, not a double-clicked checkout (that creates two orders). Provider-side: `WebhookEvent` dedupe.

**Prisma upsert needs a unique key:** `userId`, `guestToken`, `cartId_variantId`, and `sku` are all `@unique` in the schema, which is what makes each upsert legal.

**Admin upsert:** [catalog/service.ts](../server/src/catalog/service.ts#L22-L34) writes the product, then upserts variants by SKU with `Promise.all`, outside any transaction. A failure leaves a partial product. Because the `update` branch does not touch `productId`, sending a SKU that belongs to another product silently edits that other product's variant.

**React derived totals:** [App.tsx](../client/src/App.tsx#L21) derives `total` with `useMemo`; display only, never authoritative.

## Exercises

Each exercise has a **Check** you can run against the code as it is.

1. **Find the identity source.** Goal: explain how a request becomes an admin.
   **Check:** `grep -n "x-admin" server/src/index.ts` prints line 17. Write one sentence on why this is acceptable in a learning scaffold and what replaces it in production.

2. **Explain the webhook body.** Goal: say what type `req.body` has inside the webhook handler and why.
   **Check:** `grep -n "express.raw\|express.json" server/src/index.ts` prints lines 21 and 22 (raw first). Then explain why the no-secret fallback at [checkout/routes.ts](../server/src/checkout/routes.ts#L19-L21) cannot work.

3. **Fix the cart stock check on paper.** Goal: rewrite the guard so it accounts for the existing line quantity.
   **Check:** `grep -n "variant.stock < input.quantity" server/src/cart/service.ts` prints line 28; your version must read the current `CartItem` (or use a conditional write) before comparing.

4. **Spot the two prices.** Goal: find where the order total and the Stripe charge get their prices.
   **Check:** `grep -n "priceCents" server/src/checkout/service.ts` prints lines 24, 32, and 51. Lines 24 and 32 use `variant` (read inside the transaction); line 51 uses `item.variant` (read before it).

5. **Prove there is no ownership check.** Goal: show checkout never compares the cart's owner with the actor.
   **Check:** `grep -n "userId\|cart.user" server/src/checkout/service.ts` prints only line 17 (the order create). Draft the guard you would add after line 13.

6. **Order the webhook steps.** Goal: list the four Prisma calls in `handleStripeWebhook` and say which order would make retries safe.
   **Check:** `grep -n "webhookEvent\|order.update" server/src/checkout/service.ts` shows `findUnique` (62), `create` (65), then `order.update` (71). A safe design does the effect and the event insert in one transaction.

7. **Find dead enum values.** Goal: list `OrderStatus` values the code never sets.
   **Check:** `grep -rn "FULFILLING\|SHIPPED\|CANCELLED" server/src | wc -l` prints `0`. Only `PENDING` (default) and `PAID` are used.

8. **Mock vs seed parity.** Goal: confirm the client mock matches the seed data.
   **Check:** `grep -c "sku:" server/prisma/seed.ts` prints `3`; the three variants in [App.tsx](../client/src/App.tsx#L11-L15) have the same colors, sizes, prices, and stock. Then: `node -e 'console.log("$"+((12900+14900*2)/100).toFixed(2))'` prints `$427.00`, the total the UI shows for one Black/Small plus two Black/Large. Note the UI lets you add more units than `stock`, and its Checkout button has no `onClick`.

## Code Reading Gym

1. [cart/service.ts](../server/src/cart/service.ts#L7-L24): identity source and the unique keys each upsert relies on.
2. [cart/service.ts](../server/src/cart/service.ts#L37-L59): what is rolled back if the transaction fails halfway.
3. [checkout/service.ts](../server/src/checkout/service.ts#L15-L40): which invariant the transaction protects and which it does not.
4. [checkout/service.ts](../server/src/checkout/service.ts#L61-L76): webhook idempotency and its ordering bug.
5. [App.tsx](../client/src/App.tsx#L23-L29): immutable cart update.

Fake-code contrast:

```ts
// Illustrative fake code: not from this repo.
await prisma.order.create({ data: { totalCents: req.body.totalCents } });
```

Better shape: compute totals from variant prices on the server, as [checkout/service.ts](../server/src/checkout/service.ts#L19-L39) does.

Review kata: a PR marks an order paid when the browser lands on `success_url`. Blocking finding: payment status must come from the verified webhook.

## Quality Engineering

No tests exist. Recipes to write first:

- Same guest token returns the same cart ([cart/service.ts](../server/src/cart/service.ts#L17-L23)).
- Merge sums quantities and deletes the guest cart ([cart/service.ts](../server/src/cart/service.ts#L48-L57)).
- Checkout rejects insufficient stock ([checkout/service.ts](../server/src/checkout/service.ts#L20-L21)) and rejects someone else's cart (fails today).
- Duplicate webhook returns `{ duplicate: true }` ([checkout/service.ts](../server/src/checkout/service.ts#L62-L63)).
- Admin upsert creates/updates variants by SKU ([catalog/service.ts](../server/src/catalog/service.ts#L26-L32)).

Debug scenarios:

1. Guest items vanish: was the `cartId` cookie ever set? Only `GET /api/cart` sets it.
2. Inventory goes negative: read-then-decrement at [checkout/service.ts](../server/src/checkout/service.ts#L20-L23).
3. Order stuck `PENDING`: Stripe failure after commit, or a webhook whose effect failed after the event row was written.
4. Stripe amount differs from `totalCents`: price changed between the two reads.

Security checklist:

- Replace header identity ([index.ts](../server/src/index.ts#L15-L20)) with real auth.
- `COOKIE_SECRET` and `STRIPE_SECRET_KEY` fall back to hardcoded defaults ([index.ts](../server/src/index.ts#L14), [checkout/service.ts](../server/src/checkout/service.ts#L6)); fail fast instead.
- Never accept an unverified webhook; remove the fallback branch.
- Check cart ownership in checkout.
- Cookie-authenticated mutations need a CSRF strategy (`sameSite: "lax"` helps but is not the whole answer).

## Contribution Practice

Good first tickets:

1. Low-stock badge (stock < 5) in [App.tsx](../client/src/App.tsx#L38-L46).
2. Cart stock guard including existing quantity ([cart/service.ts](../server/src/cart/service.ts#L26-L34)).
3. Set the `cartId` cookie in `POST /items` too ([cart/routes.ts](../server/src/cart/routes.ts#L19-L24)).
4. Return 404 for a missing variant instead of 409.
5. Use Stripe price data from the same read as `totalCents`.

Mid-level tickets:

1. Cart ownership check in checkout.
2. Conditional stock decrement and a test for two concurrent checkouts.
3. Webhook effect + event insert in one transaction.
4. Order history endpoint (`Order` has a `userId` relation but no route reads it).

Senior projects:

1. Payment state machine with cancellation and refunds (the unused `CANCELLED` status is a start).
2. Inventory reservation with expiry for abandoned Stripe sessions.
3. Webhook processing queue with retries and dead-letter handling.

## Interview Prep From This App

- `Promise.all` in [catalog/service.ts](../server/src/catalog/service.ts#L26-L32): when are parallel writes safe, and what happens on partial failure?
- Why is the UI total not authoritative?
- Design a checkout system. Junior: cart and order. Mid-level: Stripe session and webhooks. Senior: reservations, idempotency, compensation, observability.
- What would you block if a PR accepted `priceCents` from the browser?

## Risk Register

| Risk | Evidence | Impact | Confidence | Suggested fix |
| --- | --- | --- | --- | --- |
| Checkout of another user's cart | [checkout/service.ts](../server/src/checkout/service.ts#L9-L13) | IDOR | Confirmed by reading | Compare cart owner with actor |
| Oversell | [checkout/service.ts](../server/src/checkout/service.ts#L20-L23) | Negative stock | Medium | Conditional decrement or row lock |
| Webhook effect lost on failure | [checkout/service.ts](../server/src/checkout/service.ts#L65-L71) | Paid order stays `PENDING` | Confirmed by reading | One transaction for event + effect |
| Charge differs from order total | Lines 24 vs 51 | Accounting mismatch | Low likelihood, confirmed path | Single price read |
| Header-based admin | [index.ts](../server/src/index.ts#L17) | Anyone can upsert products | Confirmed (demo by design) | Real auth |

## Verification Notes

Re-verified on 2026-10-06 by reading every file in this repo plus `packages/shared` in the parent newcodex3 repo. All grep and `node -e` checks above were executed and their outputs quoted. Nothing was installed, built, or run as a server; no Stripe calls were made.
