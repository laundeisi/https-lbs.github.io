/* i18n.js - three-language interface layer (English / Chinese / Russian)
 *
 * Design:
 *   - Translations live in i18n.zh.json and i18n.ru.json, keyed by the exact
 *     English text they replace. Adding a language means adding a JSON file,
 *     not editing code.
 *   - The original text of every node is remembered on first sight, so
 *     switching back to English restores the markup rather than re-translating
 *     already-translated strings.
 *   - A MutationObserver re-applies the dictionary when the page inserts new
 *     content after load (the region bar, calculator results, progress text).
 *   - The choice is stored in localStorage; first visit follows the browser
 *     language so a Chinese or Russian visitor sees their language without
 *     acting, and the switcher is there to override it.
 */
(function () {
  'use strict';

  var LANGS = ['en', 'zh', 'ru'];
  var LABELS = { en: 'EN', zh: '\u4e2d\u6587', ru: '\u0420\u0423' };
  var STORE = 'i18nLang';
  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, CODE: 1, PRE: 1 };
  var ATTRS = ['placeholder', 'title', 'aria-label'];

  var dicts = {};
  var current = 'en';
  var originalTitle = document.title;
  var applying = false;

  function norm(s) { return String(s).replace(/\s+/g, ' ').trim(); }

  /* Exposed so page scripts can translate strings they build at runtime,
     where a text-node walker cannot help because the text never exists in
     the served HTML. */
  window.i18nText = function (s) {
    var d = dicts[current] || {};
    return d[norm(s)] || s;
  };

  function read(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, value); } catch (e) {}
  }

  /* Language is decided in this order:
       1. an explicit choice the visitor made, stored in localStorage;
       2. the country detected from the IP address;
       3. English.
     The browser's own language setting is deliberately not used: the site is
     written in English, so a visitor whose browser happens to be in another
     language still gets English unless their country says otherwise. */
  var ZH_COUNTRIES = { CN: 1, TW: 1, HK: 1, MO: 1, SG: 1 };
  var RU_COUNTRIES = { RU: 1, BY: 1, KZ: 1, KG: 1, AM: 1 };

  function langForCountry(code) {
    if (!code) { return null; }
    var c = String(code).toUpperCase();
    if (ZH_COUNTRIES[c]) { return 'zh'; }
    if (RU_COUNTRIES[c]) { return 'ru'; }
    return null;
  }

  function manualLang() {
    var saved = read(STORE);
    return (saved && LANGS.indexOf(saved) !== -1) ? saved : null;
  }

  function loadDict(lang) {
    if (lang === 'en') { return Promise.resolve({}); }
    if (dicts[lang]) { return Promise.resolve(dicts[lang]); }
    return fetch('i18n.' + lang + '.json', { cache: 'no-cache' })
      .then(function (r) {
        if (!r.ok) { throw new Error('dict ' + lang + ' ' + r.status); }
        return r.json();
      })
      .then(function (d) { dicts[lang] = d; return d; });
  }

  /* Dynamic strings that carry numbers, so a plain lookup cannot match them. */
  function translatePattern(raw, lang) {
    var m = /^(\d+) of (\d+) completed$/.exec(norm(raw));
    if (m) {
      if (lang === 'zh') { return '\u5df2\u5b8c\u6210 ' + m[1] + ' / ' + m[2]; }
      if (lang === 'ru') { return '\u0412\u044b\u043f\u043e\u043b\u043d\u0435\u043d\u043e ' + m[1] + ' \u0438\u0437 ' + m[2]; }
    }
    return null;
  }

  function applyToTextNode(node, dict) {
    if (node.__i18nOrig === undefined) { node.__i18nOrig = node.nodeValue; }
    var raw = node.__i18nOrig;
    var key = norm(raw);
    if (!key) { return; }

    var out = dict[key];
    if (!out) { out = translatePattern(raw, current); }

    if (out) {
      var lead = (raw.match(/^\s*/) || [''])[0];
      var trail = (raw.match(/\s*$/) || [''])[0];
      var next = lead + out + trail;
      if (node.nodeValue !== next) { node.nodeValue = next; }
    } else if (node.nodeValue !== raw) {
      node.nodeValue = raw;
    }
  }

  function applyToElement(el, dict) {
    for (var i = 0; i < ATTRS.length; i++) {
      var name = ATTRS[i];
      if (!el.hasAttribute(name)) { continue; }
      var storeKey = '__i18nAttr_' + name;
      if (el[storeKey] === undefined) { el[storeKey] = el.getAttribute(name); }
      var raw = el[storeKey];
      var key = norm(raw);
      var out = key ? dict[key] : null;
      if (out) {
        if (el.getAttribute(name) !== out) { el.setAttribute(name, out); }
      } else if (el.getAttribute(name) !== raw) {
        el.setAttribute(name, raw);
      }
    }
  }

  function walk(root, dict) {
    if (!root) { return; }
    if (root.nodeType === 3) { applyToTextNode(root, dict); return; }
    if (root.nodeType !== 1) { return; }

    var tag = root.tagName;
    if (SKIP_TAGS[tag]) { return; }
    if (root.classList && root.classList.contains('lang-switch')) { return; }

    applyToElement(root, dict);

    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: function (n) {
        if (n.nodeType === 1 && SKIP_TAGS[n.tagName]) { return NodeFilter.FILTER_REJECT; }
        if (n.nodeType === 1 && n.classList && n.classList.contains('lang-switch')) { return NodeFilter.FILTER_REJECT; }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var n;
    while ((n = walker.nextNode())) {
      if (n.nodeType === 3) { applyToTextNode(n, dict); }
      else { applyToElement(n, dict); }
    }
  }

  function applyTitle(dict) {
    var t = dict[norm(originalTitle)];
    document.title = t || originalTitle;
  }

  function render(lang) {
    applying = true;
    current = lang;
    document.documentElement.setAttribute('lang', lang === 'zh' ? 'zh-CN' : (lang === 'ru' ? 'ru' : 'en'));

    var dict = dicts[lang] || {};
    applyTitle(dict);
    walk(document.body, dict);

    var sel = document.getElementById('lang-select');
    if (sel && sel.value !== lang) { sel.value = lang; }
    applying = false;
  }

  function buildSwitcher() {
    var nav = document.querySelector('.site-nav ul');
    if (!nav) { return; }
    if (document.querySelector('.lang-switch')) { return; }

    var li = document.createElement('li');
    li.className = 'lang-switch';

    var sel = document.createElement('select');
    sel.id = 'lang-select';
    sel.setAttribute('aria-label', 'Language');
    LANGS.forEach(function (code) {
      var o = document.createElement('option');
      o.value = code;
      o.textContent = LABELS[code];
      sel.appendChild(o);
    });
    sel.value = current;

    sel.addEventListener('change', function () {
      var lang = this.value;
      write(STORE, lang);
      loadDict(lang).then(function () { render(lang); }).catch(function () { render(lang); });
    });

    li.appendChild(sel);
    nav.appendChild(li);
  }

  function injectStyles() {
    if (document.getElementById('i18n-styles')) { return; }
    var css =
      '.lang-switch{display:flex;align-items:center}' +
      '#lang-select{appearance:none;background:transparent;border:1px solid #dde4ea;border-radius:6px;' +
      'padding:3px 8px;font-size:.86rem;font-family:inherit;color:#4a5a6a;cursor:pointer;line-height:1.6}' +
      '#lang-select:hover{border-color:#0d6b6b;color:#0d6b6b}' +
      '#lang-select:focus{outline:2px solid #0d6b6b;outline-offset:1px}';
    var style = document.createElement('style');
    style.id = 'i18n-styles';
    style.appendChild(document.createTextNode(css));
    document.head.appendChild(style);
  }

  function observe() {
    if (typeof MutationObserver === 'undefined') { return; }
    var pending = false;
    var observer = new MutationObserver(function (records) {
      if (applying) { return; }
      var relevant = records.some(function (r) {
        return r.addedNodes && r.addedNodes.length > 0;
      });
      if (!relevant || pending) { return; }
      pending = true;
      window.setTimeout(function () {
        pending = false;
        var dict = dicts[current] || {};
        if (current !== 'en') {
          records.forEach(function (r) {
            if (!r.addedNodes) { return; }
            for (var i = 0; i < r.addedNodes.length; i++) {
              var n = r.addedNodes[i];
              if (n.nodeType === 1 || n.nodeType === 3) { walk(n, dict); }
            }
          });
        }
      }, 60);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function switchTo(lang) {
    if (!lang || lang === current) { return; }
    loadDict(lang).then(function () { render(lang); }).catch(function () {});
  }

  function start() {
    injectStyles();
    buildSwitcher();

    /* English is what the HTML already contains, so there is nothing to do
       until the region script announces a country. */
    render('en');
    observe();

    var manual = manualLang();
    if (manual) { switchTo(manual); }

    document.addEventListener('geo:region', function (e) {
      if (manualLang()) { return; }
      var lang = langForCountry(e.detail && e.detail.code);
      if (lang) { switchTo(lang); }
    });

    /* The region script may have finished before this file ran. */
    if (window.GeoRegion) {
      if (!manualLang()) {
        var early = langForCountry(window.GeoRegion.code);
        if (early) { switchTo(early); }
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
