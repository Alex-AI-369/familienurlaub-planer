/* Service Worker der Familienurlaub-Karte.
 *
 * Muster aus Mosakeneats: getrennte Schubladen.
 *   shell  -> index.html, Manifest, Icon (eigene Dateien, VERSION-gebunden)
 *   fonts  -> Google Fonts (Stylesheet + Schriftdateien), ohne VERSION: Schriften ändern sich nicht
 *   runtime-> Leaflet (cdnjs) und die Supabase-Bibliothek (jsdelivr), ohne VERSION
 *   tiles  -> besuchte OpenStreetMap-Kacheln, höchstens TILE_LIMIT. Kein Vorab-Laden:
 *             die Nutzungsregeln verbieten Massenabruf.
 *   bilder -> Vorschaubilder der Beiträge aus dem Supabase-Speicher und Bilder der Entdecken-Tipps
 *             (Wikimedia, Linkvorschauen anderer Seiten), nur angesehene, höchstens BILD_LIMIT.
 *
 * VERSION setzt tools/bauen.py aus dem Inhalt (Hash). Von Hand nicht anfassen.
 */
const VERSION = "feb4722ddc";
const SHELL = "fk-shell-" + VERSION;
const FONTS = "fk-fonts-v1";
const RUNTIME = "fk-runtime-v1";
const TILES = "fk-tiles-v2";
const TILE_LIMIT = 1500;
const BILDER = "fk-bilder-v1";
const BILD_LIMIT = 600;
const KEEP = [SHELL, FONTS, RUNTIME, TILES, BILDER];
const SHELL_URLS = ["./", "manifest.webmanifest", "icon.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_URLS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const istFont = (u) => u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com";
const istCdn = (u) => u.hostname === "cdnjs.cloudflare.com" || u.hostname === "cdn.jsdelivr.net";
const istKachel = (u) => u.hostname === "tile.openstreetmap.org";
const istBild = (u, req) => (u.hostname.endsWith(".supabase.co") && u.pathname.startsWith("/storage/v1/object/public/vorschau/"))
  || (req.destination === "image" && u.origin !== self.location.origin);

async function trimmen(name, limit) {
  const cache = await caches.open(name), keys = await cache.keys();
  for (let i = 0; i < keys.length - limit; i++) await cache.delete(keys[i]);
}

/* Netz zuerst für die Startseite, damit neue Spots sofort da sind. Nur res.ok zählt:
 * eine 5xx-Fehlerseite darf die gecachte Karte nicht verdrängen (Mosakeneats-Falle). */
async function netzZuerst(req) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(req);
    if (res && res.ok) { cache.put("./", res.clone()); return res; }
    throw new Error("HTTP " + (res && res.status));
  } catch (err) {
    const hit = await cache.match("./");
    if (hit) return hit;
    throw err;
  }
}

async function cacheZuerst(req, name, limit) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && (res.ok || res.type === "opaque")) {
    // Speicher voll oder fremdes Bild nicht speicherbar: Bild trotzdem zeigen, nur nicht merken.
    try { await cache.put(req, res.clone()); if (limit) trimmen(name, limit); } catch (err) { /* weiter ohne Cache */ }
  }
  return res;
}

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  if (istFont(u)) return e.respondWith(cacheZuerst(e.request, FONTS));
  if (istCdn(u)) return e.respondWith(cacheZuerst(e.request, RUNTIME));
  if (istKachel(u)) return e.respondWith(cacheZuerst(e.request, TILES, TILE_LIMIT));
  if (istBild(u, e.request)) return e.respondWith(cacheZuerst(e.request, BILDER, BILD_LIMIT));
  if (u.origin !== self.location.origin) return;
  if (e.request.mode === "navigate") return e.respondWith(netzZuerst(e.request));
  e.respondWith(cacheZuerst(e.request, SHELL));
});
