"use client";

import { useEffect, useRef, useState } from "react";
import { apiPost } from "../lib/api";

type Coordinates = { latitude: number; longitude: number };
type Props = {
  photo: string;
  onPhoto: (photo: string) => void;
  onLocation: (coordinates: Coordinates) => void;
  onAddress: (address: string) => void;
  disabled: boolean;
};

export default function IncidentCapture({ photo, onPhoto, onLocation, onAddress, disabled }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const active = useRef(true);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [opening, setOpening] = useState(false);
  const [cameraMessage, setCameraMessage] = useState("");
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");

  function stopCamera() {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    setCameraOpen(false);
  }

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      stream.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    if (cameraOpen && video.current && stream.current) {
      video.current.srcObject = stream.current;
      video.current.play().catch(() => setCameraMessage("Tap the camera preview to start playback."));
    }
  }, [cameraOpen]);

  async function openCamera() {
    setCameraMessage("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraMessage("Camera unavailable. Use a supported browser over HTTPS or localhost.");
      return;
    }
    setOpening(true);
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
        audio: false,
      });
      if (!active.current) {
        nextStream.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = nextStream;
      setCameraOpen(true);
    } catch (error) {
      const name = (error as DOMException).name;
      setCameraMessage(name === "NotAllowedError"
        ? "Camera permission denied. Allow camera access in your browser settings and try again."
        : "Camera unavailable or in use. Check your camera and try again.");
    } finally {
      if (active.current) setOpening(false);
    }
  }

  function capture() {
    const source = video.current;
    if (!source?.videoWidth || !source.videoHeight) {
      setCameraMessage("Camera is still starting. Please try again.");
      return;
    }
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1280 / Math.max(source.videoWidth, source.videoHeight));
    canvas.width = Math.round(source.videoWidth * scale);
    canvas.height = Math.round(source.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) { setCameraMessage("Photo capture is unavailable in this browser."); return; }
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const captured = canvas.toDataURL("image/jpeg", 0.8);
    if (captured.length > 2800000) {
      setCameraMessage("Photo is too large. Please try capturing again.");
      return;
    }
    onPhoto(captured);
    setCameraMessage("");
    stopCamera();
  }

  function locate() {
    if (!navigator.geolocation) {
      setLocationMessage("Location unavailable. You can you can enter the incident address manually.");
      return;
    }
    setLocating(true);
    setLocationMessage("Obtaining your location…");
    navigator.geolocation.getCurrentPosition((position) => {
      if (!active.current) return;
      const coordinates = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      onLocation(coordinates);
      setLocationMessage(`Location captured: ${coordinates.latitude.toFixed(6)}, ${coordinates.longitude.toFixed(6)}`);
      setLocating(false);
      apiPost("/incidents/reverse-geocode", coordinates).then((result) => {
        if (!active.current) return;
        if (result.address) {
          onAddress(result.address);
          setLocationMessage(`Location captured: ${coordinates.latitude.toFixed(6)}, ${coordinates.longitude.toFixed(6)}. Address found; please review it.`);
        } else {
          setLocationMessage(`Location captured: ${coordinates.latitude.toFixed(6)}, ${coordinates.longitude.toFixed(6)}. You can you can enter the incident address manually.`);
        }
      }).catch(() => {
        if (active.current) setLocationMessage(`Location captured: ${coordinates.latitude.toFixed(6)}, ${coordinates.longitude.toFixed(6)}. Address lookup unavailable; you can enter the address manually.`);
      });
    }, (error) => {
      if (!active.current) return;
      setLocationMessage(error.code === 1
        ? "Location permission denied. You can you can enter the incident address manually; you can still submit."
        : "Could not obtain location. You can you can enter the incident address manually; you can still submit.");
      setLocating(false);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }

  return <div className="space-y-4">
    <div className="border p-3 space-y-3">
      <div className="text-sm font-semibold">Incident photograph (optional)</div>
      {photo && !cameraOpen && <img src={photo} alt="Captured incident preview" className="w-full max-h-72 object-contain rounded" />}
      {cameraOpen && <video ref={video} autoPlay playsInline muted onClick={() => video.current?.play()} className="w-full max-h-72 rounded" aria-label="Live camera preview" />}
      <div className="flex flex-wrap gap-2">
        {!cameraOpen && <button type="button" disabled={disabled || opening} onClick={openCamera} className="border px-3 py-2 text-sm font-semibold disabled:opacity-50">{opening ? "Opening camera…" : photo ? "Retake Photo" : "Take Photo"}</button>}
        {cameraOpen && <>
          <button type="button" disabled={disabled} onClick={capture} className="bg-black text-white px-3 py-2 text-sm">Capture Photo</button>
          <button type="button" onClick={stopCamera} className="border px-3 py-2 text-sm">Cancel</button>
        </>}
      </div>
      {cameraMessage && <p role="alert" className="text-sm text-red-700">{cameraMessage}</p>}
    </div>
    <div className="border p-3 space-y-2">
      <button type="button" disabled={disabled || locating} onClick={locate} className="border px-3 py-2 text-sm font-semibold disabled:opacity-50">{locating ? "Getting location…" : "Get My Location (optional)"}</button>
      <p className="text-xs text-gray-500">Your location is captured once. Confirm the incident address above, which may differ from your position.</p>
      {locationMessage && <p role="status" className="text-sm break-words">{locationMessage}</p>}
    </div>
  </div>;
}
