import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.webhookEvent.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.cartItem.deleteMany();
  await prisma.cart.deleteMany();
  await prisma.productVariant.deleteMany();
  await prisma.product.deleteMany();
  await prisma.user.deleteMany();

  await prisma.user.create({ data: { id: "shopper-1", email: "shopper@example.com", name: "Shopper Example" } });
  await prisma.product.create({
    data: {
      slug: "atlas-travel-pack",
      name: "Atlas Travel Pack",
      description: "A structured everyday bag with durable materials and travel-ready organization.",
      variants: {
        create: [
          { sku: "ATP-BLK-S", color: "Black", size: "Small", priceCents: 12900, stock: 18 },
          { sku: "ATP-BLK-L", color: "Black", size: "Large", priceCents: 14900, stock: 9 },
          { sku: "ATP-GRN-L", color: "Forest", size: "Large", priceCents: 14900, stock: 4 }
        ]
      }
    }
  });
}

main().finally(async () => prisma.$disconnect());
