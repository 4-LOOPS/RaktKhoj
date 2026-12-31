// Finding a city or a hospital by typing part of its name. Kept apart from the pages so the tests can run it.
import type { City } from "./api";

const fold = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[.,'’()&;:-]/g, " ").replace(/\s+/g, " ").trim();
const words = (text: string) => fold(text).split(" ").filter(Boolean);

/** Hospitals whose name has every typed word at the start of one of its words. */
export function findHospitals<T extends { name: string }>(hospitals: T[], query: string) {
  const typed = words(query);
  return hospitals.filter((h) => { const name = words(h.name); return typed.every((w) => name.some((n) => n.startsWith(w))); });
}

/** Cities whose name, Hindi name or state has a word starting with what was typed. */
export function findCities(cities: City[], query: string) {
  const q = fold(query);
  if (!q) return cities;
  return cities.filter((c) => [c.name, c.hi, c.state ?? "", c.stateHi ?? ""].some((s) => (" " + fold(s)).includes(" " + q)));
}
