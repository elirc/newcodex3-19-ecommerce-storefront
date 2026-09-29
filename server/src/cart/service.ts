import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { ConflictError, type SessionUser } from "@learning/shared";

const prisma = new PrismaClient();

export async function getOrCreateCart(input: { guestToken?: string; user?: SessionUser }) {
  if (input.user) {
    return prisma.cart.upsert({
      where: { userId: input.user.id },
      create: { userId: input.user.id },
      update: {},
      include: { items: { include: { variant: { include: { product: true } } } } }
    });
  }

  const guestToken = input.guestToken ?? crypto.randomUUID();
  return prisma.cart.upsert({
    where: { guestToken },
    create: { guestToken },
    update: {},
    include: { items: { include: { variant: { include: { product: true } } } } }
  });
}

export async function addCartItem(input: { cartId: string; variantId: string; quantity: number }) {
  const variant = await prisma.productVariant.findUnique({ where: { id: input.variantId } });
  if (!variant || variant.stock < input.quantity) throw new ConflictError("Insufficient inventory for cart quantity");

  return prisma.cartItem.upsert({
    where: { cartId_variantId: { cartId: input.cartId, variantId: input.variantId } },
    create: { cartId: input.cartId, variantId: input.variantId, quantity: input.quantity },
    update: { quantity: { increment: input.quantity } }
  });
}

export async function mergeGuestCartIntoUserCart(input: { guestToken: string; user: SessionUser }) {
  return prisma.$transaction(async (tx) => {
    const guestCart = await tx.cart.findUnique({ where: { guestToken: input.guestToken }, include: { items: true } });
    const userCart = await tx.cart.upsert({
      where: { userId: input.user.id },
      create: { userId: input.user.id },
      update: {}
    });

    if (!guestCart) return userCart;

    for (const item of guestCart.items) {
      await tx.cartItem.upsert({
        where: { cartId_variantId: { cartId: userCart.id, variantId: item.variantId } },
        create: { cartId: userCart.id, variantId: item.variantId, quantity: item.quantity },
        update: { quantity: { increment: item.quantity } }
      });
    }

    await tx.cart.delete({ where: { id: guestCart.id } });
    return tx.cart.findUnique({ where: { id: userCart.id }, include: { items: true } });
  });
}
