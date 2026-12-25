import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env";
import { pool } from "./config/database";
import { asyncHandler } from "./http/asyncHandler";
import { errorHandler } from "./http/errorHandler";
import { apiLimiter } from "./http/middleware/rateLimiters";
import { adminRouter } from "./modules/admin/admin.routes";
import { authRouter } from "./modules/auth/auth.routes";
import { camerasRouter } from "./modules/cameras/camera.routes";
import { pushRouter } from "./modules/push/push.routes";
import { notFound } from "./shared/errors";

/** Application Express (HTTP uniquement). Les WebSockets sont branchés dans server.ts. */
export const createApp = () => {
  const app = express();

  app.disable("x-powered-by");
  // Derrière Nginx : req.ip = vraie IP client (rate limiting), X-Forwarded-For non falsifiable au-delà.
  app.set("trust proxy", env.TRUST_PROXY_HOPS);

  app.use(helmet({ crossOriginResourcePolicy: { policy: "same-site" } }));
  app.use(
    cors({
      origin: env.CLIENT_URL,
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      allowedHeaders: ["Content-Type"],
    }),
  );
  app.use(express.json({ limit: "10kb" }));
  app.use(cookieParser());
  app.use(apiLimiter);

  app.get(
    "/health",
    asyncHandler(async (_req, res) => {
      await pool.query("SELECT 1");
      res.json({ status: "ok" });
    }),
  );

  app.use("/auth", authRouter);
  app.use("/cameras", camerasRouter);
  app.use("/admin", adminRouter);
  app.use("/push", pushRouter);

  app.use((_req, _res, next) => next(notFound("Route non trouvée.")));
  app.use(errorHandler);

  return app;
};
