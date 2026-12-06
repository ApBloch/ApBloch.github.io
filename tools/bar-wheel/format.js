/* Bar Wheel text format: what Export shows and Import reads.

   {
     "format": "bar-wheel",
     "version": 1,
     "bars": ["Focus", "Sleep"],
     "entries": [
       { "label": "Monday", "at": "2026-12-06T14:30:00.000Z",
         "items": [ { "bar": "Focus", "value": 30 }, { "bar": "Sleep", "value": -5 } ] }
     ]
   }

   Bars are named, and entries point at them by name, so the text can be written
   or edited by hand. Entries are listed oldest first; "at" may be left out. */
(function () {
  'use strict';
  var MAX_NAME = 40, MAX_LABEL = 80;

  function sameName(a, b) { return a.trim().toLowerCase() === b.trim().toLowerCase(); }

  function toText(data) {
    var names = {}, used = [];
    data.bars.forEach(function (b) {
      var name = b.name, n = 2;
      // Older saves could hold two bars with one name; keep them apart.
      while (used.some(function (u) { return sameName(u, name); })) name = b.name + ' (' + n++ + ')';
      used.push(name);
      names[b.id] = name;
    });
    var out = {
      format: 'bar-wheel',
      version: 1,
      bars: used,
      entries: data.entries.map(function (e) {
        return {
          label: e.label,
          at: new Date(e.at).toISOString(),
          items: e.items.map(function (it) { return { bar: names[it.bar], value: it.value }; })
        };
      })
    };
    // One item per line keeps long setups readable.
    return JSON.stringify(out, null, 2).replace(
      /\{\n\s+"bar": (.*),\n\s+"value": (.*)\n\s+\}/g, '{ "bar": $1, "value": $2 }');
  }

  // Returns {bars: [name], entries: [{label, at, items: [{bar: name, value}]}]}
  // or throws an Error whose message says what to fix.
  function fromText(text) {
    var d;
    if (!text.trim()) throw new Error('Paste the text to load first.');
    try { d = JSON.parse(text); }
    catch (e) { throw new Error('This is not valid JSON: ' + e.message); }
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('Expected an object with "bars" and "entries".');
    if (d.version !== undefined && d.version !== 1) throw new Error('This was made by a newer version (' + d.version + ').');
    if (!Array.isArray(d.bars)) throw new Error('"bars" must be a list of names.');
    var entries = d.entries === undefined ? [] : d.entries;
    if (!Array.isArray(entries)) throw new Error('"entries" must be a list.');

    var bars = d.bars.map(function (name, i) {
      var where = 'bars[' + i + ']';
      if (typeof name !== 'string' || !name.trim()) throw new Error(where + ' must be a name in quotes.');
      name = name.trim();
      if (name.length > MAX_NAME) throw new Error(where + ' is longer than ' + MAX_NAME + ' characters.');
      return name;
    });
    bars.forEach(function (name, i) {
      for (var j = 0; j < i; j++) if (sameName(bars[j], name)) throw new Error('The bar "' + name + '" is listed twice.');
    });

    var start = Date.now() - entries.length;
    var out = entries.map(function (e, i) {
      var where = 'Entry ' + (i + 1);
      if (!e || typeof e !== 'object') throw new Error(where + ' must be an object.');
      if (typeof e.label !== 'string' || !e.label.trim()) throw new Error(where + ' needs a "label".');
      if (e.label.trim().length > MAX_LABEL) throw new Error(where + ': the label is longer than ' + MAX_LABEL + ' characters.');
      var at = start + i;
      if (e.at !== undefined) {
        at = new Date(e.at).getTime();
        if (!isFinite(at)) throw new Error(where + ': "at" is not a date (' + JSON.stringify(e.at) + ').');
      }
      if (!Array.isArray(e.items) || !e.items.length) throw new Error(where + ' needs at least one item in "items".');
      var items = e.items.map(function (it, k) {
        var w = where + ', item ' + (k + 1);
        if (!it || typeof it !== 'object') throw new Error(w + ' must be { "bar": name, "value": number }.');
        var bar = typeof it.bar === 'string' && bars.filter(function (b) { return sameName(b, it.bar); })[0];
        if (!bar) throw new Error(w + ': there is no bar named ' + JSON.stringify(it.bar) + ' in "bars".');
        if (typeof it.value !== 'number' || !isFinite(it.value)) throw new Error(w + ': "value" must be a number.');
        return { bar: bar, value: it.value };
      });
      return { label: e.label.trim(), at: at, items: items };
    });
    return { bars: bars, entries: out };
  }

  window.BarWheelFormat = { toText: toText, fromText: fromText, sameName: sameName };
})();
