# Belmond Reid's Palace: brand guide for the Madeira Map demo

This guide sets how Madeira Map looks and speaks when it is shown to Belmond Reid's Palace's guests
(`?brand=belmond`). `theme.css` follows it, and is the only file that carries the design language: to
change the look, change the guide, then that file.

The values below were read from belmond.com itself on 9 December 2026 (the fonts its pages load and
the colours its text, buttons and grounds are drawn in). It is not the group's official brand book:
before a launch, check it against theirs and swap in their logo files if they supply them.

## Who they are

Belmond (part of LVMH) runs Reid's Palace on the cliff above Funchal bay, opened in 1891 and known as the Grand Dame of Madeira. It is Belmond's only hotel on the island.

## Overall feel

Quiet, editorial luxury. Warm off-white and stone grounds, black type, Gotham for text and a refined serif for headings, square corners, no colour accent at all.

## Voice

- Understated and literary, with history in it ("The pearl of the Atlantic", "the treasured Grand Dame").
- In the app: speak to a guest planning a day out. Plain and kind, never technical. No exclamation
  marks, no long dashes. Welcome line: **The Grand Dame of Madeira**.

## Colour

Ink rgb(26,26,26), grey rgb(105,105,105), warm off-white rgb(244,244,242) and stone rgb(229,227,223) grounds. Black is their only accent..

| Role in the map | Value |
|---|---|
| Text in panels, the clock, the browser bar | `#1a1a1a` |
| Play button, switches, timeline details | `#1a1a1a` |
| Section captions, pressed play button | `#696969` |
| Status line under the logo | `#696969` |
| Hotel markers | `#1a1a1a` dot in a `#e5e3df` ring, edged in white |

Weather colours (rain, cloud, wind, the orange sunset viewpoints, trail codes, the compass's red
north, the SOS red) stay as they are, because guests read them as data.

## Type

Their site sets text in Gotham and headings in the serif Sebenta, both licensed, so the demo uses Montserrat for Gotham and Cormorant Garamond for Sebenta, both open (fonts/OFL-*.txt).

## Logo

The logo is set in type, not copied: BELMOND in widely spaced capitals, as their header, with Reid's Palace in their serif beneath. In the corner it is in their colours by day, with a
soft white halo round the letters and no plate, and white at night; on the welcome screen it is white. Their own logo file replaces it when supplied.

## In the map

- **Top corner:** the logo alone, no plate, with the forecast status line beneath it. A soft white halo
  keeps it legible over bright cloud by day; at night (from the sun's height) it turns white with a dark halo.
  It appears once the logo has glided into it from the welcome screen.
- **Panels, popovers and the timeline:** light frosted glass, their text colour, ink details.
- **Welcome screen:** the island photo over a glow in their colours, the logo in white, the welcome
  line in tracked capitals.
- **Hotels:** an ink dot in a stone ring, edged in white, unlike the orange viewpoints; named in their serif. They win over other markers when space is short. A tap flies to the hotel and opens its card: the group's photo of it, Directions (Google Maps) and a call to the group's help line. Hotels too close to tell apart share one pin, and the card switches between them.
- **The pipeline sheet** stays dark, in their darkest colour.
- **Everything else** (gestures, layers, timeline, webcams, routes, rainy day guide, SOS) works as in the default map.

## Hotels on the map

Positions from OpenStreetMap, about 50 m; confirm them with the group before a launch. The photos are the
group's own, linked from its site and never copied into the app: show them to guests only with the group's OK.

| Hotel | Where | Latitude | Longitude |
|---|---|---|---|
| Reid's Palace | Funchal, above the bay | 32.64060 | -16.92391 |

## Sources

- belmond.com, read in a browser on 9 December 2026: loaded fonts, computed text, button and
  background colours, the header logo, the list of hotels.
- OpenStreetMap (Nominatim) for the hotel positions.
