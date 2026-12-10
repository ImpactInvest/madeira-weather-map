# Barceló Hotel Group: brand guide for the Madeira Map demo

This guide sets how Madeira Map looks and speaks when it is shown to Barceló Hotel Group's guests
(`?brand=barcelo`). `theme.css` follows it, and is the only file that carries the design language: to
change the look, change the guide, then that file.

The values below were read from barcelo.com itself on 9 December 2026 (the fonts its pages load and
the colours its text, buttons and grounds are drawn in). It is not the group's official brand book:
before a launch, check it against theirs and swap in their logo files if they supply them.

## Who they are

Barceló Hotel Group is a Spanish group with hotels worldwide. On Madeira: Barceló Funchal Oldtown in the old town and Allegro Madeira (adults only, one of its Allegro hotels) on the Lido.

## Overall feel

Modern and smooth. White pages, slate text and header, Museo Sans, pill buttons with a blue-teal gradient.

## Voice

- Clear and helpful, aimed at holidays made easy.
- In the app: speak to a guest planning a day out. Plain and kind, never technical. No exclamation
  marks, no long dashes. Welcome line: **Madeira, made easy**.

## Colour

Slate rgb(56,64,68) for text and their header, blue rgb(21,85,131), and their call-to-action gradient from rgb(48,162,191) through rgb(46,126,153) to rgb(47,90,118).

| Role in the map | Value |
|---|---|
| Text in panels, the clock, the browser bar | `#384044` |
| Play button, switches, timeline details | their gradient, `#2e7e99` as the flat colour |
| Section captions, pressed play button | `#155583` |
| Status line under the logo | `#526e7a` |
| Hotel markers | `#2f5a76` dot in a `#30a2bf` ring, edged in white |

Weather colours (rain, cloud, wind, the orange sunset viewpoints, trail codes, the compass's red
north, the SOS red) stay as they are, because guests read them as data.

## Type

Their site sets everything in Museo Sans, a licensed font, so the demo uses Nunito Sans, an open font close to it (fonts/OFL-*.txt).

## Logo

The logo is set in type, not copied: a bold "Barceló" with HOTEL GROUP in small spaced capitals beneath, as their header. In the corner it is in their colours by day, with a
soft white halo round the letters and no plate, and white at night; on the welcome screen it is white. Their own logo file replaces it when supplied.

## In the map

- **Top corner:** the logo alone, no plate, with the forecast status line beneath it. A soft white halo
  keeps it legible over bright cloud by day; at night (from the sun's height) it turns white with a dark halo.
  It appears once the logo has glided into it from the welcome screen.
- **Panels, popovers and the timeline:** light frosted glass, their text colour, blue details.
- **Welcome screen:** the island photo over a glow in their colours, the logo in white, the welcome
  line in tracked capitals.
- **Hotels:** a deep blue dot in a light blue ring, edged in white, unlike the orange viewpoints; named in their sans. They win over other markers when space is short. A tap flies to the hotel and opens its card: the group's photo of it, Directions (Google Maps) and a call to the group's help line. Hotels too close to tell apart share one pin, and the card switches between them.
- **The pipeline sheet** stays dark, in their darkest colour.
- **Everything else** (gestures, layers, timeline, webcams, routes, rainy day guide, SOS) works as in the default map.

## Hotels on the map

Positions from OpenStreetMap, about 50 m; confirm them with the group before a launch. The photos are the
group's own, linked from its site and never copied into the app: show them to guests only with the group's OK.

| Hotel | Where | Latitude | Longitude |
|---|---|---|---|
| Barceló Funchal Oldtown | Funchal, old town | 32.64748 | -16.90903 |
| Allegro Madeira | Funchal, Lido, adults only | 32.63767 | -16.93057 |

## Sources

- barcelo.com, read in a browser on 9 December 2026: loaded fonts, computed text, button and
  background colours, the header logo, the list of hotels.
- OpenStreetMap (Nominatim) for the hotel positions.
