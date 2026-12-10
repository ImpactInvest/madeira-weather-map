# Savoy Signature: brand guide for the Madeira Map demo

This guide sets how Madeira Map looks and speaks when it is shown to Savoy Signature's guests
(`?brand=savoy`). `theme.css` follows it, and is the only file that carries the design language: to
change the look, change the guide, then that file.

The values below were read from savoysignature.com itself on 9 December 2026 (the fonts its pages
load and the colours its text, buttons and grounds are drawn in). It is not the group's official
brand book: before a launch, check it against theirs and swap in their logo files if they supply them.

## Who they are

Savoy Signature is a Madeiran hotel group (head office on Avenida do Infante, Funchal). Its two
five-star hotels carry the Savoy name: **Savoy Palace** and **Royal Savoy**, both in Funchal. The
other houses keep their own names under the group: **Saccharum** and **Calheta Beach** in Calheta,
and others such as The Reserve, NEXT and Gardens. "Savoy" stands for hospitality, and each house
tells its own story inside it.

## Overall feel

Quiet luxury. Big night and sea photographs with white serif headlines over them; below, calm pale
grey and white sections with navy serif titles. Gold-bronze is the one accent: small capital labels,
thin rules and the solid call-to-action buttons. Corners are square. Nothing loud, no gradients in
the interface, generous space.

## Voice

- Warm, personal and unhurried. Short, deliberate sentences.
- Hospitality as sharing and storytelling. Their own lines: "Where our stories host you",
  "Once upon a name".
- Small labels in capitals ("OUR COLLECTION", "BOOK ONLINE").
- In the app: speak to a guest planning a day out. Plain and kind, never technical. No exclamation
  marks, no long dashes. Welcome line: **Where our stories host you**.

## Colour

| Role | Their use | Value | In the map |
|---|---|---|---|
| Navy | headings, dark bands | `#272940` (rgb 39 41 64) | text in panels, the browser bar, the welcome night, hotel dots |
| Bronze | buttons, labels, rules | `#977E54` (rgb 151 126 84) | play button, switches, small-caps labels, the golden hour on the timeline, hotel rings, "signature" |
| Copper | small text accents, solid buttons | `#9B7349` (rgb 155 115 73) | section captions, the pressed play button |
| Grey | body text | `#4A4A4A` | the status line under the logo |
| Mist | page grounds | `#EEEEEE`, `#F3F3F3` | (not used: the map is the ground) |
| White | panels at 90 %, text on photos | `#FFFFFF` | frosted panels at 86 %, names on the map, the logo on the welcome screen |

Bronze is an accent: a few touches per screen, never large areas. Weather colours (rain, cloud, wind,
the orange sunset viewpoints, trail codes, the compass's red north) stay as they are, because guests
read them as data.

## Type

| Their font | Where they use it | In the demo (open licence, bundled in `fonts/`) |
|---|---|---|
| Noe (display serif) | headlines 38 to 50 px, navigation in capitals tracked 1 px | Playfair Display: the logo, the clock, card titles, hotel names, the welcome line |
| Firme (sans) | body text, button labels in bold capitals | Cabin, for all text |
| Cabin (sans) | small labels in capitals, often bronze | Cabin: buttons ("NOW", "SUNSET") and captions in tracked capitals |

Noe and Firme are licensed fonts, so the demo stands in close open fonts for them. If Savoy grants a
web licence for Noe and Firme, drop the files into `fonts/` and point the `@font-face` rules at them.

## Logo

Their logo is "SAVOY" in widely spaced serif capitals with "signature" beneath it in a light script,
offset to the right. The demo sets it in type (Playfair Display capitals tracked 0.34 em, the script
in Allura) rather than copying the artwork. On light grounds it is navy with a bronze script; on the
night welcome screen it is white with a pale gold script. Their SVG logo replaces it when supplied.

## In the map

- **Top corner:** the logo alone, with the forecast status line beneath it, and no plate behind it.
  By day it is navy with a soft white halo hugging the letters, so it reads over bright cloud and
  over the sea; when the map turns to night it turns white and pale gold, as on the welcome screen.
- **Hotel cards:** a tap on a hotel opens its card: a photo of the hotel, its name, Directions
  (Google Maps) and Call Savoy (+351 291 213 000, their general line). The Funchal hotels (Savoy
  Palace with The Reserve, Royal Savoy, NEXT) share one pin, as do the Calheta ones (Saccharum,
  Calheta Beach): they stand too close to tell apart on the map, and the card switches between them.
  The photos are Savoy's own, linked from savoysignature.com and hotelnext.pt and never copied into
  this repository: show them to guests only with Savoy's OK.
- **Panels, popovers and the timeline:** white frosted glass (86 %), navy text, bronze switches and
  details, square-ish corners (4 px). Buttons with words are small tracked capitals.
- **Play button:** solid bronze with a white icon, their call-to-action colour.
- **Welcome screen:** Madeira by night (navy, a warm bronze light low on the horizon), the logo in
  white and pale gold, the welcome line in tracked capitals, and a few gold and white lights drifting
  down in place of the leaves.
- **Hotels:** each Savoy Signature hotel is a navy dot in a bronze ring, edged in white, larger than a
  sunset viewpoint and unlike its orange, named in the serif at any distance. They win over every
  other marker when space is short. A tap flies to the hotel.
- **The pipeline sheet** stays dark, in their navy, because its diagram is drawn for a dark ground.
- **Everything else** (gestures, layers, timeline, webcams, routes) works as in the default map.

## Hotels on the map

Positions are approximate (about 200 m) and need confirming with the group.

| Hotel | Where | Latitude | Longitude |
|---|---|---|---|
| Savoy Palace | Avenida do Infante, Funchal | 32.6436 | -16.9186 |
| Royal Savoy | Funchal seafront | 32.6421 | -16.9244 |
| Saccharum | Calheta | 32.7206 | -17.1788 |
| Calheta Beach | Calheta | 32.7189 | -17.1757 |

## Sources

- savoysignature.com home page, read in a browser on 9 December 2026: loaded fonts (Noe, Firme,
  Cabin), computed text, button and background colours, the header logo.
- savoysignature.com "Our Signature" and "Our Hotels" pages: voice and the list of hotels.
- Unlock Brands' case study of the Savoy Signature identity: the naming system and brand line.
