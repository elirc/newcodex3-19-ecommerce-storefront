# 19. E-Commerce Storefront

Enterprise patterns demonstrated:

- Product catalog with variant-level inventory.
- Guest cart persisted by signed cookie and merged on login.
- Checkout flow using Stripe Checkout sessions in test mode.
- Webhook endpoint with idempotency records.
- Inventory decrement in a database transaction.
- Admin product management boundary (the `Order` model supports order history, but no order-history endpoint exists yet).

The cart is modeled independently from orders so abandoned cart, guest cart, and login merge behavior remain explicit.
