import { z } from "zod";

export const ManualIncidentSchema = z.object({
  description: z.string().trim().min(3),
  location: z.string().trim().min(3),
});

export const CreateIncidentSchema = ManualIncidentSchema.extend({
  location: z.string().trim().refine(
    (value) => value.length === 0 || value.length >= 3,
    "Enter an address of at least 3 characters, or leave it blank"
  ).default(""),
  photo: z.string().max(2800000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/, "Provide a valid captured JPEG photograph").optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
}).refine((value) => (value.latitude != null) === (value.longitude != null), {
  message: "Latitude and longitude must be supplied together",
});

export const UpdateIncidentSchema = ManualIncidentSchema.partial().extend({
  status: z.enum(["pending", "dispatched", "resolved"]).optional(),
});
