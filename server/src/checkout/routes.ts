import { Router } from "express";
import Stripe from "stripe";
import { z } from "zod";
import { asyncRoute, requireAuth, type AuthedRequest } from "@learning/shared";
import { createCheckoutSession, handleStripeWebhook } from "./service.js";

const router = Router();
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY ?? "sk_test_learning", { apiVersion: "2024-06-20" });

const checkoutSchema = z.object({ cartId: z.string() });

router.post("/sessions", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const input = checkoutSchema.parse(req.body);
  res.status(201).json(await createCheckoutSession(req.user!, input.cartId));
}));

router.post("/webhooks/stripe", asyncRoute(async (req, res) => {
  const signature = req.header("stripe-signature");
  const event = process.env.STRIPE_WEBHOOK_SECRET && signature
    ? stripe.webhooks.constructEvent(req.body, signature, process.env.STRIPE_WEBHOOK_SECRET)
    : req.body;

  res.json(await handleStripeWebhook(event as Stripe.Event));
}));

export default router;
