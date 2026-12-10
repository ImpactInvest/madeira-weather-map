# Partner brands

Madeira Map can be dressed in a partner's brand, for a hotel to hand to its guests. It is behind a
feature flag: a brand shows only when the link asks for it, and only for a brand that is enabled.

    https://<site>/?brand=savoy

Without `?brand=`, or with an unknown or disabled brand, the page is the plain Madeira Map, byte for
byte the same look. Nothing is remembered between visits, so a plain link always gives the plain map.
`brands/index.html` lists every brand with a link to each, to switch between them quickly.

## Add a partner

1. Copy `brands/savoy/` to `brands/<id>/` (lower case, letters and dashes).
2. Write its `BRAND.md` first: who they are, voice, colour, type, what changes in the map.
3. Edit `theme.css` to follow it. Scope every rule to `html[data-brand="<id>"]` and change only
   CSS variables, the wordmark (`.wm0`, `.wm1`), the welcome screen and the `.lab.home` markers.
4. Add an entry to `BRANDS` in `brands/brands.js`: name, tab title, theme colour, stylesheet,
   wordmark lines, welcome line and the places to mark on the map. Set `enabled: false` to switch a
   brand off without deleting it. A place can carry a `photo` and a `town`; a tap on it opens its card
   (photo, Directions, and the brand's `call` button when it has one). Hotels too close to tell apart
   on the map share one place with a `hotels` list, and the card switches between them. Link a
   partner's photos from their own site rather than copying them in, and use them only with the
   partner's OK.
5. Add it to `brands/index.html`, then test it like any branch (`ui-testing` skill), with
   `?brand=<id>` added to the page.
