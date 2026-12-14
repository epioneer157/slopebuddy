# Ober Mountain terrain benchmark · December 14, 2026

Three uncached requests used the catalog center and radius, the public Mapzen
Terrarium tile 12/1097/1612, Node 24 and headless Chromium with WebGL at
395 × 370. Each test downloaded the tile via curl, ran the production grid
generator and returned its JSON to the local viewer. Timing stopped after
the first draw and confirmation that the simulated track was drawable.

| Trial | Download (s) | Grid (ms) | Total (s) |
|---|---:|---:|---:|
| 1 | 3.587 | 74.5 | 4.108 |
| 2 | 4.560 | 39.8 | 4.939 |
| 3 | 14.004 | 25.0 | 14.378 |

Mean total 7.81 s, median 4.94 s. The mean for five local viewer loads with
the grid ready was 196 ms. Timings exclude GPS acquisition, real Cloudflare
execution, cellular service and device-specific WebKit overhead.
The 193 × 193 grid gives 73,728 triangles. The elevation surface has no
official trail names. Repeat the grid and cache checks with Node 24 using
`node check-terrain.mjs` from this directory after npm ci.
