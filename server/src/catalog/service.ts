import { PrismaClient } from "@prisma/client";
import { NotFoundError } from "@learning/shared";

const prisma = new PrismaClient();

export async function listProducts() {
  return prisma.product.findMany({
    where: { active: true },
    orderBy: { name: "asc" },
    include: { variants: { orderBy: [{ color: "asc" }, { size: "asc" }] } }
  });
}

export async function upsertProduct(input: {
  id?: string;
  slug: string;
  name: string;
  description: string;
  active?: boolean;
  variants: Array<{ sku: string; color: string; size: string; priceCents: number; stock: number }>;
}) {
  const product = input.id
    ? await prisma.product.update({ where: { id: input.id }, data: { slug: input.slug, name: input.name, description: input.description, active: input.active ?? true } })
    : await prisma.product.create({ data: { slug: input.slug, name: input.name, description: input.description, active: input.active ?? true } });

  await Promise.all(input.variants.map((variant) =>
    prisma.productVariant.upsert({
      where: { sku: variant.sku },
      create: { ...variant, productId: product.id },
      update: variant
    })
  ));

  return prisma.product.findUnique({ where: { id: product.id }, include: { variants: true } });
}

export async function getVariant(variantId: string) {
  const variant = await prisma.productVariant.findUnique({ where: { id: variantId }, include: { product: true } });
  if (!variant) throw new NotFoundError("Product variant");
  return variant;
}
