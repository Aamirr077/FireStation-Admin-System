import { randomUUID } from "node:crypto";
import express from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { supabaseAdmin } from "../../db/supabaseAdmin.js";
import { ah } from "../../lib/ah.js";
import { validateBody } from "../../lib/validate.js";
import { authAdmin } from "../../middleware/authAdmin.js";
import {
  CreateIncidentSchema,
  ManualIncidentSchema,
  UpdateIncidentSchema,
} from "./incidents.schemas.js";

const r = express.Router();
const bucket = "incident-photos";

async function withPhoto<T extends { photo_path?: string | null }>(incident: T) {
  if (!incident.photo_path) return { ...incident, photo_url: null };
  const { data, error } = await supabaseAdmin.storage.from(bucket)
    .createSignedUrl(incident.photo_path, 3600);
  return { ...incident, photo_url: error ? null : data.signedUrl };
}

// Optional trusted reverse-geocoding adapter; coordinates remain usable on failure.
r.post("/reverse-geocode", ah(async (req, res) => {
  const { latitude, longitude } = validateBody(z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  }), req);
  if (!env.REVERSE_GEOCODING_URL) return res.json({ address: null });
  try {
    const url = new URL(env.REVERSE_GEOCODING_URL);
    url.searchParams.set("lat", String(latitude));
    url.searchParams.set("lon", String(longitude));
    url.searchParams.set("format", "jsonv2");
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return res.json({ address: null });
    const result = await response.json() as { display_name?: unknown };
    return res.json({ address: typeof result.display_name === "string" ? result.display_name.slice(0, 1000) : null });
  } catch {
    return res.json({ address: null });
  }
}));

// Keep authenticated administrative manual reporting available.
r.post("/manual", authAdmin, ah(async (req, res) => {
  const body = validateBody(ManualIncidentSchema, req);
  const { data, error } = await supabaseAdmin.from("incidents")
    .insert({ ...body, status: "pending" }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  return res.json(data);
}));

/**
 * CREATE INCIDENT (PUBLIC)
 * 👉 No auth (user reports fire)
 */
r.post(
  "/",
  express.json({ limit: "3mb" }),
  ah(async (req, res) => {
    const body = validateBody(CreateIncidentSchema, req);
    const id = randomUUID();
    let photoPath: string | null = null;

    if (body.photo) {
      const photo = Buffer.from(body.photo.split(",")[1], "base64");
      if (photo.length > 2 * 1024 * 1024 || photo.length < 4 ||
          photo[0] !== 0xff || photo[1] !== 0xd8 ||
          photo[photo.length - 2] !== 0xff || photo[photo.length - 1] !== 0xd9) {
        return res.status(400).json({ error: "Provide a valid JPEG photograph under 2 MB" });
      }
      photoPath = `${id}/capture.jpg`;
      const { error: uploadError } = await supabaseAdmin.storage.from(bucket)
        .upload(photoPath, photo, { contentType: "image/jpeg", upsert: false });
      if (uploadError) return res.status(500).json({ error: "Could not save photograph. Please try again." });
    }

    const { data, error } = await supabaseAdmin
      .from("incidents")
      .insert({
        id,
        photo_path: photoPath,
        latitude: body.latitude ?? null,
        longitude: body.longitude ?? null,
        description: body.description,
        location: body.location,
        status: "pending",
      })
      .select()
      .single();

    if (error) {
      if (photoPath) await supabaseAdmin.storage.from(bucket).remove([photoPath]);
      return res.status(500).json({ error: error.message });
    }

    return res.json(data);
  })
);

/**
 * GET ALL INCIDENTS (ADMIN)
 */
r.get(
  "/",
  authAdmin,
  ah(async (_req, res) => {
    const { data, error } = await supabaseAdmin
      .from("incidents")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    return res.json(await Promise.all((data || []).map(withPhoto)));
  })
);

/**
 * GET SINGLE INCIDENT (ADMIN)
 */
r.get(
  "/:id",
  authAdmin,
  ah(async (req, res) => {
    const { id } = req.params;

    const { data, error } = await supabaseAdmin
      .from("incidents")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    if (!data) {
      return res.status(404).json({ error: "Incident not found" });
    }

    return res.json(await withPhoto(data));
  })
);

/**
 * UPDATE INCIDENT (ADMIN)
 */
r.patch(
  "/:id",
  authAdmin,
  ah(async (req, res) => {
    const { id } = req.params;
    const body = validateBody(UpdateIncidentSchema, req);

    const { data, error } = await supabaseAdmin
      .from("incidents")
      .update(body)
      .eq("id", id)
      .select()
      .single();

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    return res.json(data);
  })
);

/**
 * DELETE INCIDENT (ADMIN) – optional
 */
r.delete(
  "/:id",
  authAdmin,
  ah(async (req, res) => {
    const { id } = req.params;

    const { data, error } = await supabaseAdmin
      .from("incidents")
      .delete()
      .eq("id", id)
      .select("photo_path");

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    const paths = (data || []).map((incident) => incident.photo_path).filter((path): path is string => Boolean(path));
    if (paths.length) {
      const { error: cleanupError } = await supabaseAdmin.storage.from(bucket).remove(paths);
      if (cleanupError) console.error("Incident deleted, but photograph cleanup failed:", cleanupError.message);
    }
    return res.json({ ok: true });
  })
);

export default r;