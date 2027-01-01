// Distances and a simple geohash index, so matching reads only nearby donors.
const BASE = "0123456789bcdefghjkmnpqrstuvwxyz";
const rad = (d) => (d * Math.PI) / 180;

export function distanceKm(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function geohash(lat, lon, length = 4) {
  let latR = [-90, 90], lonR = [-180, 180], even = true, bits = 0, n = 0, out = "";
  while (out.length < length) {
    const r = even ? lonR : latR, v = even ? lon : lat, mid = (r[0] + r[1]) / 2;
    if (v >= mid) { n = n * 2 + 1; r[0] = mid; } else { n *= 2; r[1] = mid; }
    even = !even;
    if (++bits === 5) { out += BASE[n]; bits = 0; n = 0; }
  }
  return out;
}

// A length-4 cell is about 39 km wide and 20 km tall. Donors are stored under their cell.
export const CELL = 4;

/** Every length-4 cell that touches a circle of `km` around a point. */
export function cellsAround({ lat, lon }, km) {
  const dLat = km / 111.2, dLon = km / (111.2 * Math.max(0.2, Math.cos(rad(lat))));
  const cells = new Set();
  const stepLat = 0.08, stepLon = 0.16; // smaller than a cell, so none is missed
  for (let y = lat - dLat; y <= lat + dLat + stepLat; y += stepLat) {
    for (let x = lon - dLon; x <= lon + dLon + stepLon; x += stepLon) {
      cells.add(geohash(Math.min(y, lat + dLat), Math.min(x, lon + dLon), CELL));
    }
  }
  return [...cells];
}

/** A donor's place rounded to about 1 km, so a home is never stored exactly. */
export const roughPlace = ({ lat, lon }) => ({ lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 });

/** Compass direction rounded to 45 degrees. */
export function roughDirection(from, to) {
  const y = (to.lon - from.lon) * Math.cos(rad(from.lat));
  const deg = (Math.atan2(y, to.lat - from.lat) * 180) / Math.PI;
  return ((Math.round(deg / 45) * 45) + 360) % 360;
}

export const validPoint = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon) &&
  p.lat >= 6 && p.lat <= 37.5 && p.lon >= 68 && p.lon <= 98; // India
