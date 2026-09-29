import Stripe from "stripe";
import { PrismaClient } from "@prisma/client";
import { ConflictError, NotFoundError, type SessionUser } from "@learning/shared";

const prisma = new PrismaClient();
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY ?? "sk_test_learning", { apiVersion: "2024-06-20" });

export async function createCheckoutSession(actor: SessionUser, cartId: string) {
  const cart = await prisma.cart.findUnique({
    where: { id: cartId },
    include: { items: { include: { variant: { include: { product: true } } } } }
  });
  if (!cart || cart.items.length === 0) throw new NotFoundError("Cart");

  const order = await prisma.$transaction(async (tx) => {
    let totalCents = 0;
    const order = await tx.order.create({ data: { userId: actor.id, totalCents: 0 } });

    for (const item of cart.items) {
      const variant = await tx.productVariant.findUnique({ where: { id: item.variantId } });
      if (!variant || variant.stock < item.quantity) throw new ConflictError("Inventory changed before checkout", { variantId: item.variantId });

      await tx.productVariant.update({ where: { id: variant.id }, data: { stock: { decrement: item.quantity } } });
      totalCents += variant.priceCents * item.quantity;

      await tx.orderItem.create({
        data: {
          orderId: order.id,
          variantId: variant.id,
          title: `${item.variant.product.name} / ${variant.color} / ${variant.size}`,
          sku: variant.sku,
          unitCents: variant.priceCents,
          quantity: item.quantity
        }
      });
    }

    await tx.cartItem.deleteMany({ where: { cartId } });
    return tx.order.update({ where: { id: order.id }, data: { totalCents } });
  });

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    success_url: `${process.env.WEB_ORIGIN ?? "http://localhost:5173"}/orders/${order.id}/success`,
    cancel_url: `${process.env.WEB_ORIGIN ?? "http://localhost:5173"}/cart`,
    metadata: { orderId: order.id },
    line_items: cart.items.map((item) => ({
      quantity: item.quantity,
      price_data: {
        currency: "usd",
        unit_amount: item.variant.priceCents,
        product_data: { name: `${item.variant.product.name} ${item.variant.color} ${item.variant.size}` }
      }
    }))
  }, { idempotencyKey: `checkout:${order.id}` });

  await prisma.order.update({ where: { id: order.id }, data: { stripeCheckoutSession: session.id } });
  return { orderId: order.id, checkoutUrl: session.url };
}

export async function handleStripeWebhook(event: Stripe.Event) {
  const existing = await prisma.webhookEvent.findUnique({ where: { id: event.id } });
  if (existing) return { duplicate: true };

  await prisma.webhookEvent.create({ data: { id: event.id, type: event.type } });

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const orderId = session.metadata?.orderId;
    if (orderId) {
      await prisma.order.update({ where: { id: orderId }, data: { status: "PAID" } });
    }
  }

  return { duplicate: false };
}
