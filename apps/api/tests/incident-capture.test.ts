import assert from "node:assert/strict";
import { test } from "node:test";
import { CreateIncidentSchema, ManualIncidentSchema } from "../src/modules/incidents/incidents.schemas.js";

const valid = { description: "Building fire", location: "Main Street", photo: "data:image/jpeg;base64,/9j/2Q==" };

test("public reporting accepts omitted photos but validates supplied JPEGs", () => {
  assert.equal(CreateIncidentSchema.safeParse({ description: valid.description, location: valid.location }).success, true);
  assert.equal(CreateIncidentSchema.safeParse({ ...valid, photo: "https://example.com/photo.jpg" }).success, false);
  assert.equal(CreateIncidentSchema.safeParse({ ...valid, photo: "data:image/png;base64,AAAA" }).success, false);
  assert.equal(CreateIncidentSchema.safeParse(valid).success, true);
});

test("location is optional but must be a valid coordinate pair", () => {
  assert.equal(CreateIncidentSchema.safeParse({ ...valid, latitude: null, longitude: null }).success, true);
  assert.equal(CreateIncidentSchema.safeParse({ ...valid, latitude: 0, longitude: 0 }).success, true);
  assert.equal(CreateIncidentSchema.safeParse({ ...valid, latitude: 10 }).success, false);
  assert.equal(CreateIncidentSchema.safeParse({ ...valid, latitude: 91, longitude: 20 }).success, false);
  assert.equal(CreateIncidentSchema.safeParse({ ...valid, latitude: 10, longitude: -181 }).success, false);
});

test("description, address and photo size are validated; admin manual fields stay compatible", () => {
  assert.equal(CreateIncidentSchema.safeParse({ ...valid, description: "   " }).success, false);
  assert.equal(CreateIncidentSchema.safeParse({ ...valid, location: "   " }).success, true);
  assert.equal(CreateIncidentSchema.safeParse({ ...valid, location: "ab" }).success, false);
  assert.equal(CreateIncidentSchema.parse({ description: valid.description }).location, "");
  assert.equal(ManualIncidentSchema.safeParse({ description: valid.description }).success, false);
  assert.equal(CreateIncidentSchema.safeParse({ ...valid, photo: "x".repeat(2800001) }).success, false);
  assert.deepEqual(ManualIncidentSchema.parse({ description: " Fire ", location: " Main Street " }), { description: "Fire", location: "Main Street" });
});

test("incident routes associate photos and coordinates, protect manual creation, and clean up failed saves (mock storage/database)", async () => {
  Object.assign(process.env, {
    JWT_ADMIN_SECRET: "test-admin-secret", JWT_DRIVER_SECRET: "test-driver-secret",
    CORS_ORIGIN_ADMIN: "http://localhost:3000", CORS_ORIGIN_DRIVER: "http://localhost:3001",
    SUPABASE_URL: "https://example.invalid", SUPABASE_SERVICE_ROLE: "test-service-key", DEV_BYPASS_AUTH: "false",
  });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
  const { supabaseAdmin } = await import("../src/db/supabaseAdmin.js");
  const { default: router } = await import("../src/modules/incidents/incidents.routes.js");
  globalThis.fetch = realFetch;
  let inserted: any;
  let failInsert = false;
  let uploadFails = false;
  const uploads: string[] = [];
  const removed: string[] = [];
  const storage = {
    upload: async (path: string) => { uploads.push(path); return { error: uploadFails ? { message: "failed" } : null }; },
    remove: async (paths: string[]) => { removed.push(...paths); return { error: null }; },
    createSignedUrl: async (path: string) => ({ data: { signedUrl: `https://storage.invalid/${path}` }, error: null }),
  };
  (supabaseAdmin.storage as any).from = () => storage;
  (supabaseAdmin as any).from = () => {
    const chain: any = {
      insert: (value: any) => { inserted = value; return chain; },
      select: () => chain, eq: () => chain,
      single: async () => ({ data: inserted, error: failInsert ? { message: "save failed" } : null }),
      maybeSingle: async () => ({ data: inserted, error: null }),
      order: async () => ({ data: [inserted], error: null }),
    };
    return chain;
  };
  async function invoke(method: string, path: string, body: any = {}, headers: any = {}) {
    const layer = (router as any).stack.find((entry: any) => entry.route?.path === path && entry.route.methods[method]);
    return new Promise<{ status: number; body: any }>((resolve, reject) => {
      const req: any = { body, headers, _body: true, params: { id: inserted?.id } };
      let status = 200;
      const res: any = { status: (value: number) => { status = value; return res; }, json: (value: any) => resolve({ status, body: value }) };
      let index = 0;
      const next = (error?: any) => {
        if (error) return resolve({ status: error.status || 500, body: { error: error.message } });
        try { layer.route.stack[index++].handle(req, res, next); } catch (error) { reject(error); }
      };
      next();
    });
  }
  const descriptionOnly = await invoke("post", "/", { description: valid.description });
  assert.equal(descriptionOnly.status, 200);
  assert.equal(descriptionOnly.body.location, "");
  assert.equal(descriptionOnly.body.photo_path, null);
  assert.equal(descriptionOnly.body.latitude, null);
  assert.equal(descriptionOnly.body.longitude, null);
  assert.equal((await invoke("post", "/", { description: valid.description, location: valid.location })).status, 200);
  assert.equal((await invoke("post", "/", { description: valid.description, latitude: 0, longitude: 120 })).status, 200);
  assert.equal(inserted.photo_path, null);
  assert.equal(inserted.latitude, 0);
  assert.equal(inserted.longitude, 120);
  assert.equal((await invoke("post", "/", { description: " " })).status, 400);
  assert.equal((await invoke("post", "/", { ...valid, photo: "data:image/jpeg;base64,AAAA" })).status, 400);
  assert.equal(uploads.length, 0);
  const created = await invoke("post", "/", { ...valid, latitude: 0, longitude: 120 });
  assert.equal(created.status, 200);
  assert.equal(created.body.photo_path, `${created.body.id}/capture.jpg`);
  assert.equal(created.body.latitude, 0);
  assert.equal(created.body.longitude, 120);
  assert.equal(created.body.status, "pending");
  const { signAdmin } = await import("../src/lib/jwt.js");
  const headers = { authorization: `Bearer ${signAdmin({ sub: "admin", role: "admin", email: "test@example.com" })}` };
  assert.equal((await invoke("get", "/")).status, 401);
  const list = await invoke("get", "/", {}, headers);
  assert.equal(list.body[0].id, created.body.id);
  assert.equal(list.body[0].photo_url, `https://storage.invalid/${created.body.photo_path}`);
  const details = await invoke("get", "/:id", {}, headers);
  assert.equal(details.body.photo_path, created.body.photo_path);
  assert.equal((await invoke("post", "/manual", valid)).status, 401);
  assert.equal((await invoke("post", "/manual", valid, headers)).status, 200);
  failInsert = true;
  assert.equal((await invoke("post", "/", valid)).status, 500);
  assert.equal(removed.at(-1), uploads.at(-1));
  const cleanupCount = removed.length;
  assert.equal((await invoke("post", "/", { description: valid.description })).status, 500);
  assert.equal(removed.length, cleanupCount);
  failInsert = false;
  uploadFails = true;
  // Reports without photos bypass storage even when uploads are unavailable.
  assert.equal((await invoke("post", "/", { description: valid.description })).status, 200);
  assert.equal((await invoke("post", "/", valid)).status, 500);
  assert.equal((await invoke("post", "/reverse-geocode", { latitude: 0, longitude: 0 })).body.address, null);
});
