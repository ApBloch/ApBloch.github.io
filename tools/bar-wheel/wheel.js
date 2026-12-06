(function () {
  'use strict';
  var store = window.BarWheelStore;
  var SVG = 'http://www.w3.org/2000/svg';
  var $ = function (id) { return document.getElementById(id); };
  var wheel = $('wheel'), tip = $('tip');
  var data = { bars: [], entries: [] };
  var selected = null;
  var editing = null;   // id of the entry loaded into the form, if any

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function svg(tag, attrs, parent) {
    var e = document.createElementNS(SVG, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function clean(n) { return Number(n.toPrecision(12)); }
  function fmt(n) {
    n = clean(n);
    if (Math.abs(n) >= 1e9) return n.toPrecision(4);
    return n.toLocaleString(undefined, { maximumFractionDigits: 4 });
  }
  function signed(n) { return (n > 0 ? '+' : '') + fmt(n); }
  function when(t) {
    return new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
  function short(s, max) { return s.length > max ? s.slice(0, max - 1) + '…' : s; }
  function showError(id, msg) { $(id).textContent = msg || ''; $(id).hidden = !msg; }
  function save(fn, errId) {
    try { fn(); return true; }
    catch (e) { showError(errId, 'Could not save: this browser is blocking storage or it is full.'); return false; }
  }

  /* ---- Entry colors ---- */
  // The code-block token colors. Pseudo-random but fixed by each entry's time, so
  // reloads, edits and imports agree, and an entry never matches the one before it.
  var PALETTE = ['#56a3c4', 'var(--gold)', 'var(--iris)', 'var(--rose)', 'var(--foam)'];
  var colors = {};
  function pickColors() {
    var last = 0;
    colors = {};
    data.entries.forEach(function (entry, i) {
      var h = 2166136261;
      var key = String(entry.at);
      for (var k = 0; k < key.length; k++) h = Math.imul(h ^ key.charCodeAt(k), 16777619) >>> 0;
      last = i ? (last + 1 + h % (PALETTE.length - 1)) % PALETTE.length : h % PALETTE.length;
      colors[entry.id] = PALETTE[last];
    });
  }

  /* ---- Totals ---- */
  // Stacks a bar's values in order. A negative removes from the outermost chunk
  // inward; whatever it cannot remove is owed before new chunks appear.
  function summarize(barId) {
    var total = 0, debt = 0, chunks = [], parts = [];
    data.entries.forEach(function (entry) {
      entry.items.forEach(function (it) {
        if (it.bar !== barId) return;
        total = clean(total + it.value);
        parts.push({ entry: entry, value: it.value });
        var left = Math.abs(it.value), take;
        if (it.value < 0) {
          while (left > 0 && chunks.length) {
            var last = chunks[chunks.length - 1];
            take = Math.min(left, last.size);
            last.size = clean(last.size - take);
            left = clean(left - take);
            if (last.size <= 0) chunks.pop();
          }
          debt = clean(debt + left);
        } else {
          take = Math.min(left, debt);
          debt = clean(debt - take);
          left = clean(left - take);
          if (left > 0) chunks.push({ entry: entry, value: it.value, size: left });
        }
      });
    });
    return { total: total, chunks: chunks, parts: parts };
  }

  /* ---- Tooltip ---- */
  var tipOwner = null;
  function showTip(node, lines, x, y) {
    var color = node.style.getPropertyValue('--entry');
    tip.style.setProperty('--entry', color);
    tip.classList.toggle('has-entry', !!color);
    tipOwner = node;
    tip.replaceChildren();
    lines.forEach(function (l, i) { tip.appendChild(el(i ? 'div' : 'strong', '', l)); });
    tip.hidden = false;
    var w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(8, Math.min(x + 14, innerWidth - w - 8)) + 'px';
    tip.style.top = Math.max(8, y + 14 + h > innerHeight - 8 ? y - h - 14 : y + 14) + 'px';
  }
  function hideTip() { tip.hidden = true; tipOwner = null; }
  function bindTip(node, lines) {
    node.setAttribute('tabindex', '0');
    node.setAttribute('role', 'img');
    node.setAttribute('aria-label', lines.join(', '));
    node.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse') showTip(node, lines, e.clientX, e.clientY); });
    node.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hideTip(); });
    node.addEventListener('click', function (e) { e.stopPropagation(); showTip(node, lines, e.clientX, e.clientY); });
    node.addEventListener('focus', function () {
      var r = node.getBoundingClientRect();
      showTip(node, lines, r.left + r.width / 2, r.top + r.height / 2);
    });
    node.addEventListener('blur', function () { if (tipOwner === node) hideTip(); });
  }
  document.addEventListener('click', hideTip);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hideTip(); });
  window.addEventListener('scroll', hideTip, true);

  /* ---- Wheel ---- */
  function wedge(a0, a1, r0, r1, gap) {
    function p(r, a) { return (r * Math.sin(a)).toFixed(2) + ' ' + (-r * Math.cos(a)).toFixed(2); }
    var i = gap / 2 / r0, o = gap / 2 / r1;
    function big(d) { return a1 - a0 - 2 * d > Math.PI ? 1 : 0; }
    return 'M' + p(r0, a0 + i) + 'L' + p(r1, a0 + o) +
      'A' + r1 + ' ' + r1 + ' 0 ' + big(o) + ' 1 ' + p(r1, a1 - o) +
      'L' + p(r0, a1 - i) +
      'A' + r0 + ' ' + r0 + ' 0 ' + big(i) + ' 0 ' + p(r0, a0 + i) + 'Z';
  }

  function drawWheel() {
    hideTip();
    wheel.replaceChildren();
    var n = data.bars.length;
    if (!n) { wheel.appendChild(el('p', 'bw-empty', 'Add a bar above to start the wheel.')); return; }

    var W = wheel.clientWidth || 600, narrow = W < 520;
    var R1 = Math.max(60, Math.min(W / 2 - (narrow ? 78 : 130), 270));
    // Beside the Explorer the page scrolls inside a pane: keep the whole wheel in view.
    var view = wheel.closest('.pane__body');
    if (matchMedia('(min-width: 52rem)').matches) R1 = Math.min(R1, Math.max(120, (view.clientHeight - 245) / 2));
    var R0 = R1 * 0.24, H = 2 * R1 + 84, step = 2 * Math.PI / n;
    var root = svg('svg', { viewBox: [-W / 2, -H / 2, W, H].join(' '), width: W, height: H, role: 'group', 'aria-label': 'Bar wheel' }, wheel);
    var at = function (v) { return R0 + (R1 - R0) * v / 100; };

    data.bars.forEach(function (bar, i) {
      var a0 = i * step - (n > 1 ? step / 2 : 0), a1 = a0 + step, mid = (a0 + a1) / 2;
      if (n === 1) mid = 0;
      var s = summarize(bar.id);
      var all = [bar.name + ': ' + fmt(s.total) + ' of 100'];
      var recent = s.parts.slice(-10).reverse();
      recent.forEach(function (p) { all.push(signed(p.value) + '  ' + p.entry.label); });
      if (s.parts.length > 10) all.push('and ' + (s.parts.length - 10) + ' earlier');

      bindTip(svg('path', { d: wedge(a0, a1, R0, R1, 4), class: 'bw-track' }, root), all);

      var sum = s.chunks.reduce(function (t, c) { return t + c.size; }, 0);
      var scale = sum > 100 ? 100 / sum : 1, pos = 0;
      s.chunks.forEach(function (c) {
        var from = at(pos * scale), to = at((pos + c.size) * scale);
        pos += c.size;
        var inset = pos > c.size ? Math.min(2, (to - from) * 0.3) : 0; // gap between chunks
        var lines = [c.entry.label, signed(c.value) + ' to ' + bar.name];
        if (c.size < c.value) lines.push(fmt(c.size) + ' left after negative entries');
        lines.push(when(c.entry.at), bar.name + ' total: ' + fmt(s.total));
        var path = svg('path', { d: wedge(a0, a1, from + inset, to, 4), class: 'bw-chunk' }, root);
        path.style.setProperty('--entry', colors[c.entry.id]);
        if (selected) path.classList.add(selected === c.entry.id ? 'is-on' : 'is-off');
        bindTip(path, lines);
      });
      if (sum > 100) svg('path', { class: 'bw-hundred', d: tickArc(a0, a1, at(100 * scale)) }, root);

      if (n > 30) return; // too many to label; the Bars list has every name
      var lx = (R1 + 12) * Math.sin(mid), ly = -(R1 + 12) * Math.cos(mid);
      var side = Math.sin(mid), anchor = Math.abs(side) < 0.2 ? 'middle' : side > 0 ? 'start' : 'end';
      var one = n > 14;
      var max = one ? (narrow ? 6 : 10) : anchor === 'middle' ? 16 : narrow ? 8 : 14;
      var t = svg('text', { x: lx, y: ly, 'text-anchor': anchor, class: 'bw-label' }, root);
      if (one) {
        t.setAttribute('dy', '0.35em');
        t.textContent = short(bar.name, max) + ' ' + fmt(s.total);
      } else {
        var up = Math.cos(mid);
        svg('tspan', { x: lx, dy: up > 0.8 ? '-1.1em' : up < -0.8 ? '0.9em' : '-0.2em' }, t).textContent = short(bar.name, max);
        svg('tspan', { x: lx, dy: '1.2em', class: 'bw-value' }, t).textContent = fmt(s.total);
      }
    });

    [25, 50, 75, 100].forEach(function (v) { svg('circle', { r: at(v), class: 'bw-ring' }, root); });
    svg('circle', { r: R0 - 3, class: 'bw-hub' }, root);
  }
  function tickArc(a0, a1, r) {
    var g = 2 / r, big = a1 - a0 - 2 * g > Math.PI ? 1 : 0;
    function p(a) { return r * Math.sin(a) + ' ' + -r * Math.cos(a); }
    return 'M' + p(a0 + g) + 'A' + r + ' ' + r + ' 0 ' + big + ' 1 ' + p(a1 - g);
  }

  /* ---- Entry form ---- */
  function fillSelect(sel) {
    var keep = sel.value;
    sel.replaceChildren(new Option('Pick a bar', ''));
    data.bars.forEach(function (b) { sel.add(new Option(b.name, b.id)); });
    sel.value = data.bars.some(function (b) { return b.id === keep; }) ? keep : '';
  }
  function addRow() {
    var row = el('div', 'bw-row'), sel = el('select'), num = el('input');
    sel.setAttribute('aria-label', 'Bar');
    num.type = 'text'; num.inputMode = 'text'; num.placeholder = 'Value';
    num.setAttribute('aria-label', 'Value');
    num.autocomplete = 'off';
    fillSelect(sel);
    var rm = el('button', '', '×');
    rm.type = 'button';
    rm.setAttribute('aria-label', 'Remove this row');
    rm.addEventListener('click', function () { row.remove(); });
    row.append(sel, num, rm);
    $('rows').appendChild(row);
    return sel;
  }
  $('add-row').addEventListener('click', function () { addRow().focus(); });
  $('entry-form').addEventListener('submit', function (e) {
    e.preventDefault();
    showError('entry-error');
    var label = $('entry-label').value.trim(), items = [], bad = '';
    var rows = Array.from($('rows').children);
    if (!data.bars.length) bad = 'Add a bar first, at the top of the page.';
    else if (!label) bad = 'Enter a label.';
    else if (!rows.length) bad = 'Add at least one bar with +.';
    else rows.forEach(function (r) {
      var bar = r.querySelector('select').value, raw = r.querySelector('input').value.trim();
      var value = Number(raw);
      if (!bar) bad = bad || 'Pick a bar in every row.';
      else if (!raw || !isFinite(value)) bad = bad || 'Enter a number in every row.';
      else items.push({ bar: bar, value: value });
    });
    if (bad) { showError('entry-error', bad); return; }
    var id = editing;
    if (!save(function () {
      if (id) store.updateEntry(id, label, items);
      else store.addEntry(label, items);
    }, 'entry-error')) return;
    stopEdit();
    $('entry-label').focus();
  });

  /* ---- Editing an old entry ---- */
  // The form doubles as the editor: an entry is loaded into it and Save
  // replaces its label and rows. Its time and place in the order stay.
  function startEdit(entry) {
    editing = entry.id;
    selected = entry.id;
    showError('entry-error');
    $('entry-label').value = entry.label;
    $('rows').replaceChildren();
    entry.items.forEach(function (it) {
      var sel = addRow();
      sel.value = it.bar;
      sel.parentNode.querySelector('input').value = String(it.value);
    });
    $('entry-title').textContent = 'Edit entry';
    $('entry-submit').textContent = 'Save';
    $('cancel-edit').hidden = false;
    $('edit-note').textContent = 'Editing the entry from ' + when(entry.at) + '.';
    $('edit-note').hidden = false;
    drawWheel();
    drawHistory();
    $('entry-pane').scrollIntoView({ block: 'nearest' });
    $('entry-label').focus();
  }
  function stopEdit() {
    var was = editing;
    editing = null;
    $('entry-label').value = '';
    $('rows').replaceChildren();
    addRow();
    showError('entry-error');
    $('entry-title').textContent = 'New entry';
    $('entry-submit').textContent = 'Submit';
    $('cancel-edit').hidden = true;
    $('edit-note').hidden = true;
    return was;
  }
  $('cancel-edit').addEventListener('click', function () {
    var id = stopEdit();
    drawHistory();
    var back = document.querySelector('[data-edit="' + id + '"]');
    (back || $('entry-label')).focus();
  });

  /* ---- Bars ---- */
  function nameTaken(name, exceptId) {
    return data.bars.some(function (b) { return b.id !== exceptId && window.BarWheelFormat.sameName(b.name, name); });
  }
  $('bar-form').addEventListener('submit', function (e) {
    e.preventDefault();
    showError('bar-error');
    var name = $('bar-name').value.trim();
    if (!name) { showError('bar-error', 'Enter a name.'); return; }
    if (nameTaken(name)) { showError('bar-error', 'There is already a bar named "' + name + '".'); return; }
    if (save(function () { store.addBar(name); }, 'bar-error')) $('bar-name').value = '';
  });
  function drawBars() {
    var list = $('bars');
    // Keep existing rows, so typing in a name is never interrupted.
    data.bars.forEach(function (b, i) {
      var li = list.children[i];
      if (!li) {
        li = el('li', 'bw-inline');
        var input = el('input');
        input.type = 'text'; input.maxLength = 40;
        input.setAttribute('aria-label', 'Bar name');
        input.addEventListener('change', function () {
          var bar = data.bars.find(function (x) { return x.id === li.dataset.id; });
          var name = input.value.trim();
          if (!name) { input.value = bar.name; return; }
          if (nameTaken(name, bar.id)) {
            showError('bar-error', 'There is already a bar named "' + name + '".');
            input.value = bar.name;
            return;
          }
          showError('bar-error');
          if (name !== bar.name) save(function () { store.renameBar(bar.id, name); }, 'bar-error');
        });
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') input.blur(); });
        li.append(input, el('span', 'bw-total'));
        list.appendChild(li);
      }
      li.dataset.id = b.id;
      var box = li.firstChild;
      if (document.activeElement !== box) box.value = b.name;
      li.lastChild.textContent = fmt(summarize(b.id).total) + ' / 100';
    });
    $('clear').disabled = !data.bars.length;
    $('bars-pane').hidden = !data.bars.length;
    while (list.children.length > data.bars.length) list.lastChild.remove();
  }

  /* ---- History ---- */
  function drawHistory() {
    var list = $('history'), names = {};
    data.bars.forEach(function (b) { names[b.id] = b.name; });
    list.replaceChildren();
    if (!data.entries.length) list.appendChild(el('li', 'bw-empty', 'No entries yet.'));
    data.entries.slice().reverse().forEach(function (entry) {
      var li = el('li'), btn = el('button', 'bw-entry');
      btn.type = 'button';
      btn.title = 'Click to highlight, double-click to edit';
      if (editing === entry.id) btn.classList.add('is-editing');
      btn.style.setProperty('--entry', colors[entry.id]);
      btn.setAttribute('aria-pressed', String(selected === entry.id));
      var top = el('span', 'bw-entry__top');
      top.append(el('strong', '', entry.label), el('time', '', when(entry.at)));
      btn.appendChild(top);
      entry.items.forEach(function (it) {
        var line = el('span', 'bw-entry__item');
        line.append(el('span', '', names[it.bar] || '(unknown bar)'), el('span', '', signed(it.value)));
        btn.appendChild(line);
      });
      btn.addEventListener('click', function () {
        selected = selected === entry.id ? null : entry.id;
        Array.from(list.querySelectorAll('.bw-entry')).forEach(function (b) {
          b.setAttribute('aria-pressed', String(b === btn && selected !== null));
        });
        Array.from(list.querySelectorAll('.bw-entry-edit')).forEach(function (b) {
          b.hidden = b.dataset.edit !== selected;
        });
        drawWheel();
      });
      li.appendChild(btn);
      btn.addEventListener('dblclick', function () { startEdit(entry); });
      var edit = el('button', 'bw-entry-edit', editing === entry.id ? 'Editing' : 'Edit');
      edit.type = 'button';
      edit.dataset.edit = entry.id;
      edit.hidden = selected !== entry.id;
      edit.disabled = editing === entry.id;
      edit.setAttribute('aria-label', 'Edit entry ' + entry.label);
      edit.addEventListener('click', function () { startEdit(entry); });
      li.appendChild(edit);
      list.appendChild(li);
    });
  }

  /* ---- Clear ---- */
  function askClear(on) {
    $('clear-ask').hidden = !on;
    $('clear').hidden = on;
    $(on ? 'clear-no' : 'clear').focus();
  }
  $('clear').addEventListener('click', function () { askClear(true); });
  $('clear-no').addEventListener('click', function () { askClear(false); });
  $('clear-yes').addEventListener('click', function () {
    selected = null;
    if (!save(function () { store.clear(); }, 'store-error')) return;
    $('entry-form').reset();
    $('rows').replaceChildren();
    addRow();
    ['entry-error', 'bar-error', 'store-error'].forEach(function (id) { showError(id); });
    askClear(false);
    $('bar-name').focus();
  });

  /* ---- Export and Import ---- */
  var fmt2 = window.BarWheelFormat, panel = null;
  function openPanel(which) {
    panel = panel === which ? null : which;   // the same button again closes it
    $('data-pane').hidden = !panel;
    $('export-box').hidden = panel !== 'export';
    $('import-box').hidden = panel !== 'import';
    $('data-title').textContent = panel === 'import' ? 'Import' : 'Export';
    $('open-export').setAttribute('aria-expanded', String(panel === 'export'));
    $('open-import').setAttribute('aria-expanded', String(panel === 'import'));
    $('copy-status').textContent = '';
    askLoad(null);
    showError('import-error');
    if (panel === 'export') { drawExport(); $('export-text').focus(); }
    if (panel === 'import') $('import-text').focus();
  }
  function drawExport() {
    if (panel === 'export') $('export-text').value = fmt2.toText(data);
  }
  $('open-export').addEventListener('click', function () { openPanel('export'); });
  $('open-import').addEventListener('click', function () { openPanel('import'); });
  Array.from(document.querySelectorAll('.data-close')).forEach(function (b) {
    b.addEventListener('click', function () { var was = panel; openPanel(panel); $(was === 'import' ? 'open-import' : 'open-export').focus(); });
  });

  $('copy').addEventListener('click', function () {
    var box = $('export-text'), done = function (ok) {
      $('copy-status').textContent = ok ? 'Copied.' : 'Could not copy. Select the text and copy it yourself.';
    };
    function fallback() {
      box.focus(); box.select();
      try { done(document.execCommand('copy')); } catch (e) { done(false); }
    }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(box.value).then(function () { done(true); }, fallback);
    else fallback();
  });

  function count(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }
  var pending = null;
  function askLoad(parsed) {
    pending = parsed;
    $('load-ask').hidden = !parsed;
    $('import-actions').hidden = !!parsed;
    if (parsed) {
      $('load-ask-text').textContent = 'Replace the current ' + count(data.bars.length, 'bar') + ' and ' + count(data.entries.length, 'entry', 'entries') +
        ' with ' + count(parsed.bars.length, 'bar') + ' and ' + count(parsed.entries.length, 'entry', 'entries') + '?';
      $('load-no').focus();
    }
  }
  function load(parsed) {
    if (!save(function () { store.load(parsed); }, 'import-error')) return;
    selected = null;
    $('import-text').value = '';
    $('rows').replaceChildren();
    addRow();
    openPanel(null);
    $('open-import').focus();
  }
  $('load').addEventListener('click', function () {
    showError('import-error');
    var parsed;
    try { parsed = fmt2.fromText($('import-text').value); }
    catch (e) { showError('import-error', e.message); return; }
    if (data.bars.length || data.entries.length) askLoad(parsed);
    else load(parsed);
  });
  $('load-yes').addEventListener('click', function () { load(pending); });
  $('load-no').addEventListener('click', function () { askLoad(null); $('load').focus(); });
  $('import-text').addEventListener('input', function () { askLoad(null); showError('import-error'); });

  /* ---- Start ---- */
  addRow();
  try {
    store.subscribe(function (d) {
      data = d;
      if (editing && !d.entries.some(function (e) { return e.id === editing; })) stopEdit();
      pickColors();
      Array.from(document.querySelectorAll('#rows select')).forEach(fillSelect);
      drawWheel(); drawBars(); drawHistory(); drawExport();
    });
  } catch (e) {
    showError('store-error', 'This browser is blocking storage, so nothing can be saved here.');
    drawWheel(); drawHistory();
  }
  window.addEventListener('resize', drawWheel);
  var lastW = 0;
  new ResizeObserver(function () {
    if (wheel.clientWidth !== lastW) { lastW = wheel.clientWidth; drawWheel(); }
  }).observe(wheel);
})();
