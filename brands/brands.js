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
      title: 'Madeira Map · Savoy Signature',
      themeColor: '#0f1c2b',
      css: 'brands/savoy/theme.css',
      // the corner and welcome-screen wordmark: two lines, set in the brand's serif
      wordmark: ['Savoy', 'Signature'],
      hello: 'Where our stories host you',
      // the group's hotels, shown on the map as the brand's own markers.
      // Coordinates are approximate (about 200 m): confirm them with the partner before a launch.
      places: [
        { id: 'savoy-palace', name: 'Savoy Palace', lat: 32.6436, lon: -16.9186 },
        { id: 'royal-savoy', name: 'Royal Savoy', lat: 32.6421, lon: -16.9244 },
        { id: 'saccharum', name: 'Saccharum', lat: 32.7206, lon: -17.1788 },
        { id: 'calheta-beach', name: 'Calheta Beach', lat: 32.7189, lon: -17.1757 },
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
  document.write('<link rel="stylesheet" href="' + b.css + '">');
  document.title = b.title;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', b.themeColor);

  // Swaps the default name for the brand's wordmark wherever a [data-brand-name] element sits.
  // Called inline right after the welcome screen and the top bar, so neither shows the default.
  b.apply = function (scope) {
    var els = (scope || document).querySelectorAll('[data-brand-name]:not([data-branded])');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      el.setAttribute('data-branded', '');
      el.setAttribute('aria-label', b.name);
      var img = el.querySelector('img');
      if (img) img.remove();
      el.textContent = '';
      for (var j = 0; j < b.wordmark.length; j++) {
        var s = document.createElement('span');
        s.className = 'wm' + j;
        s.setAttribute('aria-hidden', 'true');
        s.textContent = b.wordmark[j];
        el.appendChild(s);
      }
    }
    var hello = (scope || document).querySelectorAll('[data-brand-hello]');
    for (var k = 0; k < hello.length; k++) hello[k].textContent = b.hello;
  };
})();
