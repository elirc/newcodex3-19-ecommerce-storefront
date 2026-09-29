# E-Commerce Storefront Upskill Lab

This guide uses the storefront to teach catalog modeling, guest carts, login cart merge, Stripe Checkout, webhooks, inventory transactions, and full-stack interview prep for commerce systems.

## Fast Track

**Inferred commands:** from [server/package.json](../server/package.json) and [client/package.json](../client/package.json).

| Goal | Command | Status |
| --- | --- | --- |
| Install | `npm install` from repo root | Inferred, not run |
| Run API | `npm run dev -w @learning/ecommerce-storefront-server` | Inferred, not run |
| Run UI | `npm run dev -w @learning/ecommerce-storefront-client` | Inferred, not run |
| Seed | `npm run seed -w @learning/ecommerce-storefront-server` | Inferred, not run |
| Typecheck | `npm run typecheck -w @learning/ecommerce-storefront-server` | Inferred, not run |

First files to open:

1. [schema.prisma](../server/prisma/schema.prisma#L10-L104) - product variants, carts, orders, webhook events.
2. [cart/service.ts](../server/src/cart/service.ts#L7-L59) - guest/user carts and merge.
3. [checkout/service.ts](../server/src/checkout/service.ts#L8-L76) - inventory decrement, Stripe session, webhook idempotency.
4. [catalog/service.ts](../server/src/catalog/service.ts#L6-L41) - product listing and admin upsert.
5. [App.tsx](../client/src/App.tsx#L17-L63) - variant selection and cart UI.

Fast win: add a low-stock badge to [App.tsx](../client/src/App.tsx#L38-L46) when a variant has fewer than five units. Teach-back: explain why variant-level inventory belongs in [ProductVariant](../server/prisma/schema.prisma#L38-L51), not only `Product`.

## System Map

```text
React product/cart UI
  -> cart API with signed cookie or user session
    -> cart service
      -> checkout service transaction
        -> Stripe Checkout
          -> Stripe webhook
            -> order status update
```

| Layer | Owns | Anchors | Must not own |
| --- | --- | --- | --- |
| UI | Variant choice, cart display, checkout intent | [App.tsx](../client/src/App.tsx#L17-L63) | Inventory truth |
| Catalog service | Product reads and admin writes | [catalog/service.ts](../server/src/catalog/service.ts#L6-L41) | Payment side effects |
| Cart service | Guest/user cart identity and merge | [cart/service.ts](../server/src/cart/service.ts#L7-L59) | Order payment status |
| Checkout service | Inventory allocation, order creation, Stripe integration | [checkout/service.ts](../server/src/checkout/service.ts#L8-L76) | UI rendering |
| Persistence | Products, variants, carts, orders, webhooks | [schema.prisma](../server/prisma/schema.prisma#L27-L104) | Provider API behavior |

## Domain Glossary

| Term | Meaning | Where |
| --- | --- | --- |
| Product | Marketed item | [schema.prisma](../server/prisma/schema.prisma#L27-L36) |
| ProductVariant | Sellable SKU with price and stock | [schema.prisma](../server/prisma/schema.prisma#L38-L51) |
| Cart | Guest or user-held intent to buy | [schema.prisma](../server/prisma/schema.prisma#L53-L63) |
| CartItem | Quantity of a variant in cart | [schema.prisma](../server/prisma/schema.prisma#L65-L74) |
| Order | Durable purchase record | [schema.prisma](../server/prisma/schema.prisma#L76-L86) |
| WebhookEvent | Idempotency record for provider callbacks | [schema.prisma](../server/prisma/schema.prisma#L100-L104) |

## Key Flows

### Flow: Guest Cart Creation And Add Item

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Identify cart | Service | [cart/service.ts](../server/src/cart/service.ts#L7-L23) | Uses user id or guest token | Cookie tampering if unsigned |
| Check stock | Service | [cart/service.ts](../server/src/cart/service.ts#L26-L29) | Rejects item when requested quantity exceeds stock | Stock can change before checkout |
| Upsert item | Service | [cart/service.ts](../server/src/cart/service.ts#L30-L34) | Adds or increments variant quantity | Exceeding stock after increment is a possible risk |

Drill: modify the stock check on paper so it accounts for existing cart quantity.

### Flow: Merge Guest Cart On Login

| Step | Owner | File | What happens | Data shape | Risk |
| --- | --- | --- | --- | --- | --- |
| Start | Service | [cart/service.ts](../server/src/cart/service.ts#L37-L44) | Finds guest cart and upserts user cart | `Cart` | User id uniqueness required |
| Merge | Transaction | [cart/service.ts](../server/src/cart/service.ts#L48-L54) | Upserts each guest item into user cart | `CartItem` | Quantity can exceed stock |
| Cleanup | Transaction | [cart/service.ts](../server/src/cart/service.ts#L56-L58) | Deletes guest cart and returns user cart | `Cart` | Must not lose items if transaction fails |

Senior noticing: the transaction preserves item merge plus guest cleanup, but does not re-check inventory during merge.

### Flow: Checkout And Inventory Decrement

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Load cart | Service | [checkout/service.ts](../server/src/checkout/service.ts#L8-L13) | Includes items, variants, products | Cart ownership check should be explicit |
| Allocate inventory | Transaction | [checkout/service.ts](../server/src/checkout/service.ts#L15-L40) | Creates order, checks stock, decrements, creates items, clears cart | Race if stock update is not locked/conditional |
| Create Stripe session | Provider | [checkout/service.ts](../server/src/checkout/service.ts#L42-L55) | Sends line items and idempotency key | Provider outage after inventory decrement |
| Store session | Service | [checkout/service.ts](../server/src/checkout/service.ts#L57-L58) | Saves session id | Orphan order if Stripe call fails |

### Flow: Stripe Webhook Marks Order Paid

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Idempotency | Service | [checkout/service.ts](../server/src/checkout/service.ts#L61-L65) | Records event id once | Race if two handlers process same event |
| Dispatch | Service | [checkout/service.ts](../server/src/checkout/service.ts#L67-L73) | Handles checkout completed | Missing signature verification in non-prod path |
| Persist | DB | [schema.prisma](../server/prisma/schema.prisma#L76-L86) | Updates order status to `PAID` | Must not trust client success URL |

## Stack Mastery

**Transactions and consistency:** [checkout/service.ts](../server/src/checkout/service.ts#L15-L40) is the core commerce invariant: stock decrement, order creation, and cart clearing must behave as one unit. Senior interview answer discusses conditional updates, row locks, reservation windows, and payment failure compensation.

**Idempotency:** Stripe Checkout uses an idempotency key at [checkout/service.ts](../server/src/checkout/service.ts#L42-L55), and webhooks are deduplicated at [checkout/service.ts](../server/src/checkout/service.ts#L61-L65). Mid-level answer distinguishes client retry idempotency from provider webhook idempotency.

**React derived totals:** [App.tsx](../client/src/App.tsx#L17-L23) derives total from cart state. Pitfall: never trust client totals for charging.

**Prisma upsert:** Cart and variant writes use upsert at [cart/service.ts](../server/src/cart/service.ts#L18-L23) and [catalog/service.ts](../server/src/catalog/service.ts#L26-L32). Strong answer includes uniqueness requirements.

## Pattern Cards

### Pattern: Variant As Sellable Unit

**Problem:** Product attributes have distinct stock/price/SKU.
**Real example:** [schema.prisma](../server/prisma/schema.prisma#L38-L51).
**Second example:** UI variant selection at [App.tsx](../client/src/App.tsx#L38-L44).
**Failure modes:** decrementing product-level stock when SKUs differ.
**Drill:** Add "material" as a variant attribute and list impacted files.

### Pattern: Guest-To-User Cart Merge

**Problem:** Preserve guest shopping intent after login.
**Real example:** [cart/service.ts](../server/src/cart/service.ts#L37-L59).
**Second example:** `Cart` supports both `userId` and `guestToken` at [schema.prisma](../server/prisma/schema.prisma#L53-L63).
**Failure modes:** duplicate carts, lost guest items, stock overcommit.

### Pattern: Webhook Idempotency Table

**Problem:** Providers retry events.
**Real example:** [checkout/service.ts](../server/src/checkout/service.ts#L61-L65).
**Second example:** schema model at [schema.prisma](../server/prisma/schema.prisma#L100-L104).
**Failure modes:** process event twice, store event after side effect, no unique id.

### Pattern: Server-Trusted Money

**Problem:** Clients can lie about totals.
**Real example:** totals calculated from variant prices in [checkout/service.ts](../server/src/checkout/service.ts#L19-L39).
**Second example:** UI total is display-only at [App.tsx](../client/src/App.tsx#L21-L59).
**Failure modes:** accepting price from browser.

## Code Reading Gym

Annotation drills:

1. [cart/service.ts](../server/src/cart/service.ts#L7-L23): annotate identity source and uniqueness constraints.
2. [cart/service.ts](../server/src/cart/service.ts#L37-L59): annotate transaction and failure behavior.
3. [checkout/service.ts](../server/src/checkout/service.ts#L15-L40): annotate consistency invariants.
4. [checkout/service.ts](../server/src/checkout/service.ts#L61-L76): annotate webhook idempotency.
5. [App.tsx](../client/src/App.tsx#L23-L29): annotate immutable cart update.

Fake-code contrast:

```ts
// Illustrative fake code: not from this repo.
await prisma.order.create({ data: { totalCents: req.body.totalCents } });
```

Better shape: compute totals from trusted variant prices inside [checkout/service.ts](../server/src/checkout/service.ts#L19-L39).

Review kata: a PR marks an order paid after the frontend returns from `success_url`. Blocking finding: payment status must come from webhook handling at [checkout/service.ts](../server/src/checkout/service.ts#L67-L72).

## Quality Engineering

Testing recipes:

- Guest cart creation returns same cart for same token at [cart/service.ts](../server/src/cart/service.ts#L17-L23).
- Merge preserves quantities and deletes guest cart at [cart/service.ts](../server/src/cart/service.ts#L48-L57).
- Checkout rejects insufficient stock at [checkout/service.ts](../server/src/checkout/service.ts#L19-L23).
- Webhook duplicate returns `{ duplicate: true }` at [checkout/service.ts](../server/src/checkout/service.ts#L61-L64).
- Admin upsert creates/updates variants by SKU at [catalog/service.ts](../server/src/catalog/service.ts#L26-L32).

Debug scenarios:

1. Guest cart disappears after login: inspect [mergeGuestCartIntoUserCart](../server/src/cart/service.ts#L37-L59).
2. Inventory goes negative: inspect checkout stock check and decrement at [checkout/service.ts](../server/src/checkout/service.ts#L19-L24).
3. Order stuck pending: inspect webhook event handling at [checkout/service.ts](../server/src/checkout/service.ts#L67-L72).
4. Product variant missing in catalog: inspect [upsertProduct](../server/src/catalog/service.ts#L14-L35).
5. Duplicate webhook effects: inspect [WebhookEvent](../server/prisma/schema.prisma#L100-L104).

Security checklist:

- Never trust client totals or variant prices.
- Verify Stripe signatures in production.
- Checkout must confirm cart ownership before creating an order.
- Admin product routes must require admin role.
- Signed, HTTP-only cart cookies are appropriate; add CSRF strategy for cookie-auth mutations.
- Do not log payment secrets or webhook payload secrets.

## Contribution Practice

Good first tickets:

1. Add low-stock UI badge. Anchor: [App.tsx](../client/src/App.tsx#L38-L46).
2. Add cart quantity stock guard including existing quantity. Anchor: [cart/service.ts](../server/src/cart/service.ts#L26-L34).
3. Add webhook event type enum or constants. Anchor: [checkout/service.ts](../server/src/checkout/service.ts#L67-L72).
4. Add empty cart UI state. Anchor: [App.tsx](../client/src/App.tsx#L50-L59).
5. Add test plan for guest cart merge. Anchor: [cart/service.ts](../server/src/cart/service.ts#L37-L59).

Mid-level tickets:

1. Add explicit cart ownership check to checkout.
2. Add inventory reservation expiration for abandoned checkout sessions.
3. Add order history endpoint and UI.
4. Add admin inventory adjustment audit log.

Senior projects:

1. Design robust payment state machine with cancellation and refund states.
2. Design concurrency-safe inventory allocation using conditional updates or row locks.
3. Design a webhook processing queue with retries and dead-letter handling.

## Interview Prep From This App

Language/runtime:

- Explain `Promise.all` in [catalog/service.ts](../server/src/catalog/service.ts#L26-L32), and when parallel writes are safe.

Framework:

- Why is the total derived with `useMemo` in [App.tsx](../client/src/App.tsx#L21-L21), and why is it not authoritative?

System design:

- Design a checkout system. Junior: cart and order. Mid-level: Stripe session and webhooks. Senior: inventory locks/reservations, idempotency, retries, compensation, fraud, observability.

Code review:

- What would you block if a PR accepts `priceCents` from the browser?

Behavioral:

- "Tell me about protecting a critical invariant." Use inventory decrement in [checkout/service.ts](../server/src/checkout/service.ts#L19-L24).

## Risk Register

| Risk | Evidence | Impact | Confidence | Suggested fix |
| --- | --- | --- | --- | --- |
| Checkout lacks explicit cart ownership check | [checkout/service.ts](../server/src/checkout/service.ts#L8-L13) | IDOR purchase/order issue | Medium | Ensure cart belongs to actor |
| Inventory race possible | [checkout/service.ts](../server/src/checkout/service.ts#L19-L24) | Oversell | Medium | Row lock or conditional decrement |
| Inventory decremented before Stripe session succeeds | [checkout/service.ts](../server/src/checkout/service.ts#L15-L57) | Orphan reservation/order | Medium | Reservation state and compensation |

## Verification Notes

Inspected on 2026-07-04: cart service, checkout service, catalog service, Prisma schema, React app, package scripts. Commands were limited to file inspection; no provider integrations or tests were run.
