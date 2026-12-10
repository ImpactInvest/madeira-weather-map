# Dorisol Hotels: brand guide for the Madeira Map demo

This guide sets how Madeira Map looks and speaks when it is shown to Dorisol Hotels's guests
(`?brand=dorisol`). `theme.css` follows it, and is the only file that carries the design language: to
change the look, change the guide, then that file.

The values below were read from dorisol.com itself on 9 December 2026 (the fonts its pages load and
the colours its text, buttons and grounds are drawn in). It is not the group's official brand book:
before a launch, check it against theirs and swap in their logo files if they supply them.

## Who they are

Dorisol Hotels is a Funchal group of four hotels around the Lido: Mimosa Studio Hotel, Buganvília Studio Hotel and Estrelícia Hotel side by side, and Florasol Residence Hotel nearby. Its guests are often families and long stays.

## Overall feel

Fresh and easy. A teal header band, pale aqua grounds, Montserrat throughout, rounded buttons.

## Voice

- Warm and practical: "Everything you need for your stay in Madeira" (their own line, in Portuguese on their site).
- In the app: speak to a guest planning a day out. Plain and kind, never technical. No exclamation
  marks, no long dashes. Welcome line: **All you need for your stay**.

## Colour

Teal rgb(15,112,135) for buttons and their header band, pale aqua rgb(207,226,231) grounds, night navy rgb(8,8,56) headings, text rgb(32,32,32).

| Role in the map | Value |
|---|---|
| Text in panels, the clock, the browser bar | `#0d2b3a` |
| Play button, switches, timeline details | `#0f7087` |
| Section captions, pressed play button | `#0f7087` |
| Status line under the logo | `#333333` |
| Hotel markers | `#0f7087` dot in a `#cfe2e7` ring, edged in white |

Weather colours (rain, cloud, wind, the orange sunset viewpoints, trail codes, the compass's red
north, the SOS red) stay as they are, because guests read them as data.

## Type

Their site sets everything in Montserrat, an open font, bundled here (fonts/OFL-*.txt). The rounded capitals of their logo are set in Fredoka.

## Logo

The logo is set in type, not copied: DORISOL in rounded teal capitals with HOTELS widely spaced beneath, as in their header. In the corner it is in their colours by day, with a
soft white halo round the letters and no plate, and white at night; on the welcome screen it is white. Their own logo file replaces it when supplied.

## In the map

- **Top corner:** the logo alone, no plate, with the forecast status line beneath it. A soft white halo
  keeps it legible over bright cloud by day; at night (from the sun's height) it turns white with a dark halo.
  It appears once the logo has glided into it from the welcome screen.
- **Panels, popovers and the timeline:** light frosted glass, their text colour, teal details.
- **Welcome screen:** the island photo over a glow in their colours, the logo in white, the welcome
  line in tracked capitals.
- **Hotels:** a teal dot in a pale aqua ring, edged in white, unlike the orange viewpoints; named in Montserrat. They win over other markers when space is short. A tap flies to the hotel and opens its card: the group's photo of it, Directions (Google Maps) and a call to the group's help line. Hotels too close to tell apart share one pin, and the card switches between them.
- **The pipeline sheet** stays dark, in their darkest colour.
- **Everything else** (gestures, layers, timeline, webcams, routes, rainy day guide, SOS) works as in the default map.

## Hotels on the map

Positions from OpenStreetMap, about 50 m; confirm them with the group before a launch. The photos are the
group's own, linked from its site and never copied into the app: show them to guests only with the group's OK.

| Hotel | Where | Latitude | Longitude |
|---|---|---|---|
| Dorisol Estrelícia | Funchal, Lido | 32.64018 | -16.93029 |
| Dorisol Mimosa | Funchal, Lido | 32.64057 | -16.93060 |
| Dorisol Buganvília | Funchal, Lido | 32.63979 | -16.93009 |
| Florasol Residence Hotel | Funchal, Lido | 32.63871 | -16.93352 |

## Sources

- dorisol.com, read in a browser on 9 December 2026: loaded fonts, computed text, button and
  background colours, the header logo, the list of hotels.
- OpenStreetMap (Nominatim) for the hotel positions.
