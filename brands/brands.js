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
    // Hotel groups prepared as demos, each on its own branch (brand/<id>) that adds
    // brands/<id>/ and turns its entry on. Kept here switched off, so the branches merge cleanly together.
    portobay: {
      enabled: false, // switched on in the brand's own branch, with its brands/portobay/ folder
      name: 'PortoBay Hotels & Resorts',
      title: 'Madeira Map, PortoBay',
      themeColor: '#1c1c1c',
      css: 'brands/portobay/theme.css',
      preload: ['brands/portobay/fonts/caveat-latin-500-normal.woff2', 'brands/portobay/fonts/montserrat-latin-600-normal.woff2'],
      // the corner and welcome-screen logo, set in type: "PortoBay" handwritten over HOTELS & RESORTS
      wordmark: ['PortoBay', 'Hotels & Resorts'],
      hello: 'Madeira, our home',
      // Positions from OpenStreetMap (about 50 m): confirm them with the partner before a launch.
      // Les Suites and La Villa at The Cliff Bay share The Cliff Bay's pin; The Residence shares Porto Mare's.
      places: [
        { id: 'the-cliff-bay', name: 'The Cliff Bay', lat: 32.63847, lon: -16.92610 },
        { id: 'porto-mare', name: 'Porto Mare', lat: 32.63767, lon: -16.93262 },
        { id: 'eden-mar', name: 'Eden Mar', lat: 32.63757, lon: -16.93162 },
        { id: 'portobay-santa-maria', name: 'PortoBay Santa Maria', lat: 32.64724, lon: -16.90007 },
        { id: 'portobay-serra-golf', name: 'PortoBay Serra Golf', lat: 32.72220, lon: -16.81533 },
      ],
    },
    dorisol: {
      enabled: false, // switched on in the brand's own branch, with its brands/dorisol/ folder
      name: 'Dorisol Hotels',
      title: 'Madeira Map, Dorisol Hotels',
      themeColor: '#0f7087',
      css: 'brands/dorisol/theme.css',
      preload: ['brands/dorisol/fonts/fredoka-latin-600-normal.woff2', 'brands/dorisol/fonts/montserrat-latin-500-normal.woff2'],
      // the corner and welcome-screen logo, set in type: DORISOL over HOTELS
      wordmark: ['Dorisol', 'Hotels'],
      hello: 'All you need for your stay',
      // Positions from OpenStreetMap (about 50 m): confirm them with the partner before a launch.
      places: [
        // Mimosa, Buganvília and Estrelícia stand side by side (one address), so they share one pin
        { id: 'estrelicia', name: 'Estrelícia, Mimosa, Buganvília', lat: 32.64018, lon: -16.93029 },
        { id: 'florasol', name: 'Florasol Residence Hotel', lat: 32.63871, lon: -16.93352 },
      ],
    },
    cardoso: {
      enabled: false, // switched on in the brand's own branch, with its brands/cardoso/ folder
      name: 'Grupo Cardoso',
      title: 'Madeira Map, Grupo Cardoso',
      themeColor: '#041c2c',
      css: 'brands/cardoso/theme.css',
      preload: [],
      // the corner and welcome-screen logo, set in type: GRUPO over CARDOSO, and their line
      wordmark: ['Grupo', 'Cardoso', 'Hospitality Experts since 1970'],
      hello: 'Welcome to the Lido',
      // Positions from OpenStreetMap (about 50 m): confirm them with the partner before a launch.
      places: [
        { id: 'alto-lido', name: 'Hotel Alto Lido', lat: 32.63834, lon: -16.93614 },
        { id: 'baia-azul', name: 'Hotel Baía Azul', lat: 32.63636, lon: -16.93976 },
      ],
    },
    hyatt: {
      enabled: false, // switched on in the brand's own branch, with its brands/hyatt/ folder
      name: 'Hyatt Ziva Madeira',
      title: 'Madeira Map, Hyatt Ziva',
      themeColor: '#24586d',
      css: 'brands/hyatt/theme.css',
      preload: ['brands/hyatt/fonts/work-sans-latin-500-normal.woff2', 'brands/hyatt/fonts/caveat-latin-500-normal.woff2'],
      // the corner and welcome-screen logo, set in type: HYATT ZIVA over a handwritten "Madeira"
      wordmark: ['Hyatt Ziva', 'Madeira'],
      hello: 'The Hyatt Ziva life',
      // the only Hyatt on Madeira. Position from OpenStreetMap (about 50 m): confirm it before a launch.
      places: [
        { id: 'hyatt-ziva-madeira', name: 'Hyatt Ziva Madeira', lat: 32.74254, lon: -16.70921 },
      ],
    },
    belmond: {
      enabled: false, // switched on in the brand's own branch, with its brands/belmond/ folder
      name: "Belmond Reid's Palace",
      title: "Madeira Map, Reid's Palace",
      themeColor: '#1a1a1a',
      css: 'brands/belmond/theme.css',
      preload: ['brands/belmond/fonts/montserrat-latin-500-normal.woff2', 'brands/belmond/fonts/cormorant-garamond-latin-500-italic.woff2'],
      // the corner and welcome-screen logo, set in type: BELMOND over Reid's Palace
      wordmark: ['Belmond', "Reid's Palace"],
      hello: 'The Grand Dame of Madeira',
      // Position from OpenStreetMap (about 50 m): confirm it before a launch.
      places: [
        { id: 'reids-palace', name: "Reid's Palace", lat: 32.64060, lon: -16.92391 },
      ],
    },
    barcelo: {
      enabled: false, // switched on in the brand's own branch, with its brands/barcelo/ folder
      name: 'Barceló Hotel Group',
      title: 'Madeira Map, Barceló',
      themeColor: '#384044',
      css: 'brands/barcelo/theme.css',
      preload: ['brands/barcelo/fonts/nunito-sans-latin-800-normal.woff2'],
      // the corner and welcome-screen logo, set in type: a bold "Barceló" over HOTEL GROUP
      wordmark: ['Barceló', 'Hotel Group'],
      hello: 'Madeira, made easy',
      // Positions from OpenStreetMap (about 50 m): confirm them with the partner before a launch.
      places: [
        { id: 'funchal-oldtown', name: 'Barceló Funchal Oldtown', lat: 32.64748, lon: -16.90903 },
        { id: 'allegro-madeira', name: 'Allegro Madeira', lat: 32.63767, lon: -16.93057 },
      ],
    },
    muthu: {
      enabled: false, // switched on in the brand's own branch, with its brands/muthu/ folder
      name: 'MGM Muthu Hotels',
      title: 'Madeira Map, Muthu Hotels',
      themeColor: '#9b2136',
      css: 'brands/muthu/theme.css',
      preload: ['brands/muthu/fonts/cinzel-latin-500-normal.woff2'],
      // the corner and welcome-screen logo, set in type: MGM over MUTHU HOTELS
      wordmark: ['MGM', 'Muthu Hotels'],
      hello: 'Welcome to Muthu Raga',
      // Position from OpenStreetMap (about 50 m): confirm it before a launch.
      places: [
        { id: 'muthu-raga', name: 'Muthu Raga Madeira', lat: 32.63865, lon: -16.93269 },
      ],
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
