// Partner brands, behind a feature flag.
//
// The map wears a partner's brand only when the link asks for it: ?brand=<id>, for a brand listed
// here with enabled: true. Without the flag, or for an unknown or disabled brand, nothing here
// changes the page and the map looks exactly as it always does. The choice is not remembered: a
// plain link is always the plain map.
//
// This is a classic script, loaded in <head> before anything paints, so a branded page never
// flashes the default look first. To add a partner, see brands/README.md.
(function () {
  var BRANDS = {
    savoy: {
      enabled: true,
      name: 'Savoy Signature',
      title: 'Madeira Map, Savoy Signature',
      themeColor: '#272940',
      css: 'brands/savoy/theme.css',
      // fonts the first paint needs (the logo's), fetched alongside the stylesheet
      preload: ['brands/savoy/fonts/playfair-display-latin-400-normal.woff2', 'brands/savoy/fonts/allura-latin-400-normal.woff2'],
      // the corner and welcome-screen logo, set in type: SAVOY over "signature"
      wordmark: ['Savoy', 'signature'],
      hello: 'Where our stories host you',
      // the group's hotels, shown on the map as the brand's own markers. A tap opens the hotel's card:
      // its photo, Directions and a call to the group. Coordinates are OpenStreetMap's (about 50 m):
      // confirm them with the partner before a launch. The photos are the partner's own, linked from
      // its site and never copied here: show them to guests only with the partner's OK.
      // A place with several hotels (they stand too close to tell apart on the map) shares one pin, and
      // its card switches between them.
      places: [
        { id: 'savoy-funchal', name: 'Savoy in Funchal', lat: 32.64366, lon: -16.92056, hotels: [
          { id: 'savoy-palace', name: 'Savoy Palace', town: 'Funchal, home to The Reserve', lat: 32.64366, lon: -16.92056,
            photo: 'https://www.savoysignature.com/media/4264/6-swimming-pool-8.jpg?width=900' },
          { id: 'royal-savoy', name: 'Royal Savoy', town: 'Funchal, by the sea', lat: 32.64207, lon: -16.92048,
            photo: 'https://www.savoysignature.com/media/5522/img_8150_2-01.jpg?width=900' },
          { id: 'next', name: 'NEXT', town: 'Funchal', lat: 32.64259, lon: -16.91955,
            photo: 'https://hotelnext.pt/wp-content/uploads/2021/11/savoynext_CloudRooftop_TS_IMG_9619-1.jpg' },
        ] },
        { id: 'savoy-calheta', name: 'Savoy in Calheta', lat: 32.71927, lon: -17.17378, hotels: [
          { id: 'saccharum', name: 'Saccharum', town: 'Calheta', lat: 32.71726, lon: -17.16791,
            photo: 'https://www.savoysignature.com/media/11206/savoy-signature-saccharum-infinite-swimming-pool.jpg?width=900' },
          { id: 'calheta-beach', name: 'Calheta Beach', town: 'Calheta, on the beach', lat: 32.71927, lon: -17.17378,
            photo: 'https://www.savoysignature.com/media/1322/calheta_homepage_banner.jpg?width=900' },
        ] },
      ],
      // the group's line for guests who need a hand (savoysignature.com/en/faqs)
      call: { label: 'Call Savoy', tel: '+351291213000', number: '+351 291 213 000' },
    },
  };

  // the list, for brands/index.html (names only, nothing is applied)
  window.MWM_BRANDS = Object.keys(BRANDS).filter(function (k) { return BRANDS[k].enabled; })
    .map(function (k) { return { id: k, name: BRANDS[k].name }; });

  var id = null;
  try { id = new URLSearchParams(location.search).get('brand'); } catch (e) { /* very old browser: no brand */ }
  var b = id && Object.prototype.hasOwnProperty.call(BRANDS, id) ? BRANDS[id] : null;
  if (!b || !b.enabled) { window.MWM_BRAND = null; return; }
  b.id = id;
  window.MWM_BRAND = b;

  var root = document.documentElement;
  root.setAttribute('data-brand', id);
  // parser-inserted, so the theme blocks the first paint like the main stylesheet does
  var pre = '';
  for (var p = 0; p < (b.preload || []).length; p++) pre += '<link rel="preload" as="font" type="font/woff2" crossorigin href="' + b.preload[p] + '">';
  document.write(pre + '<link rel="stylesheet" href="' + b.css + '">');
  document.title = b.title;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', b.themeColor);

  // Swaps the default name for the brand's wordmark wherever a [data-brand-name] element sits.
  // Called inline right after the welcome screen and the top bar, so neither shows the default.
  b.apply = function (scope) {
    // the welcome screen: the brand's logo takes the rooster's place in the middle (and glides into the
    // corner like the rooster does), with the brand's welcome line beneath it
    var box = (scope || document).querySelector('.veil-birdbox:not([data-branded-box])');
    if (box) {
      box.setAttribute('data-branded-box', '');
      box.innerHTML = '<div class="veil-mark" data-brand-name></div>';
      var hi = document.createElement('p');
      hi.className = 'veil-hello';
      hi.setAttribute('data-brand-hello', '');
      box.parentNode.insertBefore(hi, box.nextSibling);
      // the logo already carries the name, so the plain one under the rooster goes
      var word = box.parentNode.querySelector('.veil-word');
      if (word) word.remove();
    }
    var els = (scope || document).querySelectorAll('[data-brand-name]:not([data-branded])');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      el.setAttribute('data-branded', '');
      el.setAttribute('aria-label', b.name);
      var img = el.querySelector('img');
      if (img) img.remove();
      el.textContent = '';
      // one lockup, like a logo: the later lines sit inside the first, so the whole mark is one piece
      var mark = null;
      for (var j = 0; j < b.wordmark.length; j++) {
        var s = document.createElement('span');
        s.className = 'wm' + j;
        s.textContent = b.wordmark[j];
        if (mark) mark.appendChild(s); else { s.setAttribute('aria-hidden', 'true'); el.appendChild(mark = s); }
      }
    }
    var hello = (scope || document).querySelectorAll('[data-brand-hello]');
    for (var k = 0; k < hello.length; k++) hello[k].textContent = b.hello;
  };
})();
