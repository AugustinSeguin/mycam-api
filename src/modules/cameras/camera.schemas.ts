import { z } from "zod";

export const cameraNameSchema = z.string().trim().min(1, "Le nom est obligatoire.").max(60);

export const cameraIdParamSchema = z.object({ cameraId: z.coerce.number().int().positive() });

export const pairCameraSchema = z.object({
  pairingCode: z.string().trim().min(8).max(32),
  name: cameraNameSchema,
});

export const updateCameraSchema = z
  .object({ name: cameraNameSchema.optional(), alertsEnabled: z.boolean().optional() })
  .refine((body) => body.name !== undefined || body.alertsEnabled !== undefined, "Rien à modifier.");

export const notificationHistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.coerce.date().optional(),
});

export type UpdateCameraInput = z.infer<typeof updateCameraSchema>;
