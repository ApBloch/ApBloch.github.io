/* Data for the Bar Wheel. The page only touches data through this object, so a
   shared backend can replace the local one later.
   bars:    {id, name, at}
   entries: {id, label, at, items: [{bar, value}]} */
(function () {
  'use strict';
  var KEY = 'bar-wheel:local';
  var listeners = [];

  function newId() {
    var b = crypto.getRandomValues(new Uint8Array(10));
    return Array.from(b, function (x) { return x.toString(16).padStart(2, '0'); }).join('');
  }

  function read() {
    var raw = localStorage.getItem(KEY);
    if (!raw) return { bars: [], entries: [] };
    try {
      var d = JSON.parse(raw);
      if (Array.isArray(d.bars) && Array.isArray(d.entries)) return d;
    } catch (e) { /* unreadable: handled below */ }
    localStorage.setItem(KEY + ':unreadable', raw); // keep a copy, never discard
    return { bars: [], entries: [] };
  }

  function notify() {
    var d = read();
    listeners.forEach(function (f) { f(d); });
  }

  // Re-reads first so another tab's change is not overwritten.
  function change(fn) {
    var d = read();
    fn(d);
    localStorage.setItem(KEY, JSON.stringify(d));
    notify();
  }

  window.addEventListener('storage', function (e) {
    if (e.key === KEY || e.key === null) notify();
  });

  window.BarWheelStore = {
    subscribe: function (f) { listeners.push(f); f(read()); },
    addBar: function (name) {
      var id = newId();
      change(function (d) { d.bars.push({ id: id, name: name, at: Date.now() }); });
      return id;
    },
    renameBar: function (id, name) {
      change(function (d) {
        d.bars.forEach(function (b) { if (b.id === id) b.name = name; });
      });
    },
    clear: function () {
      change(function (d) { d.bars = []; d.entries = []; });
    },
    // Replaces everything with parsed text from BarWheelFormat.fromText.
    load: function (parsed) {
      var ids = {}, now = Date.now();
      change(function (d) {
        d.bars = parsed.bars.map(function (name) {
          ids[name] = newId();
          return { id: ids[name], name: name, at: now };
        });
        d.entries = parsed.entries.map(function (e) {
          return { id: newId(), label: e.label, at: e.at,
            items: e.items.map(function (it) { return { bar: ids[it.bar], value: it.value }; }) };
        });
      });
    },
    updateEntry: function (id, label, items) {
      change(function (d) {
        d.entries.forEach(function (e) { if (e.id === id) { e.label = label; e.items = items; } });
      });
    },
    addEntry: function (label, items) {
      change(function (d) {
        d.entries.push({ id: newId(), label: label, at: Date.now(), items: items });
      });
    }
  };
})();
