// A small OpenStreetMap map, loaded only when someone opens it. Free tiles, with the required credit.
import { useEffect, useRef, useState } from "react";
import type { Point } from "./live-api";

export interface Marker extends Point { id: string; label: string; tone?: string }

export function MapView({ center, markers, onPick, onSelect, height = 340, label }: {
  center: Point; markers: Marker[]; onPick?: (p: Point) => void; onSelect?: (id: string) => void; height?: number; label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let gone = false;
    (async () => {
      try {
        const L = (await import("leaflet")).default;
        await import("leaflet/dist/leaflet.css");
        if (gone || !box.current) return;
        map = L.map(box.current, { scrollWheelZoom: false }).setView([center.lat, center.lon], 12);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        }).addTo(map);
        const dot = (tone = "place") => L.divIcon({ className: `map-dot ${tone}`, iconSize: [18, 18] });
        for (const m of markers) {
          const mk = L.marker([m.lat, m.lon], { icon: dot(m.tone), title: m.label, keyboard: true }).addTo(map).bindTooltip(m.label);
          if (onSelect) mk.on("click", () => onSelect(m.id));
        }
        if (onPick) {
          let pin: import("leaflet").Marker | null = null;
          map.on("click", (e) => {
            pin?.remove();
            pin = L.marker(e.latlng, { icon: dot("pin") }).addTo(map!);
            onPick({ lat: e.latlng.lat, lon: e.latlng.lng });
          });
        }
        if (markers.length) map.fitBounds(L.latLngBounds([[center.lat, center.lon], ...markers.map((m) => [m.lat, m.lon] as [number, number])]).pad(0.15));
      } catch { if (!gone) setFailed(true); }
    })();
    return () => { gone = true; map?.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center.lat, center.lon, markers.map((m) => m.id).join()]);
  if (failed) return <p className="note">The map could not load. The list below has everything.</p>;
  return <div ref={box} className="map" style={{ height }} role="region" aria-label={label} />;
}
