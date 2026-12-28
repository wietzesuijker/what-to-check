// Address, postcode, place and IP-based location lookup for #nakijken.
import { bare, midpoint } from './names.js';

export const RADII = [10, 25, 50];
export const DEFAULT_RADIUS = 25;
const NL_BORDER_KM = 50;
const CACHE_KEY = 'what-to-check:ip-loc';
const PDOK = 'https://api.pdok.nl/bzk/locatieserver/search/v3_1';
const PDOK_TYPES = 'type:(woonplaats OR gemeente OR postcode OR weg OR adres)';
const PDOK_FIELDS = 'weergavenaam,centroide_ll,type,woonplaatsnaam';
const RAD = Math.PI / 180;

export const plain = (text) => String(text ?? '')
  .normalize('NFD').replace(/[\u0300-\u036f'\u2018\u2019`]/g, '')
  .replace(/[-\s]+/g, ' ').trim().toLowerCase();

export function distanceKm(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function squareCoords(square) {
  const [lon, lat] = midpoint(square);
  return [lat, lon];
}

export const sameSquare = (lat, lon, [x, y]) => Math.floor(lon * 20) === x && Math.floor(lat * 20) === y;

export function squareDistanceKm(lat, lon, square) {
  if (sameSquare(lat, lon, square)) return 0;
  const [sLat, sLon] = squareCoords(square);
  return distanceKm(lat, lon, sLat, sLon);
}

export function nearestSquare(lat, lon, squares) {
  let best = Infinity, index = -1;
  for (let i = 0; i < squares.length; i++) {
    const square = squares[i];
    if (square.length > 2 && square[2] < 0) continue;
    const d = squareDistanceKm(lat, lon, square);
    if (d < best) { best = d; index = i; }
    if (best === 0) return { index, km: 0 };
  }
  return { index, km: best };
}

export const nearestSquareKm = (lat, lon, squares) => nearestSquare(lat, lon, squares).km;

export function parsePoint(wkt) {
  const match = /^POINT\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)$/.exec(String(wkt ?? '').trim());
  if (!match) return null;
  const lon = Number(match[1]), lat = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

export function parseNearParam(value) {
  const match = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const lat = Number(match[1]), lon = Number(match[2]);
  // Generous box covering the Netherlands and nearby border regions.
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < 49 || lat > 55 || lon < 1 || lon > 9) return null;
  return { lat, lon };
}

export const formatNearParam = (lat, lon) => `${lat.toFixed(2)},${lon.toFixed(2)}`;

// Street addresses, roads and postcodes stay in the input box; shared URLs keep only the town name.
export function shareLabel(loc) {
  if (!loc) return '';
  if ((loc.type === 'adres' || loc.type === 'weg' || loc.type === 'postcode') && loc.town) return loc.town;
  return loc.label;
}

// PDOK /free indexes Dutch 6-char postcodes without a space ("3511LX", not "3511 LX").
export const normalizePdokQuery = (query) => String(query ?? '').trim().replace(/\b(\d{4})\s+([a-zA-Z]{2})\b/g, '$1$2');

export function nextRadius(km) {
  return RADII.find((r) => r >= km) ?? 'all';
}

export function matchLocalPlaces(query, places, limit = 6) {
  const wanted = plain(query);
  if (!wanted || !places?.length) return [];
  const starts = [], contains = [];
  for (const [name, x, y] of places) {
    const clean = plain(name);
    const bareClean = plain(bare(name));
    if (bareClean === wanted || clean === wanted) starts.unshift([name, x, y]);
    else if (bareClean.startsWith(wanted) || clean.startsWith(wanted)) starts.push([name, x, y]);
    else if (clean.includes(wanted)) contains.push([name, x, y]);
  }
  return [...starts, ...contains].slice(0, limit).map(([name, x, y]) => {
    const [lon, lat] = midpoint([x, y]);
    return { label: name, town: bare(name), lat, lon, type: 'woonplaats', local: true };
  });
}

async function fetchJson(url, { fetchImpl = globalThis.fetch, signal, timeoutMs = 4500 } = {}) {
  const timer = new AbortController();
  const id = setTimeout(() => timer.abort(), timeoutMs);
  let combined = timer.signal;
  if (signal) {
    if (typeof AbortSignal.any === 'function') combined = AbortSignal.any([signal, timer.signal]);
    else if (signal.aborted) timer.abort();
    else signal.addEventListener('abort', () => timer.abort(), { once: true });
  }
  try {
    const reply = await fetchImpl(url, { signal: combined });
    if (!reply.ok) throw new Error(`${url}: ${reply.status}`);
    return await reply.json();
  } finally { clearTimeout(id); }
}

// PDOK woonplaats labels repeat identical segments ("Utrecht, Utrecht, Utrecht" -> "Utrecht").
export const cleanDisplayName = (text) => String(text ?? '')
  .split(', ').filter((part, i, arr) => i === 0 || part !== arr[i - 1]).join(', ');

function docToLocation(doc) {
  const point = parsePoint(doc?.centroide_ll);
  if (!point || !doc?.weergavenaam) return null;
  const fallbackTown = doc.weergavenaam.replace(/^Gemeente\s+/i, '').split(',')[0].trim();
  const town = doc.woonplaatsnaam || bare(fallbackTown);
  const label = doc.type === 'woonplaats' || doc.type === 'gemeente' ? town : doc.weergavenaam;
  return {
    ...point,
    label,
    town,
    type: doc.type || 'woonplaats',
    source: 'search',
  };
}

export async function suggestPlaces(query, places, opts = {}) {
  const trimmed = normalizePdokQuery(query);
  if (trimmed.length < 2) return [];
  const local = matchLocalPlaces(query, places, 6);
  const url = `${PDOK}/suggest?q=${encodeURIComponent(trimmed)}&rows=6&fq=${encodeURIComponent(PDOK_TYPES)}`;
  try {
    const json = await fetchJson(url, opts);
    const docs = json?.response?.docs ?? [];
    const seen = new Set();
    const results = [];
    for (const doc of docs) {
      if (!doc?.id || !doc?.weergavenaam) continue;
      const label = doc.type === 'woonplaats' ? cleanDisplayName(doc.weergavenaam) : doc.weergavenaam;
      if (seen.has(label)) continue;
      seen.add(label);
      results.push({ id: doc.id, label, type: doc.type || '' });
    }
    return results.length ? results : local;
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    return local;
  }
}

export async function lookupPlace(item, opts = {}) {
  if (!item) return null;
  if (item.local) {
    return { lat: item.lat, lon: item.lon, label: item.label, town: item.town, type: item.type, source: 'search' };
  }
  const url = `${PDOK}/lookup?id=${encodeURIComponent(item.id)}&fl=${encodeURIComponent(PDOK_FIELDS)}`;
  const json = await fetchJson(url, opts);
  return docToLocation(json?.response?.docs?.[0]);
}

export async function resolveQuery(query, places, opts = {}) {
  const trimmed = String(query ?? '').trim();
  if (!trimmed) return null;
  const wanted = plain(trimmed);
  if (!/\d/.test(trimmed) && places?.length) {
    const exact = places.find(([name]) => plain(bare(name)) === wanted || plain(name) === wanted);
    if (exact) {
      const [lon, lat] = midpoint([exact[1], exact[2]]);
      return { lat, lon, label: exact[0], town: bare(exact[0]), type: 'woonplaats', source: 'search' };
    }
  }
  const pdokQuery = normalizePdokQuery(trimmed);
  const url = `${PDOK}/free?q=${encodeURIComponent(pdokQuery)}&rows=1&fq=${encodeURIComponent(PDOK_TYPES)}&fl=${encodeURIComponent(PDOK_FIELDS)}`;
  try {
    const json = await fetchJson(url, opts);
    const found = docToLocation(json?.response?.docs?.[0]);
    if (found) return found;
  } catch (error) {
    if (opts.signal?.aborted) throw error;
  }
  const fallback = matchLocalPlaces(trimmed, places, 1)[0];
  return fallback ? { lat: fallback.lat, lon: fallback.lon, label: fallback.label, town: fallback.town, type: fallback.type, source: 'search' } : null;
}

function validCoords(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon)
    && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    && !(Math.abs(lat) < 0.01 && Math.abs(lon) < 0.01);
}

function nearestPlaceLabel(lat, lon, places) {
  if (!places?.length) return '';
  let best = null, bestKm = Infinity;
  for (const [name, x, y] of places) {
    const [pLon, pLat] = midpoint([x, y]);
    const d = distanceKm(lat, lon, pLat, pLon);
    if (d < bestKm) { bestKm = d; best = bare(name); }
  }
  return best ?? '';
}

const CITY_NL = { 'The Hague': 'Den Haag', Flushing: 'Vlissingen', 'Bois-le-Duc': "'s-Hertogenbosch" };

function parseGeoJs(data) {
  const lat = Number(data?.latitude), lon = Number(data?.longitude);
  if (!validCoords(lat, lon)) return null;
  const city = CITY_NL[data.city] ?? (data.city || '');
  return { lat, lon, city, region: data.region || '', country: data.country || '', countryCode: data.country_code || '' };
}

function parseIpWhoIs(data) {
  if (!data || data.success === false) return null;
  const lat = Number(data.latitude), lon = Number(data.longitude);
  if (!validCoords(lat, lon)) return null;
  const city = CITY_NL[data.city] ?? (data.city || '');
  return { lat, lon, city, region: data.region || '', country: data.country || '', countryCode: data.country_code || '' };
}

export function mayAutoLocate(nav = globalThis.navigator) {
  if (!nav) return false;
  if (nav.globalPrivacyControl === true) return false;
  if (nav.doNotTrack === '1' || nav.doNotTrack === 'yes') return false;
  return true;
}

function readCache(storage) {
  try {
    const raw = storage?.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && validCoords(parsed.lat, parsed.lon) ? parsed : null;
  } catch { return null; }
}

function writeCache(storage, value) {
  try { storage?.setItem(CACHE_KEY, JSON.stringify(value)); } catch { /* storage can be blocked */ }
}

export async function detectIpLocation(squares, places, { fetchImpl = globalThis.fetch, storage = globalThis.sessionStorage, force = false, timeoutMs = 4000 } = {}) {
  if (!force) {
    const cached = readCache(storage);
    if (cached) return cached;
  }
  const providers = [
    ['https://get.geojs.io/v1/ip/geo.json', parseGeoJs],
    ['https://ipwho.is/', parseIpWhoIs],
  ];
  let raw = null;
  for (const [url, parse] of providers) {
    try {
      const json = await fetchJson(url, { fetchImpl, timeoutMs });
      raw = parse(json);
      if (raw) break;
    } catch { /* try next provider */ }
  }
  if (!raw) return { ok: false };
  const inside = nearestSquareKm(raw.lat, raw.lon, squares) <= NL_BORDER_KM;
  const label = raw.city || (inside ? nearestPlaceLabel(raw.lat, raw.lon, places) : '') || raw.region || raw.country || '';
  const result = {
    ok: true,
    inside,
    lat: raw.lat,
    lon: raw.lon,
    label,
    town: label,
    country: raw.country || '',
    source: 'ip',
  };
  writeCache(storage, result);
  return result;
}

export async function detectDeviceLocation(squares, places, { geo = globalThis.navigator?.geolocation, timeoutMs = 7000 } = {}) {
  if (!geo?.getCurrentPosition) return { ok: false, reason: 'unavailable' };
  let coords;
  try {
    coords = await new Promise((resolve, reject) => {
      geo.getCurrentPosition((pos) => resolve(pos?.coords), reject, {
        enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 300000,
      });
    });
  } catch (err) {
    return { ok: false, reason: err?.code === 1 ? 'denied' : 'unavailable' };
  }
  const lat = Number(coords?.latitude), lon = Number(coords?.longitude);
  if (!validCoords(lat, lon)) return { ok: false, reason: 'unavailable' };
  const { index, km } = nearestSquare(lat, lon, squares);
  const inside = km <= NL_BORDER_KM;
  const town = inside ? nearestPlaceLabel(lat, lon, places) : '';
  return {
    ok: true,
    inside,
    square: inside ? index : -1,
    lat,
    lon,
    label: town || formatNearParam(lat, lon),
    town,
    type: 'woonplaats',
    source: 'gps',
  };
}

export async function locateVisitor(squares, places, { preferDevice = true, allowIp = mayAutoLocate(), ...opts } = {}) {
  if (preferDevice) {
    const gps = await detectDeviceLocation(squares, places, opts);
    if (gps.ok || gps.reason === 'denied') return gps;
  }
  if (!allowIp) return { ok: false, reason: 'unavailable' };
  const ip = await detectIpLocation(squares, places, opts);
  if (ip.ok && ip.inside) ip.square = nearestSquare(ip.lat, ip.lon, squares).index;
  return ip;
}
