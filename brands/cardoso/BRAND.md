# Grupo Cardoso: brand guide for the Madeira Map demo

This guide sets how Madeira Map looks and speaks when it is shown to Grupo Cardoso's guests
(`?brand=cardoso`). `theme.css` follows it, and is the only file that carries the design language: to
change the look, change the guide, then that file.

The values below were read from grupocardoso.pt itself on 9 December 2026 (the fonts its pages load and
the colours its text, buttons and grounds are drawn in). It is not the group's official brand book:
before a launch, check it against theirs and swap in their logo files if they supply them.

## Who they are

Grupo Cardoso is a Funchal hotel group founded in 1970, the third largest in Funchal by beds, with two four-star hotels on the Lido: Hotel Alto Lido and Hotel Baía Azul.

## Overall feel

Clean and corporate. White pages, a night-navy header and footer, Helvetica, square corners, a coral line as the one accent.

## Voice

- Straightforward and proud of its history: "Hospitality Experts since 1970".
- In the app: speak to a guest planning a day out. Plain and kind, never technical. No exclamation
  marks, no long dashes. Welcome line: **Welcome to the Lido**.

## Colour

Night navy rgb(4,28,44) for their header and footer, coral rgb(249,66,58) for the active link and the line in their logo, grey text rgb(100,99,99), light grey rgb(237,237,237).

| Role in the map | Value |
|---|---|
| Text in panels, the clock, the browser bar | `#041c2c` |
| Play button, switches, timeline details | `#041c2c` |
| Section captions, pressed play button | `#d8362f` |
| Status line under the logo | `#646363` |
| Hotel markers | `#041c2c` dot in a `#f9423a` ring, edged in white |

Weather colours (rain, cloud, wind, the orange sunset viewpoints, trail codes, the compass's red
north, the SOS red) stay as they are, because guests read them as data.

## Type

Their site is set in Helvetica, which every Apple device has; elsewhere the system sans stands in. No font files are needed.

## Logo

The logo is set in type, not copied: GRUPO over CARDOSO in light navy capitals, with their line "Hospitality Experts since 1970" under a short coral rule. In the corner it is in their colours by day, with a
soft white halo round the letters and no plate, and white at night; on the welcome screen it is white. Their own logo file replaces it when supplied.

## In the map

- **Top corner:** the logo alone, no plate, with the forecast status line beneath it. A soft white halo
  keeps it legible over bright cloud by day; at night (from the sun's height) it turns white with a dark halo.
  It appears once the logo has glided into it from the welcome screen.
- **Panels, popovers and the timeline:** light frosted glass, their text colour, coral details.
- **Welcome screen:** the island photo over a glow in their colours, the logo in white, the welcome
  line in tracked capitals.
- **Hotels:** a navy dot in a coral ring, edged in white, unlike the orange viewpoints; named in Helvetica. They win over other markers when space is short. A tap flies to the hotel and opens its card: the group's photo of it, Directions (Google Maps) and a call to the group's help line. Hotels too close to tell apart share one pin, and the card switches between them.
- **The pipeline sheet** stays dark, in their darkest colour.
- **Everything else** (gestures, layers, timeline, webcams, routes, rainy day guide, SOS) works as in the default map.

## Hotels on the map

Positions from OpenStreetMap, about 50 m; confirm them with the group before a launch. The photos are the
group's own, linked from its site and never copied into the app: show them to guests only with the group's OK.

| Hotel | Where | Latitude | Longitude |
|---|---|---|---|
| Hotel Alto Lido | Funchal, Lido | 32.63834 | -16.93614 |
| Hotel Baía Azul | Funchal, by the sea | 32.63636 | -16.93976 |

## Sources

- grupocardoso.pt, read in a browser on 9 December 2026: loaded fonts, computed text, button and
  background colours, the header logo, the list of hotels.
- OpenStreetMap (Nominatim) for the hotel positions.
