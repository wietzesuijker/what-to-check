import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanDisplayName, detectDeviceLocation, detectIpLocation, distanceKm, formatNearParam, locateVisitor,
  lookupPlace, matchLocalPlaces, mayAutoLocate, nearestSquare, nearestSquareKm, nextRadius,
  normalizePdokQuery, parseNearParam, parsePoint, resolveQuery, sameSquare, shareLabel,
  squareDistanceKm, suggestPlaces,
} from '../site/locate.js';

const SQUARES = [
  [102, 1041, 9], // Utrecht (~52.075, 5.125)
  [97, 1047, 7],  // Amsterdam (~52.375, 4.875)
  [88, 1029, 6],  // Near Belgian border (~51.475, 4.425)
  [60, 1070, -1], // Open sea
];
const PLACES = [
  ['Amsterdam', 97, 1047],
  ['Utrecht', 102, 1041],
  ["'s-Hertogenbosch", 106, 1033],
  ['Den Bosch', 106, 1033],
  ['Wageningen', 113, 1039],
  ['Nieuwegein', 101, 1040],
];

const memoryStorage = () => {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
  };
};

test('distance and square matching treat points inside a square as distance zero', () => {
  const utrecht = SQUARES[0];
  assert.equal(sameSquare(52.08, 5.11, utrecht), true);
  assert.equal(squareDistanceKm(52.08, 5.11, utrecht), 0);
  const amsToUtr = distanceKm(52.3676, 4.9041, 52.0907, 5.1214);
  assert.ok(amsToUtr > 33 && amsToUtr < 36, `expected ~34 km, got ${amsToUtr}`);
  const d = squareDistanceKm(52.0907, 5.1214, SQUARES[1]);
  assert.ok(d > 33 && d < 38);
});

test('nearestSquareKm skips sea squares and distinguishes NL/border from abroad', () => {
  assert.equal(nearestSquareKm(52.08, 5.11, SQUARES), 0);
  const antwerp = nearestSquareKm(51.2194, 4.4025, SQUARES);
  assert.ok(antwerp > 20 && antwerp < 35, `expected ~28 km, got ${antwerp}`);
  const montreal = nearestSquareKm(45.5017, -73.5673, SQUARES);
  assert.ok(montreal > 5000);
});

test('WKT point and URL near parameter validation reject bad input', () => {
  assert.deepEqual(parsePoint('POINT(5.1214 52.0907)'), { lat: 52.0907, lon: 5.1214 });
  assert.equal(parsePoint('POINT(200 52)'), null);
  assert.equal(parsePoint('not a point'), null);

  assert.deepEqual(parseNearParam('52.09,5.12'), { lat: 52.09, lon: 5.12 });
  assert.equal(parseNearParam('45.50,-73.57'), null);
  assert.equal(parseNearParam('bad,input'), null);
  assert.equal(formatNearParam(52.0907, 5.1214), '52.09,5.12');
});

test('shareLabel strips street addresses and postcodes down to town name while keeping places', () => {
  assert.equal(shareLabel({ type: 'adres', label: 'Kerkstraat 1, 3511 AD Utrecht', town: 'Utrecht' }), 'Utrecht');
  assert.equal(shareLabel({ type: 'weg', label: 'Damrak, Amsterdam', town: 'Amsterdam' }), 'Amsterdam');
  assert.equal(shareLabel({ type: 'postcode', label: 'Visschersplein, 3511LX Utrecht', town: 'Utrecht' }), 'Utrecht');
  assert.equal(shareLabel({ type: 'woonplaats', label: 'Wageningen', town: 'Wageningen' }), 'Wageningen');
  assert.equal(normalizePdokQuery('3511 LX'), '3511LX');
  assert.equal(normalizePdokQuery('2611 bx Delft'), '2611bx Delft');
  assert.equal(cleanDisplayName('Utrecht, Utrecht, Utrecht'), 'Utrecht');
  assert.equal(cleanDisplayName('Wageningen, Wageningen, Gelderland'), 'Wageningen, Gelderland');
});

test('nextRadius picks the smallest preset covering a distance or falls back to all', () => {
  assert.equal(nextRadius(6), 10);
  assert.equal(nextRadius(18), 25);
  assert.equal(nextRadius(49), 50);
  assert.equal(nextRadius(75), 'all');
});

test('matchLocalPlaces ranks exact and prefix hits first and ignores punctuation', () => {
  const hits = matchLocalPlaces('s hertogenbosch', PLACES);
  assert.equal(hits[0].label, "'s-Hertogenbosch");
  assert.equal(hits[0].local, true);
  assert.equal(matchLocalPlaces('', PLACES).length, 0);
});

test('suggestPlaces uses PDOK and falls back to local places offline', async () => {
  const pdokFetch = async () => ({
    ok: true,
    json: async () => ({
      response: {
        docs: [
          { id: 'adr-1', weergavenaam: 'Kerkstraat 1, 3511 AD Utrecht', type: 'adres' },
          { id: 'adr-2', weergavenaam: 'Kerkstraat 1, 3511 AD Utrecht', type: 'adres' },
          { id: 'wpl-1', weergavenaam: 'Utrecht', type: 'woonplaats' },
        ],
      },
    }),
  });
  const live = await suggestPlaces('Utr', PLACES, { fetchImpl: pdokFetch });
  assert.equal(live.length, 2);
  assert.equal(live[0].id, 'adr-1');

  const offline = await suggestPlaces('Wage', PLACES, { fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(offline.length, 1);
  assert.equal(offline[0].label, 'Wageningen');
  assert.equal(offline[0].local, true);

  const ac = new AbortController();
  ac.abort();
  await assert.rejects(() => suggestPlaces('Utr', PLACES, {
    signal: ac.signal,
    fetchImpl: async () => { throw new DOMException('Aborted', 'AbortError'); },
  }));
});

test('lookupPlace and resolveQuery handle local towns, postcodes, addresses and offline fallback', async () => {
  const localItem = matchLocalPlaces('Wageningen', PLACES)[0];
  let calls = 0;
  const localResolved = await lookupPlace(localItem, { fetchImpl: async () => { calls++; } });
  assert.equal(calls, 0);
  assert.equal(localResolved.town, 'Wageningen');

  // Exact local town avoids network call.
  const exactTown = await resolveQuery('Utrecht', PLACES, { fetchImpl: async () => { calls++; } });
  assert.equal(calls, 0);
  assert.equal(exactTown.label, 'Utrecht');

  // Postcode queries PDOK /free with space collapsed ("3511 LX" -> "3511LX").
  const postcode = await resolveQuery('3511 LX', PLACES, {
    fetchImpl: async (url) => {
      assert.ok(url.includes('/free?') && url.includes('3511LX'));
      return {
        ok: true,
        json: async () => ({
          response: {
            docs: [{ weergavenaam: 'Visschersplein, 3511LX Utrecht', centroide_ll: 'POINT(5.119 52.091)', type: 'postcode', woonplaatsnaam: 'Utrecht' }],
          },
        }),
      };
    },
  });
  assert.equal(postcode.town, 'Utrecht');
  assert.equal(postcode.lat, 52.091);

  // PDOK gemeente/woonplaats strips verbose prefixes/suffixes for clean display.
  const gemeente = await resolveQuery('Gemeente Wageningen', PLACES, {
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        response: {
          docs: [{ weergavenaam: 'Gemeente Wageningen', centroide_ll: 'POINT(5.665 51.969)', type: 'gemeente' }],
        },
      }),
    }),
  });
  assert.equal(gemeente.label, 'Wageningen');
  assert.equal(gemeente.town, 'Wageningen');

  // Offline prefix fallback.
  const offlineFallback = await resolveQuery('Wagenin', PLACES, { fetchImpl: async () => { throw new Error('down'); } });
  assert.equal(offlineFallback.label, 'Wageningen');
});

test('detectIpLocation parses GeoJS strings, falls back to ipwho.is, flags abroad, and caches', async () => {
  const storage = memoryStorage();
  let calls = 0;
  const geoJsFetch = async (url) => {
    calls++;
    assert.ok(url.includes('geojs.io'));
    return {
      ok: true,
      json: async () => ({ latitude: '52.0907', longitude: '5.1214', city: 'Utrecht', country: 'Netherlands', country_code: 'NL' }),
    };
  };
  const first = await detectIpLocation(SQUARES, PLACES, { fetchImpl: geoJsFetch, storage });
  assert.equal(first.ok, true);
  assert.equal(first.inside, true);
  assert.equal(first.label, 'Utrecht');
  assert.equal(calls, 1);

  // Second call uses cache.
  const second = await detectIpLocation(SQUARES, PLACES, { fetchImpl: geoJsFetch, storage });
  assert.equal(second.label, 'Utrecht');
  assert.equal(calls, 1);

  // GeoJS failure (Null Island) falls back to ipwho.is.
  const fallbackStorage = memoryStorage();
  const fallbackFetch = async (url) => {
    if (url.includes('geojs.io')) {
      return { ok: true, json: async () => ({ latitude: '0', longitude: '0', city: '' }) };
    }
    return {
      ok: true,
      json: async () => ({ success: true, latitude: 45.5017, longitude: -73.5673, city: 'Montreal', country: 'Canada', country_code: 'CA' }),
    };
  };
  const abroad = await detectIpLocation(SQUARES, PLACES, { fetchImpl: fallbackFetch, storage: fallbackStorage });
  assert.equal(abroad.ok, true);
  assert.equal(abroad.inside, false);
  assert.equal(abroad.label, 'Montreal');

  // Exonym normalization ("The Hague" -> "Den Haag").
  const hague = await detectIpLocation([[85, 1041, 11]], PLACES, {
    fetchImpl: async () => ({ ok: true, json: async () => ({ latitude: '52.0705', longitude: '4.3007', city: 'The Hague', country: 'Netherlands' }) }),
    storage: memoryStorage(),
  });
  assert.equal(hague.label, 'Den Haag');

  // Both failing returns ok: false.
  const failed = await detectIpLocation(SQUARES, PLACES, {
    fetchImpl: async () => { throw new Error('offline'); },
    storage: memoryStorage(),
  });
  assert.equal(failed.ok, false);
});

test('mayAutoLocate respects Global Privacy Control and Do Not Track', () => {
  assert.equal(mayAutoLocate({}), true);
  assert.equal(mayAutoLocate({ globalPrivacyControl: true }), false);
  assert.equal(mayAutoLocate({ doNotTrack: '1' }), false);
  assert.equal(mayAutoLocate({ doNotTrack: '0' }), true);
});

test('nearestSquare returns the matching or closest land square index', () => {
  const inside = nearestSquare(52.08, 5.11, SQUARES);
  assert.equal(inside.index, 0);
  assert.equal(inside.km, 0);
  // Near Amsterdam, skips open sea square.
  const ams = nearestSquare(52.3676, 4.9041, SQUARES);
  assert.equal(ams.index, 1);
  assert.ok(ams.km < 5);
});

test('detectDeviceLocation resolves NL coords locally, flags abroad, and handles denial', async () => {
  const geoAt = (latitude, longitude) => ({
    getCurrentPosition: (ok) => ok({ coords: { latitude, longitude } }),
  });
  const utrecht = await detectDeviceLocation(SQUARES, PLACES, { geo: geoAt(52.0907, 5.1214) });
  assert.equal(utrecht.ok, true);
  assert.equal(utrecht.inside, true);
  assert.equal(utrecht.source, 'gps');
  assert.equal(utrecht.label, 'Utrecht');
  assert.equal(utrecht.square, 0);

  const abroad = await detectDeviceLocation(SQUARES, PLACES, { geo: geoAt(45.5017, -73.5673) });
  assert.equal(abroad.ok, true);
  assert.equal(abroad.inside, false);
  assert.equal(abroad.source, 'gps');
  assert.equal(abroad.square, -1);

  const denied = await detectDeviceLocation(SQUARES, PLACES, {
    geo: { getCurrentPosition: (_ok, err) => err({ code: 1 }) },
  });
  assert.deepEqual(denied, { ok: false, reason: 'denied' });

  const missing = await detectDeviceLocation(SQUARES, PLACES, { geo: null });
  assert.deepEqual(missing, { ok: false, reason: 'unavailable' });
});

test('locateVisitor prefers device GPS, respects denial and DNT/GPC, and falls back only when unavailable', async () => {
  let ipCalls = 0;
  const ipFetch = async () => {
    ipCalls++;
    return {
      ok: true,
      json: async () => ({ latitude: '52.3676', longitude: '4.9041', city: 'Amsterdam', country: 'Netherlands' }),
    };
  };
  const viaGps = await locateVisitor(SQUARES, PLACES, {
    geo: { getCurrentPosition: (ok) => ok({ coords: { latitude: 52.0907, longitude: 5.1214 } }) },
    fetchImpl: ipFetch,
    storage: memoryStorage(),
    allowIp: true,
  });
  assert.equal(viaGps.source, 'gps');
  assert.equal(viaGps.label, 'Utrecht');
  assert.equal(ipCalls, 0);

  // Explicit permission denial must NOT fall back to third-party IP services.
  const denied = await locateVisitor(SQUARES, PLACES, {
    geo: { getCurrentPosition: (_ok, err) => err({ code: 1 }) },
    fetchImpl: ipFetch,
    storage: memoryStorage(),
    allowIp: true,
  });
  assert.deepEqual(denied, { ok: false, reason: 'denied' });
  assert.equal(ipCalls, 0);

  // Unavailable/timeout falls back to IP when allowed.
  const viaFallback = await locateVisitor(SQUARES, PLACES, {
    geo: { getCurrentPosition: (_ok, err) => err({ code: 2 }) },
    fetchImpl: ipFetch,
    storage: memoryStorage(),
    allowIp: true,
  });
  assert.equal(viaFallback.source, 'ip');
  assert.equal(viaFallback.label, 'Amsterdam');
  assert.equal(viaFallback.square, 1);
  assert.equal(ipCalls, 1);

  // DNT/GPC (allowIp: false) blocks IP fallback too.
  const blocked = await locateVisitor(SQUARES, PLACES, {
    geo: { getCurrentPosition: (_ok, err) => err({ code: 3 }) },
    fetchImpl: ipFetch,
    storage: memoryStorage(),
    allowIp: false,
  });
  assert.deepEqual(blocked, { ok: false, reason: 'unavailable' });
  assert.equal(ipCalls, 1);
});
