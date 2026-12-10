# Hyatt Ziva Madeira: brand guide for the Madeira Map demo

This guide sets how Madeira Map looks and speaks when it is shown to Hyatt Ziva Madeira's guests
(`?brand=hyatt`). `theme.css` follows it, and is the only file that carries the design language: to
change the look, change the guide, then that file.

The values below were read from hyattinclusivecollection.com itself on 9 December 2026 (the fonts its pages load and
the colours its text, buttons and grounds are drawn in). It is not the group's official brand book:
before a launch, check it against theirs and swap in their logo files if they supply them.

## Who they are

Hyatt's only hotel on Madeira is Hyatt Ziva Madeira, an all-inclusive resort in the Hyatt Inclusive Collection, by the marina at Quinta do Lorde near Caniçal, about 30 minutes east of Funchal.

## Overall feel

Lively resort. Light grey and white pages, Work Sans (light), a bright magenta for buttons with teal links. The logo is HYATT ZIVA in spaced capitals with a handwritten place name.

## Voice

- Upbeat and inclusive: "The Hyatt Ziva Life", "a unique lifestyle".
- In the app: speak to a guest planning a day out. Plain and kind, never technical. No exclamation
  marks, no long dashes. Welcome line: **The Hyatt Ziva life**.

## Colour

Magenta rgb(197,31,103) for their buttons and accents, teal rgb(32,132,127) for links, deep teal rgb(36,88,109), grey text rgb(88,89,91), light grey rgb(240,240,240).

| Role in the map | Value |
|---|---|
| Text in panels, the clock, the browser bar | `#24586d` |
| Play button, switches, timeline details | `#c51f67` |
| Section captions, pressed play button | `#20847f` |
| Status line under the logo | `#58595b` |
| Hotel markers | `#c51f67` dot in a `#ffffff` ring, edged in white |

Weather colours (rain, cloud, wind, the orange sunset viewpoints, trail codes, the compass's red
north, the SOS red) stay as they are, because guests read them as data.

## Type

Their site sets text in Work Sans (mostly light), an open font, bundled here (fonts/OFL-*.txt). The "Madeira" under their logo is handwritten: set in Caveat.

## Logo

The logo is set in type, not copied: HYATT ZIVA in widely spaced capitals, "Madeira" handwritten in magenta beneath, as in their header. In the corner it is in their colours by day, with a
soft white halo round the letters and no plate, and white at night; on the welcome screen it is white. Their own logo file replaces it when supplied.

## In the map

- **Top corner:** the logo alone, no plate, with the forecast status line beneath it. A soft white halo
  keeps it legible over bright cloud by day; at night (from the sun's height) it turns white with a dark halo.
  It appears once the logo has glided into it from the welcome screen.
- **Panels, popovers and the timeline:** light frosted glass, their text colour, magenta details.
- **Welcome screen:** the island photo over a glow in their colours, the logo in white, the welcome
  line in tracked capitals.
- **Hotels:** a magenta dot in a white ring, as bright as their brand, unlike the orange viewpoints; named in Work Sans. They win over other markers when space is short. A tap flies to the hotel and opens its card: the group's photo of it, Directions (Google Maps) and a call to the group's help line. Hotels too close to tell apart share one pin, and the card switches between them.
- **The pipeline sheet** stays dark, in their darkest colour.
- **Everything else** (gestures, layers, timeline, webcams, routes, rainy day guide, SOS) works as in the default map.

## Hotels on the map

Positions from OpenStreetMap, about 50 m; confirm them with the group before a launch. The photos are the
group's own, linked from its site and never copied into the app: show them to guests only with the group's OK.

| Hotel | Where | Latitude | Longitude |
|---|---|---|---|
| Hyatt Ziva Madeira | Caniçal, by the sea | 32.74254 | -16.70921 |

## Sources

- hyattinclusivecollection.com, read in a browser on 9 December 2026: loaded fonts, computed text, button and
  background colours, the header logo, the list of hotels.
- OpenStreetMap (Nominatim) for the hotel positions.
