# PortoBay Hotels & Resorts: brand guide for the Madeira Map demo

This guide sets how Madeira Map looks and speaks when it is shown to PortoBay Hotels & Resorts's guests
(`?brand=portobay`). `theme.css` follows it, and is the only file that carries the design language: to
change the look, change the guide, then that file.

The values below were read from portobay.com itself on 9 December 2026 (the fonts its pages load and
the colours its text, buttons and grounds are drawn in). It is not the group's official brand book:
before a launch, check it against theirs and swap in their logo files if they supply them.

## Who they are

PortoBay Hotels & Resorts is a Madeiran group (part of the Blandy family's PortoBay Group), with hotels in Madeira, Lisbon, Porto, the Algarve and Brazil. On Madeira: The Cliff Bay, Les Suites and La Villa at The Cliff Bay, the Vila Porto Mare resort (Porto Mare, Eden Mar, The Residence) on the Lido, PortoBay Santa Maria in the old town and PortoBay Serra Golf up in Santo da Serra.

## Overall feel

Bright and relaxed. Big photographs, white pages, near-black text in Montserrat and Roboto, a clear blue for links and buttons. The handwritten logo gives it a personal touch.

## Voice

- Friendly and personal, a host recommending their island ("PortoBay Travel Guide", "best tips"). Plain, never stiff.
- In the app: speak to a guest planning a day out. Plain and kind, never technical. No exclamation
  marks, no long dashes. Welcome line: **Madeira, our home**.

## Colour

Ink rgb(28,28,28), charcoal rgb(51,51,51), blue rgb(25,127,165) for links and buttons, deep blue rgb(26,115,149), off-white rgb(244,245,245).

| Role in the map | Value |
|---|---|
| Text in panels, the clock, the browser bar | `#1c1c1c` |
| Play button, switches, timeline details | `#197fa5` |
| Section captions, pressed play button | `#1a7395` |
| Status line under the logo | `#333333` |
| Hotel markers | `#1c1c1c` dot in a `#197fa5` ring, edged in white |

Weather colours (rain, cloud, wind, the orange sunset viewpoints, trail codes, the compass's red
north, the SOS red) stay as they are, because guests read them as data.

## Type

Their site sets headings and buttons in Montserrat and text in Roboto, both open fonts, bundled here (fonts/OFL-*.txt). The handwritten "PortoBay" of their logo is set in Caveat.

## Logo

The logo is set in type, not copied: "PortoBay" handwritten in ink, as in their header, with "Hotels & Resorts" in small blue capitals beneath. In the corner it is in their colours by day, with a
soft white halo round the letters and no plate, and white at night; on the welcome screen it is white. Their own logo file replaces it when supplied.

## In the map

- **Top corner:** the logo alone, no plate, with the forecast status line beneath it. A soft white halo
  keeps it legible over bright cloud by day; at night (from the sun's height) it turns white with a dark halo.
  It appears once the logo has glided into it from the welcome screen.
- **Panels, popovers and the timeline:** light frosted glass, their text colour, blue details.
- **Welcome screen:** the island photo over a glow in their colours, the logo in white, the welcome
  line in tracked capitals.
- **Hotels:** an ink dot in a blue ring, edged in white, unlike the orange viewpoints; named in Montserrat. They win over other markers when space is short. A tap flies to the hotel and opens its card: the group's photo of it, Directions (Google Maps) and a call to the group's help line. Hotels too close to tell apart share one pin, and the card switches between them.
- **The pipeline sheet** stays dark, in their darkest colour.
- **Everything else** (gestures, layers, timeline, webcams, routes, rainy day guide, SOS) works as in the default map.

## Hotels on the map

Positions from OpenStreetMap, about 50 m; confirm them with the group before a launch. The photos are the
group's own, linked from its site and never copied into the app: show them to guests only with the group's OK.

| Hotel | Where | Latitude | Longitude |
|---|---|---|---|
| The Cliff Bay | Funchal, on the cliffs | 32.63847 | -16.92610 |
| Les Suites at The Cliff Bay | Funchal, on the cliffs | 32.63927 | -16.92573 |
| Porto Mare | Funchal, Lido | 32.63767 | -16.93262 |
| Eden Mar | Funchal, Lido | 32.63757 | -16.93162 |
| The Residence | Funchal, Lido | 32.63767 | -16.93262 |
| PortoBay Santa Maria | Funchal, old town | 32.64724 | -16.90007 |
| PortoBay Serra Golf | Santo da Serra | 32.72220 | -16.81533 |

## Sources

- portobay.com, read in a browser on 9 December 2026: loaded fonts, computed text, button and
  background colours, the header logo, the list of hotels.
- OpenStreetMap (Nominatim) for the hotel positions.
