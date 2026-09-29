import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { errorHandler } from "@learning/shared";
import cartRoutes from "./cart/routes.js";
import catalogRoutes from "./catalog/routes.js";
import checkoutRoutes from "./checkout/routes.js";

const app = express();

app.use(helmet());
app.use(cors({ origin: process.env.WEB_ORIGIN ?? "http://localhost:5173", credentials: true }));
app.use(cookieParser(process.env.COOKIE_SECRET ?? "learning-cookie-secret"));
app.use((req, _res, next) => {
  req.user = req.header("x-user-id")
    ? { id: req.header("x-user-id")!, email: req.header("x-user-email") ?? "shopper@example.com", roles: req.header("x-admin") ? ["admin"] : ["reader"] }
    : undefined;
  next();
});
app.use("/api/checkout/webhooks/stripe", express.raw({ type: "application/json" }));
app.use(express.json());

app.get("/health", (_req, res) => res.json({ ok: true, service: "ecommerce-storefront" }));
app.use("/api/cart", cartRoutes);
app.use("/api/catalog", catalogRoutes);
app.use("/api/checkout", checkoutRoutes);
app.use(errorHandler);

app.listen(process.env.PORT ?? 4019, () => {
  console.log("E-commerce API listening");
});
