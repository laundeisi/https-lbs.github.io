/* geo.js - IP-based region detection and content adaptation
 * Used by Sensor Selection Guide.
 *
 * Behaviour:
 *   1. Detects the visitor's country from an IP geolocation endpoint, with a
 *      second endpoint as fallback and a defined behaviour if both fail.
 *   2. Maps the country to a region: EU, US, EAEU, APAC, OTHER.
 *   3. Adapts the page: shows a region bar, converts marked values between
 *      metric and imperial, and fills any element with id="geo-region-notes"
 *      with region-specific certification and supply notes.
 *   4. Lets the visitor override the detected region; the choice is stored
 *      in localStorage so it survives page loads.
 *
 * If every endpoint fails, the page stays in the default state (metric, no
 * region bar claim) rather than guessing.
 */
(function () {
  'use strict';

  var OVERRIDE_KEY = 'geoRegionOverride';
  var DETECTED_KEY = 'geoRegionDetected';
  var COUNTRY_KEY = 'geoCountryDetected';
  var CODE_KEY = 'geoCountryCode';

  var REGIONS = {
    EU: {
      name: 'European Union',
      units: 'metric',
      unitNote: 'Showing metric units (\u00b0C, mm).',
      certTitle: 'Certification in the EU',
      cert: 'Most sensor modules placed on the EU market need CE marking. The EMC Directive (2014/30/EU) applies to anything that oscillates above 9 kHz, which includes every module with an onboard microcontroller or a switching regulator. RoHS and REACH restrict the materials. A module sold as a bare breakout board often carries no CE mark, which shifts the obligation to the integrator.',
      supply: 'Typical distribution: Farnell, RS Components, TME, Mouser EU. Lead times are shorter than in the EAEU, and CE documentation is usually available on request.'
    },
    US: {
      name: 'United States',
      units: 'imperial',
      unitNote: 'Showing imperial units where the page marks a conversion (\u00b0F, inch).',
      certTitle: 'Certification in the United States',
      cert: 'FCC Part 15 applies to unintentional radiators. A module with an onboard oscillator \u2014 an MCU, a time-of-flight laser driver, a switching supply \u2014 typically needs either modular certification or a Part 15 declaration from the integrator. UL listing is commonly required for mains-powered equipment, and building or HVAC specifications often state temperature limits in \u00b0F even when the datasheet is in \u00b0C.',
      supply: 'Typical distribution: Digi-Key, Mouser, SparkFun, Adafruit. Datasheets are in \u00b0C; converted values on this site are rounded and for orientation only.'
    },
    EAEU: {
      name: 'EAEU (Belarus, Russia, Kazakhstan, Armenia, Kyrgyzstan)',
      units: 'metric',
      unitNote: 'Showing metric units (\u00b0C, mm).',
      certTitle: 'Certification in the EAEU',
      cert: 'EAC certification is required under TR CU 004/2011 for low-voltage equipment and TR CU 020/2011 for electromagnetic compatibility. A CE certificate is not recognised on its own, and a customs declaration without EAC documentation is a common reason for a shipment being held. For a student prototype this usually does not apply; for anything installed in a building it does.',
      supply: 'Typical distribution: local importers and regional resellers rather than direct manufacturer sales. Expect longer lead times and metric documentation as standard.'
    },
    APAC: {
      name: 'Asia-Pacific',
      units: 'metric',
      unitNote: 'Showing metric units (\u00b0C, mm).',
      certTitle: 'Certification in Asia-Pacific',
      cert: 'Marks differ by country and cannot be generalised: Japan uses VCCI for emissions and PSE for mains equipment, China requires CCC and SRRC for radio, Korea uses KC, India uses BIS and WPC. A module certified for one market is not automatically acceptable in a neighbouring one.',
      supply: 'Typical distribution: regional distributors plus direct sourcing from Shenzhen and Taipei. Datasheet revisions can differ between the export and domestic versions of the same part number, so check the revision explicitly.'
    },
    OTHER: {
      name: 'your region',
      units: 'metric',
      unitNote: 'Showing metric units (\u00b0C, mm).',
      certTitle: 'Certification in your region',
      cert: 'Certification requirements vary by market. CE, FCC and EAC are the three schemes referenced most often on this site; if your market uses a different one, the datasheet is the place to start and the local authority is the place to confirm.',
      supply: 'Distribution arrangements vary. Metric units are shown by default on this site.'
    }
  };

  /* Country to region. Anything not listed falls through to OTHER. */
  var EU = ['AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE','IS','LI','NO','CH'];
  var EAEU = ['BY','RU','KZ','AM','KG'];
  var APAC = ['CN','JP','KR','IN','SG','MY','TH','VN','ID','PH','AU','NZ','TW','HK'];

  var lastCode = null;

  function regionFor(code) {
    if (!code) { return 'OTHER'; }
    code = String(code).toUpperCase();
    if (code === 'US') { return 'US'; }
    if (EU.indexOf(code) !== -1) { return 'EU'; }
    if (EAEU.indexOf(code) !== -1) { return 'EAEU'; }
    if (APAC.indexOf(code) !== -1) { return 'APAC'; }
    return 'OTHER';
  }

  function store(key, value) {
    try {
      if (value === null) { localStorage.removeItem(key); }
      else { localStorage.setItem(key, value); }
    } catch (e) { /* storage blocked; carry on without persistence */ }
  }
  function read(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  /* Two endpoints so a single failure does not disable the feature. */
  function fetchJson(url, ms) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = setTimeout(function () {
        if (done) { return; }
        done = true;
        if (controller) { try { controller.abort(); } catch (e) {} }
        reject(new Error('timeout'));
      }, ms);

      var opts = controller ? { signal: controller.signal } : {};
      fetch(url, opts).then(function (r) { return r.json(); }).then(function (data) {
        if (done) { return; }
        done = true;
        clearTimeout(timer);
        resolve(data);
      }).catch(function (err) {
        if (done) { return; }
        done = true;
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  function detect() {
    return fetchJson('https://ipwho.is/?fields=success,country,country_code', 3000)
      .then(function (d) {
        if (!d || d.success === false || !d.country_code) { throw new Error('no data'); }
        return { code: d.country_code, country: d.country };
      })
      .catch(function () {
        /* Fallback: ipinfo.io. It returns a two-letter code without a country
           name, so the name is left empty rather than repeating the code. */
        return fetchJson('https://ipinfo.io/json', 3000).then(function (d) {
          if (!d || !d.country || d.country.length !== 2) { throw new Error('no data'); }
          return { code: d.country, country: null };
        });
      });
  }

  /* ---------- unit adaptation ---------- */
  function applyUnits(region) {
    var imperial = REGIONS[region].units === 'imperial';
    var nodes = document.querySelectorAll('[data-c]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var text = imperial ? el.getAttribute('data-f') : el.getAttribute('data-c');
      if (text) { el.textContent = text; }
    }
  }

  /* ---------- section order per region ----------
     Each reorderable element carries data-order="EAEU:1,EU:1,US:2,...".
     Lower numbers render first. Elements without a rule for the active region
     fall back to DEFAULT, then to 99 so they keep their place at the end.
     Reordering moves real DOM nodes, so the CSS that styles these sections
     keeps working; only the sequence changes. */
  function orderValueFor(el, region) {
    var spec = el.getAttribute('data-order') || '';
    var map = {};
    spec.split(',').forEach(function (pair) {
      var bits = pair.split(':');
      if (bits.length === 2) {
        var key = bits[0].trim();
        var val = parseInt(bits[1], 10);
        if (key && !isNaN(val)) { map[key] = val; }
      }
    });
    if (typeof map[region] === 'number') { return map[region]; }
    if (typeof map.DEFAULT === 'number') { return map.DEFAULT; }
    return 99;
  }

  function applyRegionOrder(region) {
    var host = document.querySelector('[data-region-order-host]');
    if (!host) { return; }

    var items = Array.prototype.filter.call(host.children, function (el) {
      return el.nodeType === 1 && el.hasAttribute('data-order');
    });
    if (items.length < 2) { return; }

    var sorted = items.slice().sort(function (a, b) {
      var va = orderValueFor(a, region);
      var vb = orderValueFor(b, region);
      if (va === vb) { return items.indexOf(a) - items.indexOf(b); }
      return va - vb;
    });

    var alreadyOrdered = sorted.every(function (el, i) { return el === items[i]; });
    if (alreadyOrdered) { return; }

    /* Fade through the change rather than snapping, so the shift reads as
       deliberate instead of as a rendering fault. */
    host.style.transition = 'opacity 140ms ease';
    host.style.opacity = '0.45';

    sorted.forEach(function (el) { host.appendChild(el); });

    window.requestAnimationFrame(function () {
      host.style.opacity = '1';
    });
  }

  /* ---------- region notes ---------- */
  function applyNotes(region) {
    var host = document.getElementById('geo-region-notes');
    if (!host) { return; }
    var r = REGIONS[region];
    host.innerHTML =
      '<h2>' + r.certTitle + '</h2>' +
      '<p>' + r.cert + '</p>' +
      '<p>' + r.supply + '</p>' +
      '<p class="geo-note-meta">Region used for this content: <strong>' + region + '</strong>. ' +
      'Detected from your IP address; no cookie is set. Use the selector at the top of the page to change it.</p>';
  }

  /* ---------- region bar ---------- */
  function buildBar(region, country, source) {
    var old = document.getElementById('geo-bar');
    if (old) { old.parentNode.removeChild(old); }

    var r = REGIONS[region];
    var bar = document.createElement('div');
    bar.id = 'geo-bar';
    bar.className = 'geo-bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Region settings');

    var label = source === 'detected'
      ? 'Detected region: <strong>' + (country ? country + ' \u00b7 ' : '') + region + '</strong>'
      : 'Region set manually: <strong>' + region + '</strong>';

    var options = '';
    ['EU', 'US', 'EAEU', 'APAC', 'OTHER'].forEach(function (key) {
      options += '<option value="' + key + '"' + (key === region ? ' selected' : '') + '>' + key + '</option>';
    });

    bar.innerHTML =
      '<div class="geo-bar-inner">' +
        '<span class="geo-bar-text">' + label + '. ' + r.unitNote + '</span>' +
        '<span class="geo-bar-controls">' +
          '<label class="geo-bar-label" for="geo-region-select">Region</label>' +
          '<select id="geo-region-select" class="geo-bar-select">' + options + '</select>' +
          '<button type="button" class="geo-bar-close" id="geo-bar-close" aria-label="Hide region bar">\u00d7</button>' +
        '</span>' +
      '</div>';

    document.body.insertBefore(bar, document.body.firstChild);

    document.getElementById('geo-region-select').addEventListener('change', function () {
      var chosen = this.value;
      store(OVERRIDE_KEY, chosen);
      apply(chosen, country, 'manual');
    });

    document.getElementById('geo-bar-close').addEventListener('click', function () {
      bar.parentNode.removeChild(bar);
      try { sessionStorage.setItem('geoBarHidden', '1'); } catch (e) {}
    });
  }

  function apply(region, country, source) {
    document.documentElement.setAttribute('data-region', region);
    applyUnits(region);
    applyNotes(region);
    applyRegionOrder(region);

    /* Publish the result so page-level scripts can react to it.
       window.GeoRegion is available immediately; the event covers scripts
       that attached their listener before geo.js ran. */
    try {
      window.GeoRegion = {
        region: region,
        imperial: REGIONS[region].units === 'imperial',
        country: country || null,
        code: lastCode || null,
        source: source
      };
      document.dispatchEvent(new CustomEvent('geo:region', { detail: window.GeoRegion }));
    } catch (e) { /* older browsers without CustomEvent: window.GeoRegion still works */ }

    var hidden = false;
    try { hidden = sessionStorage.getItem('geoBarHidden') === '1'; } catch (e) {}
    if (!hidden) { buildBar(region, country, source); }
  }

  function injectStyles() {
    if (document.getElementById('geo-styles')) { return; }
    var css =
      '.geo-bar{background:#0f2b2b;color:#e8f4f4;font-size:.86rem;line-height:1.45;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}' +
      '.geo-bar-inner{max-width:1040px;margin:0 auto;padding:9px 24px;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}' +
      '.geo-bar strong{color:#fff}' +
      '.geo-bar-controls{display:flex;align-items:center;gap:8px;flex:none}' +
      '.geo-bar-label{font-size:.78rem;text-transform:uppercase;letter-spacing:.07em;opacity:.75}' +
      '.geo-bar-select{background:#14383a;color:#e8f4f4;border:1px solid #2a5c5c;border-radius:6px;padding:4px 8px;font-size:.84rem;font-family:inherit}' +
      '.geo-bar-close{background:none;border:none;color:#9dc4c4;font-size:1.15rem;line-height:1;cursor:pointer;padding:2px 4px}' +
      '.geo-bar-close:hover{color:#fff}' +
      '#geo-region-notes{border:1px solid var(--line,#dde4ea);border-radius:10px;padding:24px 26px;margin:34px 0;background:var(--bg-alt,#f5f8fa)}' +
      '#geo-region-notes h2{font-size:1.15rem;margin:0 0 10px;color:var(--accent,#0d6b6b)}' +
      '#geo-region-notes p{margin:0 0 12px;font-size:.95rem;color:var(--ink-soft,#4a5a6a)}' +
      '#geo-region-notes .geo-note-meta{font-size:.84rem;margin-bottom:0}' +
      '@media(max-width:600px){.geo-bar-inner{padding:8px 16px}.geo-bar-text{font-size:.82rem}}';
    var style = document.createElement('style');
    style.id = 'geo-styles';
    style.appendChild(document.createTextNode(css));
    document.head.appendChild(style);
  }

  function start() {
    injectStyles();

    var override = read(OVERRIDE_KEY);
    var cachedRegion = read(DETECTED_KEY);
    var cachedCode = read(CODE_KEY);
    var cachedCountry = read(COUNTRY_KEY);

    lastCode = cachedCode || null;

    /* Fast path: region, country name and country code are all cached, so no
       request is needed. The country code is stored as well because the
       language layer needs it, and a region alone (EAEU, APAC) is too coarse
       to tell Russian from Chinese. */
    if (override && REGIONS[override] && cachedCode) {
      apply(override, cachedCountry, 'manual');
      return;
    }
    if (!override && cachedRegion && REGIONS[cachedRegion] && cachedCode) {
      apply(cachedRegion, cachedCountry, 'detected');
      return;
    }

    /* Otherwise detect once. This covers three cases: no cache at all, a cache
       written before the country code was stored, and a manual override that
       still needs a country code for the language layer. */
    detect().then(function (info) {
      lastCode = info.code;
      store(CODE_KEY, info.code);
      store(COUNTRY_KEY, info.country || info.code);

      var region = (override && REGIONS[override]) ? override : regionFor(info.code);
      if (!(override && REGIONS[override])) {
        store(DETECTED_KEY, region);
      }
      apply(region, info.country || info.code, override ? 'manual' : 'detected');
    }).catch(function () {
      /* Every endpoint failed: keep the default state and publish OTHER so
         page scripts do not wait forever for a region that will not arrive. */
      if (override && REGIONS[override]) {
        apply(override, cachedCountry, 'manual');
        return;
      }
      applyUnits('OTHER');
      applyNotes('OTHER');
      applyRegionOrder('OTHER');
      try {
        window.GeoRegion = { region: 'OTHER', imperial: false, country: null, code: null, source: 'fallback' };
        document.dispatchEvent(new CustomEvent('geo:region', { detail: window.GeoRegion }));
      } catch (e) {}
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
