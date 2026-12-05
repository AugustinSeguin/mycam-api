import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env";
import { pool } from "./config/database";
import { asyncHandler, errorHandler, notFound } from "./http/errors";
import { apiLimiter } from "./http/middleware/rateLimiters";
import { adminRouter } from "./http/routes/admin.routes";
import { authRouter } from "./http/routes/auth.routes";
import { camerasRouter } from "./http/routes/cameras.routes";

export const createApp = () => {
  const app = express();

  app.disable("x-powered-by");
  // Derrière Nginx : req.ip = vraie IP client (rate limiting), X-Forwarded-For non falsifiable au-delà.
  app.set("trust proxy", env.TRUST_PROXY_HOPS);

  app.use(helmet({ crossOriginResourcePolicy: { policy: "same-site" } })); // audit H3
  app.use(
    cors({
      origin: env.CLIENT_URL, // audit M2 : origine exacte, plus de reflet
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      allowedHeaders: ["Content-Type"],
    })
  );
  app.use(express.json({ limit: "10kb" }));
  app.use(cookieParser());
  app.use(apiLimiter);

  app.get(
    "/health",
    asyncHandler(async (_req, res) => {
      await pool.query("SELECT 1");
      res.json({ status: "ok" });
    })
  );

  app.use("/auth", authRouter);
  app.use("/cameras", camerasRouter);
  app.use("/admin", adminRouter);

  app.use((_req, _res, next) => next(notFound("Route non trouvée.")));
  app.use(errorHandler);

  return app;
};
