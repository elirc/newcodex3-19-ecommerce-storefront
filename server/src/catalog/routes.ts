import { Router } from "express";
import { z } from "zod";
import { asyncRoute, requireAuth, requireRoles } from "@learning/shared";
import { listProducts, upsertProduct } from "./service.js";

const router = Router();

const productSchema = z.object({
  id: z.string().optional(),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  active: z.boolean().optional(),
  variants: z.array(z.object({
    sku: z.string(),
    color: z.string(),
    size: z.string(),
    priceCents: z.number().int().positive(),
    stock: z.number().int().min(0)
  }))
});

router.get("/products", asyncRoute(async (_req, res) => {
  res.json({ products: await listProducts() });
}));

router.put("/admin/products", requireAuth, requireRoles("admin"), asyncRoute(async (req, res) => {
  res.json({ product: await upsertProduct(productSchema.parse(req.body)) });
}));

export default router;
