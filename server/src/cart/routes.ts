import { Router } from "express";
import { z } from "zod";
import { asyncRoute, type AuthedRequest } from "@learning/shared";
import { addCartItem, getOrCreateCart, mergeGuestCartIntoUserCart } from "./service.js";

const router = Router();

const addSchema = z.object({
  variantId: z.string(),
  quantity: z.number().int().min(1).max(20)
});

router.get("/", asyncRoute(async (req: AuthedRequest, res) => {
  const cart = await getOrCreateCart({ guestToken: req.signedCookies.cartId, user: req.user });
  if (!req.user && !req.signedCookies.cartId) res.cookie("cartId", cart.guestToken, { signed: true, httpOnly: true, sameSite: "lax" });
  res.json({ cart });
}));

router.post("/items", asyncRoute(async (req: AuthedRequest, res) => {
  const cart = await getOrCreateCart({ guestToken: req.signedCookies.cartId, user: req.user });
  const input = addSchema.parse(req.body);
  await addCartItem({ cartId: cart.id, ...input });
  res.status(201).json({ cart: await getOrCreateCart({ guestToken: cart.guestToken ?? undefined, user: req.user }) });
}));

router.post("/merge", asyncRoute(async (req: AuthedRequest, res) => {
  if (!req.user || !req.signedCookies.cartId) {
    res.status(204).send();
    return;
  }
  res.json({ cart: await mergeGuestCartIntoUserCart({ guestToken: req.signedCookies.cartId, user: req.user }) });
}));

export default router;
