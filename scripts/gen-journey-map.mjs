// Generates assets/images/journey-map.svg and prints projected city coordinates
// (the data-x / data-y values used in index.html and js/journey.js).
// Not part of the site; run it only to change the map or add a city:
//   mkdir /tmp/mapgen && cd /tmp/mapgen && npm i d3-geo@3 topojson-client@3 world-atlas@2
//   cp <repo>/scripts/gen-journey-map.mjs . && node gen-journey-map.mjs <repo>/assets/images/journey-map.svg
// (Node resolves imports next to the script, so it must run from a copy in
// that folder.) Changing the frame or size
// moves every coordinate, so re-copy all of them afterwards.
import { readFileSync, writeFileSync } from 'node:fs';
import { geoMercator, geoPath, geoBounds } from 'd3-geo';
import { feature } from 'topojson-client';

const out = process.argv[2];
const W = 1000;
const H = 760;

const load = (res) => {
  const topo = JSON.parse(readFileSync(`node_modules/world-atlas/countries-${res}.json`, 'utf8'));
  return feature(topo, topo.objects.countries).features;
};
const detailed = load('50m');
const coarse = new Map(load('110m').map((c) => [c.id, c]));

// The camera zooms into these windows, so countries touching them keep 1:50m detail
const ZOOM_WINDOWS = [[[3, 55], [18, 64]], [[44, 28], [59, 37]]];
const touchesZoom = (c) => {
  const [[x0, y0], [x1, y1]] = geoBounds(c);
  return ZOOM_WINDOWS.some(([[a, b], [cc, d]]) => x0 < cc && x1 > a && y0 < d && y1 > b);
};
const countries = detailed.map((c) => (touchesZoom(c) || !coarse.has(c.id) ? c : coarse.get(c.id)));

// Frame: from the Atlantic edge of Norway to eastern Iran
const frame = {
  type: 'Feature',
  geometry: { type: 'MultiPoint', coordinates: [[-2, 24], [64, 24], [64, 71.5], [-2, 71.5]] },
};
const projection = geoMercator().fitExtent([[0, 0], [W, H]], frame);
// Draw well beyond the frame so zoomed-out cameras never reach the map edge
projection.clipExtent([[-250, -250], [W + 250, H + 250]]);
const path = geoPath(projection).digits(1);

const HIGHLIGHT = { '364': 'iran', '578': 'norway' };
let base = '';
const highlighted = [];
for (const c of countries) {
  const [[x0, y0], [x1, y1]] = geoBounds(c);
  if (x1 < -40 || x0 > 95 || y1 < 0 || y0 > 85) continue;
  const d = path(c);
  if (!d) continue;
  if (HIGHLIGHT[c.id]) highlighted.push(`<path id="jm-${HIGHLIGHT[c.id]}" class="jm-home" d="${d}"/>`);
  else base += d;
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">` +
  `<!-- Natural Earth 1:50m (public domain) via world-atlas, Mercator -->` +
  `<path class="jm-land" d="${base}"/>${highlighted.join('')}</svg>`;
writeFileSync(out, svg);
console.log('bytes', svg.length);

// [lon, lat] of each stop on the journey
const cities = {
  sbu: [51.76877, 32.47551], // Sheikh Bahaei University, Baharestan (plus code FQG9+6G2)
  azad: [51.39267, 32.67156], // Azad University, Najafabad (plus code M9CV+J3F)
  isfahan: [51.67, 32.65], // Espad, Isfahan
  oslomet: [10.7337, 59.9209], // Pilestredet 52, Oslo
  simulamet: [10.7366, 59.9233], // Stensberggata 27, Oslo
  fornebu: [10.62, 59.895], // Allente, Fornebu
  jotun: [10.2065, 59.1475], // Hystadveien 167, Sandefjord
};
for (const [k, ll] of Object.entries(cities)) {
  const [x, y] = projection(ll);
  console.log(k, x.toFixed(1), y.toFixed(1));
}
