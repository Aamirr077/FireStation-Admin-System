"use client";

import { useEffect, useState } from "react";
import YTShell from "../../../components/Shell";
import { apiGet, apiPost, apiDelete } from "../../../lib/api";
import { getAdminToken } from "../../../lib/auth";

type Incident = {
  id: string;
  description: string;
  location: string;
  status: string;
  created_at?: string;
  photo_url?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

export default function IncidentsPage() {
  const token = getAdminToken();

  const [selected, setSelected] = useState<Incident | null>(null);
  const [rows, setRows] = useState<Incident[]>([]);
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  async function load() {
    const r = await apiGet("/incidents", token);
    setRows(r || []);
  }

  useEffect(() => {
    if (!token) {
      window.location.href = "/login";
      return;
    }

    (async () => {
      try {
        await load();
      } catch (e: any) {
        setMsg(e?.message || "Failed to load incidents");
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  useEffect(() => {
    if (!token) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") load().catch(() => setMsg("Could not refresh incidents. Retrying shortly."));
    }, 15000);
    return () => window.clearInterval(timer);
  }, [token]);

  async function openIncident(id: string) {
    try {
      setSelected(await apiGet(`/incidents/${id}`, token));
    } catch (error: any) {
      setMsg(error?.message || "Could not load incident details");
    }
  }

  async function create() {
    if (!description.trim() || !location.trim()) {
      setMsg("Description and location required");
      return;
    }

    setSaving(true);
    try {
      await apiPost(
        "/incidents/manual",
        {
          description,
          location,
        },
        token
      );

      setMsg("Incident created");
      setDescription("");
      setLocation("");

      await load();
    } catch (e: any) {
      setMsg(e?.message || "Failed to create");
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete incident?")) return;

    try {
      await apiDelete(`/incidents/${id}`, token);
      setMsg("Deleted");
      await load();
    } catch (e: any) {
      setMsg(e?.message || "Failed to delete");
    }
  }

  return (
    <YTShell title="Incidents">
      <div className="max-w-[1000px] space-y-6">
        {/* CREATE */}
        <div className="bg-white border p-6 space-y-4">
          <div className="font-semibold text-sm">
            Report New Incident
          </div>

          <input
            placeholder="Description (e.g. Fire in building)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full border px-3 py-2"
          />

          <input
            placeholder="Location (e.g. Main Street)"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="w-full border px-3 py-2"
          />

          <button
            onClick={create}
            disabled={saving}
            className="bg-black text-white px-4 py-2 font-bold"
          >
            {saving ? "Saving..." : "Create Incident"}
          </button>
        </div>

        {/* LIST */}
        <div className="bg-white border">
          <div className="p-4 border-b font-semibold text-sm">
            All Incidents
          </div>

          {loading ? (
            <div className="p-4 text-sm text-gray-500">
              Loading...
            </div>
          ) : rows.length === 0 ? (
            <div className="p-4 text-sm text-gray-500">
              No incidents yet
            </div>
          ) : (
            <div className="divide-y">
              {rows.map((i) => (
                <div
                  key={i.id}
                  className="p-4 flex flex-wrap gap-4 justify-between items-center"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-xs text-gray-500 break-all">ID: {i.id}</div>
                    {i.photo_url ? <button type="button" onClick={() => openIncident(i.id)} aria-label="View incident photograph"><img src={i.photo_url} alt="Incident photograph" className="w-24 h-20 object-cover rounded border" /></button> : <div className="text-xs text-gray-500">No photograph available</div>}
                    <div className="font-medium">
                      {i.description}
                    </div>
                    <div className="text-sm text-gray-500">
                      {i.location || "Address not provided"}
                    </div>
                    <div className="text-xs text-gray-500">Submitted: {i.created_at ? new Date(i.created_at).toLocaleString() : "Unavailable"}</div>
                    <IncidentLocation incident={i} />
                    <button type="button" onClick={() => openIncident(i.id)} className="text-sm underline">View details</button>
                    <div className="text-xs mt-1">
                      Status:{" "}
                      <span className="font-semibold">
                        {i.status}
                      </span>
                    </div>
                  </div>

                  <button
                    onClick={() => remove(i.id)}
                    className="text-red-600 text-xs font-bold"
                  >
                    Delete
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {selected && <IncidentDetails incident={selected} onClose={() => setSelected(null)} />}

        {/* MESSAGE */}
        {msg && (
          <div className="border px-4 py-3 text-sm">
            {msg}
          </div>
        )}
      </div>
    </YTShell>
  );
}

function IncidentLocation({ incident }: { incident: Incident }) {
  if (incident.latitude == null || incident.longitude == null) {
    return <div className="text-xs text-gray-500">Coordinates unavailable</div>;
  }
  const coordinates = `${incident.latitude},${incident.longitude}`;
  return <div className="text-sm break-words">
    <span>Coordinates: {coordinates} </span>
    <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(coordinates)}`} target="_blank" rel="noopener noreferrer" className="underline">Open map</a>
  </div>;
}

function IncidentDetails({ incident, onClose }: { incident: Incident; onClose: () => void }) {
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", close);
    return () => { window.removeEventListener("keydown", close); previous?.focus(); };
  }, [onClose]);

  return <dialog open ref={(element) => { if (element && !element.matches(":modal")) { element.close(); element.showModal(); } }} onCancel={(event) => { event.preventDefault(); onClose(); }} aria-labelledby="incident-details-title" className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-2xl max-h-[90vh] overflow-y-auto bg-white border p-6 backdrop:bg-black/50">
    <div className="flex justify-between gap-4 items-center mb-4">
      <h2 id="incident-details-title" className="font-semibold">Incident details</h2>
      <button type="button" autoFocus onClick={onClose} className="border px-3 py-1">Close</button>
    </div>
    <div className="space-y-3 break-words">
      <p className="text-xs">ID: {incident.id}</p>
      <p><strong>Description:</strong> {incident.description}</p>
      <p><strong>Reported address:</strong> {incident.location || "Address not provided"}</p>
      <p><strong>Status:</strong> {incident.status}</p>
      <p><strong>Submitted:</strong> {incident.created_at ? new Date(incident.created_at).toLocaleString() : "Unavailable"}</p>
      <IncidentLocation incident={incident} />
      {incident.photo_url ? <img src={incident.photo_url} alt="Full size incident photograph" className="w-full max-h-[55vh] object-contain border rounded" /> : <p className="text-sm text-gray-500">No photograph available for this incident.</p>}
    </div>
  </dialog>;
}
