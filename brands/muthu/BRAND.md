# MGM Muthu Hotels: brand guide for the Madeira Map demo

This guide sets how Madeira Map looks and speaks when it is shown to MGM Muthu Hotels's guests
(`?brand=muthu`). `theme.css` follows it, and is the only file that carries the design language: to
change the look, change the guide, then that file.

The values below were read from muthuhotelsmgm.com itself on 9 December 2026 (the fonts its pages load and
the colours its text, buttons and grounds are drawn in). It is not the group's official brand book:
before a launch, check it against theirs and swap in their logo files if they supply them.

## Who they are

MGM Muthu Hotels is an international group with hotels in Portugal, the UK and elsewhere. On Madeira it runs Muthu Raga Madeira Hotel on the Estrada Monumental in Funchal.

## Overall feel

Classic hotel. White pages, Lato, burgundy links and a gold button, a serif monogram logo.

## Voice

- Polite and direct, focused on the stay ("Book Direct Advantage").
- In the app: speak to a guest planning a day out. Plain and kind, never technical. No exclamation
  marks, no long dashes. Welcome line: **Welcome to Muthu Raga**.

## Colour

Burgundy rgb(155,33,54) for links and their book button, gold rgb(173,149,87) for buttons (a deeper gold, rgb(140,118,63), for small text so it reads on white), ink rgb(26,26,26).

| Role in the map | Value |
|---|---|
| Text in panels, the clock, the browser bar | `#1a1a1a` |
| Play button, switches, timeline details | `#9b2136` |
| Section captions, pressed play button | `#8c763f` |
| Status line under the logo | `#666666` |
| Hotel markers | `#9b2136` dot in a `#ad9557` ring, edged in white |

Weather colours (rain, cloud, wind, the orange sunset viewpoints, trail codes, the compass's red
north, the SOS red) stay as they are, because guests read them as data.

## Type

Their site sets text in Lato, an open font, bundled here (fonts/OFL-*.txt). The MGM of their logo is a classical serif: set in Cinzel.

## Logo

The logo is set in type, not copied: MGM in burgundy serif capitals over "Muthu Hotels", as in their header. In the corner it is in their colours by day, with a
soft white halo round the letters and no plate, and white at night; on the welcome screen it is white. Their own logo file replaces it when supplied.

## In the map

- **Top corner:** the logo alone, no plate, with the forecast status line beneath it. A soft white halo
  keeps it legible over bright cloud by day; at night (from the sun's height) it turns white with a dark halo.
  It appears once the logo has glided into it from the welcome screen.
- **Panels, popovers and the timeline:** light frosted glass, their text colour, burgundy details.
- **Welcome screen:** the island photo over a glow in their colours, the logo in white, the welcome
  line in tracked capitals.
- **Hotels:** a burgundy dot in a gold ring, edged in white, unlike the orange viewpoints; named in their serif. They win over other markers when space is short. A tap flies to the hotel and opens its card: the group's photo of it, Directions (Google Maps) and a call to the group's help line. Hotels too close to tell apart share one pin, and the card switches between them.
- **The pipeline sheet** stays dark, in their darkest colour.
- **Everything else** (gestures, layers, timeline, webcams, routes, rainy day guide, SOS) works as in the default map.

## Hotels on the map

Positions from OpenStreetMap, about 50 m; confirm them with the group before a launch. The photos are the
group's own, linked from its site and never copied into the app: show them to guests only with the group's OK.

| Hotel | Where | Latitude | Longitude |
|---|---|---|---|
| Muthu Raga Madeira | Funchal, Lido | 32.63865 | -16.93269 |

## Sources

- muthuhotelsmgm.com, read in a browser on 9 December 2026: loaded fonts, computed text, button and
  background colours, the header logo, the list of hotels.
- OpenStreetMap (Nominatim) for the hotel positions.
