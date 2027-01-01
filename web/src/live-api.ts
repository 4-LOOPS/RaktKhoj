// Live mode: types and small helpers shared by the donor and staff pages.
export type Component = "whole" | "red-cells" | "platelets" | "plasma" | "other";
export type StockState = "available" | "limited" | "unavailable" | "unknown" | "call" | "outdated";
export type Urgency = "now" | "today" | "planned";
export interface Point { lat: number; lon: number }
export interface Place extends Point {
  id: string; kind: "hospital" | "bank"; name: string; city: string; state: string; km: number | null;
  address: string | null; phone: string | null; verified: boolean; staffed: boolean;
}
export interface Bank extends Place { group: string | null; component: Component; state: StockState; units: number | null; updatedAt: string | null }
export interface LiveRequest {
  id: string; status: string; group: string; component: Component; componentName: string; units: number; urgency: Urgency; neededBy: string;
  hospital: { id: string; name: string; city: string; lat: number; lon: number }; createdAt: string; checkedAt: string | null;
  reason: string | null; question: string | null; outreach: string | null; readOnly?: boolean;
  counts: { matched: number; told: number; dashboardOnly: number; willing: number; onWay: number; donated: number };
  donors: { ref: string; km: number; state: string; eta: number | null; since: string; canMessage: boolean; phone: string | null }[];
  events: { at: string; text: string; kind: string }[];
  messages?: { at: string; from: "hospital" | "donor"; ref: string; text: string }[];
  patientRef?: string | null; hospitalRef?: string | null; contactName?: string | null; donorGroups: string[];
}

export const COMPONENTS: { id: Component; en: string; hi: string }[] = [
  { id: "red-cells", en: "Packed red blood cells", hi: "लाल रक्त कोशिकाएँ (PRBC)" },
  { id: "whole", en: "Whole blood", hi: "पूरा खून (होल ब्लड)" },
  { id: "platelets", en: "Platelets", hi: "प्लेटलेट्स" },
  { id: "plasma", en: "Plasma", hi: "प्लाज़्मा" },
  { id: "other", en: "Other (as the hospital wrote)", hi: "अन्य (जैसा अस्पताल ने लिखा)" },
];

export const STOCK_TEXT: Record<StockState, { en: string; hi: string; tone: string }> = {
  available: { en: "Recently confirmed available", hi: "हाल ही में उपलब्ध बताया गया", tone: "good" },
  limited: { en: "Limited availability", hi: "सीमित उपलब्धता", tone: "warn" },
  unavailable: { en: "Unavailable", hi: "उपलब्ध नहीं", tone: "bad" },
  unknown: { en: "Availability unknown", hi: "उपलब्धता पता नहीं", tone: "quiet" },
  call: { en: "Call to confirm", hi: "फ़ोन करके पक्का करें", tone: "warn" },
  outdated: { en: "Information outdated", hi: "जानकारी पुरानी है", tone: "quiet" },
};

export const directions = (p: Point) => `https://www.openstreetmap.org/directions?to=${p.lat}%2C${p.lon}`;
export const mapsLink = (p: Point & { name?: string }) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}`;

// Place names from OpenStreetMap's free Nominatim service. Only the point or PIN the person chose is sent.
const NOMINATIM = "https://nominatim.openstreetmap.org";
export async function placeName(p: Point, lang: string): Promise<string | null> {
  try {
    const res = await fetch(`${NOMINATIM}/reverse?${new URLSearchParams({ format: "jsonv2", lat: String(p.lat), lon: String(p.lon), zoom: "14", "accept-language": lang })}`);
    const j = await res.json();
    const a = j.address ?? {};
    return [a.suburb ?? a.neighbourhood ?? a.village ?? a.town, a.city ?? a.state_district ?? a.county].filter(Boolean).join(", ") || j.display_name || null;
  } catch { return null; }
}
export async function findPin(pin: string): Promise<(Point & { name: string }) | null> {
  try {
    const res = await fetch(`${NOMINATIM}/search?${new URLSearchParams({ format: "jsonv2", postalcode: pin, country: "India", limit: "1" })}`);
    const [hit] = await res.json();
    return hit ? { lat: Number(hit.lat), lon: Number(hit.lon), name: String(hit.display_name).split(",").slice(0, 2).join(",") } : null;
  } catch { return null; }
}

export const hereNow = () => new Promise<Point & { accuracy: number }>((ok, no) => {
  if (!("geolocation" in navigator)) return no(new Error("unsupported"));
  navigator.geolocation.getCurrentPosition(
    (p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
    (e) => no(new Error(e.code === 1 ? "denied" : "failed")),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
  );
});

export const inIndia = (p: Point) => p.lat >= 6 && p.lat <= 37.5 && p.lon >= 68 && p.lon <= 98;
