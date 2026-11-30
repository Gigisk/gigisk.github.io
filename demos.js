/*
 * Interactive demos for Giorgi Tchintcharauli's portfolio and the TradeTrack page.
 * Everything runs in the browser on made-up data. No real accounts, signals or results.
 *
 * Mount a demo with <div data-demo="drawdown|router|race|noise"></div>.
 * Colors come from CSS custom properties the host page defines:
 *   --dm-ink --dm-muted --dm-line --dm-surface --dm-surface-2 --dm-accent --dm-good --dm-bad --dm-warn --dm-mono
 */
(function () {
  "use strict";

  var REDUCE = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var redrawers = [];

  // ---------- helpers ----------
  function tok(name) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || "#888888";
  }
  function money(x, opts) {
    opts = opts || {};
    var sign = x < 0 ? "−" : opts.plus && x > 0 ? "+" : "";
    var v = Math.abs(x);
    var s = opts.cents ? v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : Math.round(v).toLocaleString("en-US");
    return sign + "$" + s;
  }
  function pct(x, d) { return (x * 100).toFixed(d == null ? 1 : d) + "%"; }
  function h(tag, attrs, children) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === "class") e.className = attrs[k];
      else if (k === "text") e.textContent = attrs[k];
      else if (k === "html") e.innerHTML = attrs[k];
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    }
    (children || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  // mulberry32: a small seeded generator, so every visitor sees the same "random" data
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function canvas2d(cv) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = cv.clientWidth || 600, hgt = cv.clientHeight || 260;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(hgt * dpr);
    var ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hgt);
    return { ctx: ctx, w: w, h: hgt };
  }
  function niceStep(range, target) {
    var raw = range / Math.max(1, target);
    var p = Math.pow(10, Math.floor(Math.log10(raw)));
    var m = raw / p;
    return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
  }
  function segmented(name, options, value, onChange) {
    var wrap = h("div", { class: "dm-seg", role: "group", "aria-label": name });
    options.forEach(function (o) {
      var b = h("button", { type: "button", class: "dm-seg-btn", "aria-pressed": String(o.value === value), text: o.label });
      b.addEventListener("click", function () {
        wrap.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", "false"); });
        b.setAttribute("aria-pressed", "true");
        onChange(o.value);
      });
      wrap.appendChild(b);
    });
    return wrap;
  }
  function slider(id, label, min, max, step, value, fmt, onInput) {
    var out = h("output", { class: "dm-out", for: id, text: fmt(value) });
    var input = h("input", { type: "range", id: id, min: String(min), max: String(max), step: String(step), value: String(value) });
    input.addEventListener("input", function () { out.textContent = fmt(Number(input.value)); onInput(Number(input.value)); });
    return h("label", { class: "dm-field", for: id }, [h("span", { class: "dm-label" }, [label, out]), input]);
  }
  function redrawAll() { redrawers.forEach(function (f) { try { f(); } catch (e) { /* a demo that fails to redraw keeps its last frame */ } }); }
  var resizeTimer = null;
  window.addEventListener("resize", function () { clearTimeout(resizeTimer); resizeTimer = setTimeout(redrawAll, 120); });
  if (window.MutationObserver) new MutationObserver(redrawAll).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  if (window.matchMedia) {
    var mq = window.matchMedia("(prefers-color-scheme: dark)");
    if (mq.addEventListener) mq.addEventListener("change", redrawAll);
  }

  // ---------- 1. Drawdown lab: one trade, two drawdown rules ----------
  function drawdownDemo(root) {
    var START = 50000, DD = 2000, LOCK = START + 100, PT = 2, DLL = 1000; // MNQ = $2 a point; a soft $1,000 daily loss limit
    var SCEN = {
      reversal: { label: "Runs to +95, then reverses to the stop", seed: 11, trades: [[[0, 0], [6, -10], [20, 44], [33, 95], [40, 80], [52, 28], [64, -22], [76, -75]]] },
      dip: { label: "Dips to −45, then reaches the target", seed: 23, trades: [[[0, 0], [10, -45], [22, -14], [40, 56], [50, 36], [66, 100]]] },
      two: { label: "A win, then a give-back on the next trade", seed: 37, trades: [[[0, 0], [10, 30], [18, 12], [30, 100]], [[0, 0], [12, 58], [20, 90], [30, 48], [44, -20], [54, -75]]] }
    };
    var state = { mode: "intraday", scen: "reversal", size: 6, dll: true };

    function buildPath(sc) {
      var r = rng(sc.seed), steps = [];
      sc.trades.forEach(function (kp, ti) {
        if (ti > 0) for (var g = 0; g < 8; g++) steps.push({ open: null, trade: null });
        var last = kp[kp.length - 1][0];
        var kmin = Math.min.apply(null, kp.map(function (k) { return k[1]; })), kmax = Math.max.apply(null, kp.map(function (k) { return k[1]; }));
        for (var s = 0; s <= last; s++) {
          var j = 0;
          while (j < kp.length - 1 && kp[j + 1][0] < s) j++;
          var a = kp[j], b = kp[Math.min(j + 1, kp.length - 1)];
          var t = b[0] === a[0] ? 0 : (s - a[0]) / (b[0] - a[0]);
          var v = a[1] + (b[1] - a[1]) * t;
          var isKey = kp.some(function (k) { return k[0] === s; });
          if (!isKey) v += (r() - 0.5) * 7;
          // noise never takes the path past its own named high or low, or onto the target / stop before the last step
          if (s < last) v = Math.max(Math.max(-74.5, kmin), Math.min(Math.min(99.5, kmax), v));
          steps.push({ open: Math.round(v * 4) / 4, trade: ti, end: s === last });
        }
      });
      return steps;
    }
    // dll: a soft daily loss limit. Reaching it closes the open trade at market and pauses the account for the day;
    // the account is not closed (unless the trailing floor is reached first)
    function run(path, n, mode, dll) {
      var bal = START, floor = START - DD, hwm = START, series = [], blown = null, paused = null, minRoom = Infinity;
      var dllLevel = dll ? START - DLL : -Infinity;
      for (var i = 0; i < path.length; i++) {
        var p = path[i];
        var eq = bal + (p.open == null ? 0 : p.open * PT * n);
        if (mode === "intraday") {
          if (eq > hwm) hwm = eq;
          floor = Math.max(floor, Math.min(hwm - DD, LOCK));
        }
        series.push({ eq: eq, floor: floor, hwm: hwm });
        minRoom = Math.min(minRoom, eq - floor);
        if (eq <= floor) { blown = { i: i, eq: eq, floor: floor, open: p.open }; break; }
        // the limit closes the trade at the limit (the path moves in steps, so pin it there rather than overshoot)
        if (eq <= dllLevel) {
          series[series.length - 1].eq = dllLevel;
          paused = { i: i, eq: dllLevel, open: Math.round((-DLL / (PT * n)) * 4) / 4 };
          bal = dllLevel;
          break;
        }
        if (p.end) bal += p.open * PT * n;
      }
      var closeFloor = floor;
      if (!blown && mode === "eod") closeFloor = Math.max(floor, Math.min(bal - DD, LOCK));
      return { series: series, blown: blown, paused: paused, bal: bal, closeFloor: closeFloor, minRoom: minRoom, len: path.length };
    }
    function maxSurvive(path, mode) {
      var best = 0;
      for (var n = 1; n <= 60; n++) { if (run(path, n, mode, state.dll).blown) break; best = n; }
      return best;
    }

    var cv = h("canvas", { class: "dm-canvas", role: "img", "aria-label": "Account equity and drawdown floor during the trade" });
    var status = h("div", { class: "dm-status" });
    var facts = h("dl", { class: "dm-facts" });
    var sel = h("select", { id: "dm-dd-scen", class: "dm-select" });
    Object.keys(SCEN).forEach(function (k) { sel.appendChild(h("option", { value: k, text: SCEN[k].label })); });
    sel.value = state.scen;
    sel.addEventListener("change", function () { state.scen = sel.value; update(); });

    var controls = h("div", { class: "dm-controls" }, [
      segmented("Drawdown rule", [{ label: "Intraday trail", value: "intraday" }, { label: "End-of-day trail", value: "eod" }], state.mode, function (v) { state.mode = v; update(); }),
      h("label", { class: "dm-field is-wide", for: "dm-dd-scen" }, [h("span", { class: "dm-label", text: "Price path" }), sel]),
      slider("dm-dd-size", "Size", 1, 12, 1, state.size, function (v) { return v + " MNQ"; }, function (v) { state.size = v; update(); }),
      (function () {
        var cb = h("input", { type: "checkbox", id: "dm-dd-dll" });
        cb.checked = state.dll;
        cb.addEventListener("change", function () { state.dll = cb.checked; update(); });
        return h("label", { class: "dm-check", for: "dm-dd-dll" }, [cb, h("span", { text: "$1,000 daily loss limit (pauses the account for the day)" })]);
      })()
    ]);
    root.appendChild(controls);
    root.appendChild(h("div", { class: "dm-chart" }, [cv]));
    root.appendChild(h("div", { class: "dm-readout" }, [status, facts]));
    root.appendChild(h("p", { class: "dm-note", text: "50K evaluation, $2,000 trailing drawdown that stops trailing at $50,100, an optional $1,000 daily loss limit that pauses rather than closes, MNQ at $2 a point, fees left out. The rule logic mirrors TradeTrack's rules engine; the price paths are made up." }));

    var last = null;
    function update() {
      var path = buildPath(SCEN[state.scen]);
      var res = run(path, state.size, state.mode, state.dll);
      last = { path: path, res: res };
      var maxI = maxSurvive(path, "intraday"), maxE = maxSurvive(path, "eod");
      var pts = function (o) { return (o > 0 ? "+" : o < 0 ? "−" : "") + Math.abs(o) + " points"; };
      status.className = "dm-status " + (res.blown ? "is-bad" : res.paused ? "is-warn" : "is-good");
      status.textContent = res.blown
        ? "Account blown. Equity " + money(res.blown.eq) + " touched the floor " + money(res.blown.floor) + " with the trade at " + pts(res.blown.open) + "."
        : res.paused
          ? "Daily loss limit reached with the trade at about " + pts(res.paused.open) + ". The trade is closed at " + money(res.paused.eq - START) + " and the account is paused until tomorrow. It survives."
          : "Account survives. Closest it came to the floor: " + money(res.minRoom) + ".";
      facts.innerHTML = "";
      [["Balance after the path", res.blown ? "—" : money(res.bal)],
       ["Floor at the close", res.blown ? "account closed" : money(res.closeFloor)],
       ["Largest size that survives, intraday", maxI >= 60 ? "any size (daily limit)" : maxI + " MNQ"],
       ["Largest size that survives, end-of-day", maxE >= 60 ? "any size (daily limit)" : maxE + " MNQ"]].forEach(function (kv) {
        facts.appendChild(h("div", null, [h("dt", { text: kv[0] }), h("dd", { text: kv[1] })]));
      });
      draw();
    }
    function draw() {
      if (!last) return;
      var g = canvas2d(cv), ctx = g.ctx, W = g.w, H = g.h;
      var s = last.res.series, n = last.path.length;
      var padL = 64, padR = 12, padT = 14, padB = 26;
      var lo = Infinity, hi = -Infinity;
      s.forEach(function (p) { lo = Math.min(lo, p.eq, p.floor); hi = Math.max(hi, p.eq, p.hwm); });
      // the full path at this size, for the y range, so the scale doesn't jump when the account dies early
      lo = Math.min(lo, START - DD); hi = Math.max(hi, START + 200);
      var span = hi - lo, step = niceStep(span, 5);
      lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
      var X = function (i) { return padL + (i / Math.max(1, n - 1)) * (W - padL - padR); };
      var Y = function (v) { return padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB); };
      ctx.font = "11px " + (tok("--dm-mono") || "monospace");
      ctx.textAlign = "right"; ctx.textBaseline = "middle";
      for (var v = lo; v <= hi + 1e-6; v += step) {
        ctx.strokeStyle = tok("--dm-line"); ctx.lineWidth = 1; ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(padL, Math.round(Y(v)) + 0.5); ctx.lineTo(W - padR, Math.round(Y(v)) + 0.5); ctx.stroke();
        ctx.fillStyle = tok("--dm-muted"); ctx.fillText(money(v), padL - 8, Y(v));
      }
      // trade spans
      ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
      var t0 = null;
      last.path.forEach(function (p, i) {
        if (p.trade != null && (i === 0 || last.path[i - 1].trade !== p.trade)) t0 = i;
        if (p.trade != null && p.end) {
          ctx.fillStyle = tok("--dm-surface-2");
          ctx.fillRect(X(t0), padT, X(i) - X(t0), H - padT - padB);
          ctx.fillStyle = tok("--dm-muted");
          ctx.fillText("trade " + (p.trade + 1), X(t0) + 4, H - 8);
        }
      });
      // redraw grid lines faintly over the spans
      ctx.strokeStyle = tok("--dm-line");
      for (var v2 = lo; v2 <= hi + 1e-6; v2 += step) { ctx.beginPath(); ctx.moveTo(padL, Math.round(Y(v2)) + 0.5); ctx.lineTo(W - padR, Math.round(Y(v2)) + 0.5); ctx.stroke(); }
      function line(key, color, width, dash) {
        ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []);
        ctx.beginPath();
        s.forEach(function (p, i) { var x = X(i), y = Y(p[key]); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
        ctx.stroke(); ctx.setLineDash([]);
      }
      if (state.mode === "intraday") line("hwm", tok("--dm-muted"), 1, [3, 4]);
      if (state.dll) {
        ctx.strokeStyle = tok("--dm-warn"); ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(padL, Y(START - DLL)); ctx.lineTo(W - padR, Y(START - DLL)); ctx.stroke(); ctx.setLineDash([]);
      }
      line("floor", tok("--dm-bad"), 2);
      line("eq", tok("--dm-accent"), 2.25);
      var pz = last.res.paused;
      if (pz) {
        ctx.fillStyle = tok("--dm-warn");
        ctx.beginPath(); ctx.arc(X(pz.i), Y(pz.eq), 5, 0, Math.PI * 2); ctx.fill();
        ctx.font = "600 12px " + (tok("--dm-mono") || "monospace");
        ctx.textAlign = X(pz.i) > W - 120 ? "right" : "left";
        ctx.fillText("paused", X(pz.i) + (ctx.textAlign === "right" ? -9 : 9), Y(pz.eq) - 9);
      }
      var b = last.res.blown;
      if (b) {
        ctx.fillStyle = tok("--dm-bad");
        ctx.beginPath(); ctx.arc(X(b.i), Y(b.eq), 5, 0, Math.PI * 2); ctx.fill();
        ctx.font = "600 12px " + (tok("--dm-mono") || "monospace");
        ctx.textAlign = X(b.i) > W - 120 ? "right" : "left";
        ctx.fillText("blown", X(b.i) + (ctx.textAlign === "right" ? -9 : 9), Y(b.eq) - 9);
      }
      // legend
      ctx.font = "11px " + (tok("--dm-mono") || "monospace"); ctx.textAlign = "left";
      var lx = padL + 8, ly = padT + 12, items = [["equity", tok("--dm-accent")], ["drawdown floor", tok("--dm-bad")]];
      if (state.mode === "intraday") items.push(["high-water mark", tok("--dm-muted")]);
      if (state.dll) items.push(["daily loss limit", tok("--dm-warn")]);
      items.forEach(function (it) {
        ctx.fillStyle = it[1]; ctx.fillRect(lx, ly - 4, 14, 3);
        ctx.fillStyle = tok("--dm-ink"); ctx.fillText(it[0], lx + 19, ly);
        lx += ctx.measureText(it[0]).width + 38;
      });
    }
    redrawers.push(draw);
    update();
  }

  // ---------- 2. Signal router: one signal, nine accounts ----------
  function routerDemo(root) {
    var STOP_PTS = 60, PT = 2;
    function fresh() {
      return [
        { id: "A1", prog: "Program A", phase: "evaluation" },
        { id: "A2", prog: "Program A", phase: "evaluation", pos: "long", posNote: "long from an earlier signal" },
        { id: "A3", prog: "Program A", phase: "funded", locked: true },
        { id: "B1", prog: "Program B", phase: "evaluation" },
        { id: "B2", prog: "Program B", phase: "evaluation", down: true },
        { id: "B3", prog: "Program B", phase: "funded", room: 450 },
        { id: "C1", prog: "Program C", phase: "evaluation" },
        { id: "C2", prog: "Program C", phase: "evaluation", off: true },
        { id: "C3", prog: "Program C", phase: "funded" }
      ];
    }
    var accounts = fresh(), pointers = {}, orderNo = 4100, timers = [];
    var state = { side: "long", per: 2, mode: "live" };
    var list = h("div", { class: "dm-router", role: "list" });
    var summary = h("p", { class: "dm-summary", "aria-live": "polite" });

    function baseSize(a) { return a.phase === "funded" ? 10 : 6; }
    function stateText(a) {
      if (a.off) return "switched off by the user";
      if (a.down) return "broker not answering";
      if (a.locked) return "today's payout target reached";
      if (a.pos) return a.pos === "long" ? "in a long position" : "in a short position";
      if (a.room != null) return "flat · " + money(a.room) + " left of today's loss limit";
      return "flat";
    }
    function renderRows(decisions) {
      list.innerHTML = "";
      accounts.forEach(function (a) {
        var d = decisions ? decisions[a.id] : null;
        var chip = d ? h("span", { class: "dm-chip " + (d.placed ? "is-good" : "is-muted"), text: d.placed ? (d.shadow ? "logged · " : "order · ") + d.size + " MNQ" : "skipped" }) : h("span", { class: "dm-chip is-idle", text: "waiting" });
        var row = h("div", { class: "dm-row" + (d && d.placed ? " is-placed" : ""), role: "listitem" }, [
          h("div", { class: "dm-acct" }, [h("strong", { text: a.id }), h("span", { text: a.prog + " · " + a.phase })]),
          h("div", { class: "dm-state", text: stateText(a) }),
          h("div", { class: "dm-decision" }, [chip, h("span", { class: "dm-reason", text: d ? d.reason : "" })])
        ]);
        list.appendChild(row);
      });
    }
    function route() {
      timers.forEach(clearTimeout); timers = [];
      var side = state.side, opp = side === "long" ? "short" : "long";
      var decisions = {}, placed = 0;
      // the State column shows each account as the signal found it
      var before = {};
      accounts.forEach(function (a) { before[a.id] = stateText(a); });
      var blocker = accounts.find(function (a) { return a.pos === opp; });
      var progs = [];
      accounts.forEach(function (a) { if (progs.indexOf(a.prog) < 0) progs.push(a.prog); });
      progs.forEach(function (prog) {
        var mine = accounts.filter(function (a) { return a.prog === prog; });
        var start = pointers[prog] || 0, taken = 0;
        for (var k = 0; k < mine.length; k++) {
          var a = mine[(start + k) % mine.length];
          var why = null;
          if (blocker) why = a === blocker ? "holds the opposite position" : "opposite position open on " + blocker.id + " (hedging is not allowed)";
          else if (a.off) why = "switched off";
          else if (a.down) why = "no answer when reading the position, so no order";
          else if (a.pos) why = "already in a position";
          else if (a.locked) why = "stopped for the day: today's payout target is reached";
          else if (taken >= state.per) why = prog + " already took " + state.per + " account" + (state.per > 1 ? "s" : "");
          if (why) { decisions[a.id] = { placed: false, reason: why }; continue; }
          var size = baseSize(a), note = "";
          if (a.room != null) {
            var fit = Math.floor(a.room / (STOP_PTS * PT));
            if (fit < 1) { decisions[a.id] = { placed: false, reason: "today's loss limit has no room for one contract" }; continue; }
            if (fit < size) { note = " (cut from " + size + " to fit today's loss limit)"; size = fit; }
          }
          taken++; placed++;
          var shadow = state.mode === "shadow";
          decisions[a.id] = { placed: true, size: size, shadow: shadow, reason: shadow ? "shadow mode: routed and logged, nothing sent" + note : "market " + (side === "long" ? "buy" : "sell") + " with a bracket, #" + (++orderNo) + note };
          if (!shadow) a.pos = side;
          pointers[prog] = ((start + k) + 1) % mine.length;
        }
      });
      // reveal one row at a time
      renderRows({});
      var rows = list.querySelectorAll(".dm-row");
      rows.forEach(function (row, i) { row.querySelector(".dm-state").textContent = before[accounts[i].id]; });
      accounts.forEach(function (a, i) {
        var show = function () {
          var d = decisions[a.id];
          var row = rows[i];
          row.className = "dm-row" + (d.placed ? " is-placed" : "");
          var dec = row.querySelector(".dm-decision");
          dec.innerHTML = "";
          dec.appendChild(h("span", { class: "dm-chip " + (d.placed ? "is-good" : "is-muted"), text: d.placed ? (d.shadow ? "logged · " : "order · ") + d.size + " MNQ" : "skipped" }));
          dec.appendChild(h("span", { class: "dm-reason", text: d.reason }));
        };
        if (REDUCE) show(); else timers.push(setTimeout(show, 90 * i));
      });
      summary.textContent = (side === "long" ? "Buy" : "Sell") + " signal: placed on " + placed + " of " + accounts.length + " accounts" + (state.mode === "shadow" ? " (shadow mode, no orders sent)" : "") + ". Every skipped account has a reason.";
    }

    var sendBtn = h("button", { type: "button", class: "dm-btn", text: "Send signal" });
    sendBtn.addEventListener("click", route);
    var resetBtn = h("button", { type: "button", class: "dm-btn is-ghost", text: "Reset accounts" });
    resetBtn.addEventListener("click", function () { timers.forEach(clearTimeout); accounts = fresh(); pointers = {}; renderRows(null); summary.textContent = "Accounts reset. Send a signal to see where it goes."; });
    root.appendChild(h("div", { class: "dm-controls" }, [
      segmented("Signal", [{ label: "Buy", value: "long" }, { label: "Sell", value: "short" }], state.side, function (v) { state.side = v; }),
      segmented("Accounts per program", [{ label: "1 a program", value: 1 }, { label: "2 a program", value: 2 }, { label: "3 a program", value: 3 }], state.per, function (v) { state.per = v; }),
      segmented("Mode", [{ label: "Live", value: "live" }, { label: "Shadow", value: "shadow" }], state.mode, function (v) { state.mode = v; }),
      h("div", { class: "dm-actions" }, [sendBtn, resetBtn])
    ]));
    root.appendChild(h("div", { class: "dm-router-head", "aria-hidden": "true" }, [h("span", { text: "Account" }), h("span", { text: "State" }), h("span", { text: "Decision" })]));
    root.appendChild(list);
    root.appendChild(summary);
    root.appendChild(h("p", { class: "dm-note", text: "Made-up accounts and programs. Send a buy, then a sell: any open long blocks every sell, because opposite positions across your own accounts count as hedging. Sizes come from each account's rules (here 6 MNQ on evaluations, 10 on funded accounts, cut to fit a 60-point stop inside today's loss limit)." }));
    renderRows(null);
    route();
  }

  // ---------- 3. Evaluation race: a Monte Carlo of one evaluation ----------
  function raceDemo(root) {
    var START = 50000, DD = 2000, LOCK = START + 100, GOAL = 3000, DAYS = 21, PT = 2, FEE = 1.5;
    var state = { win: 0.48, tgt: 80, stop: 60, size: 5, per: 2 };
    function sim(n, runs, seed) {
      var r = rng(seed), pass = 0, blown = 0, time = 0, days = [];
      var win = state.tgt * PT * n - FEE * n, loss = -state.stop * PT * n - FEE * n;
      for (var k = 0; k < runs; k++) {
        var bal = START, floor = START - DD, done = false;
        for (var d = 1; d <= DAYS && !done; d++) {
          for (var t = 0; t < state.per; t++) {
            bal += r() < state.win ? win : loss;
            if (bal <= floor) { blown++; done = true; break; }
            if (bal >= START + GOAL) { pass++; days.push(d); done = true; break; }
          }
          if (!done) floor = Math.max(floor, Math.min(bal - DD, LOCK));
        }
        if (!done) time++;
      }
      days.sort(function (a, b) { return a - b; });
      return { pass: pass / runs, blown: blown / runs, time: time / runs, median: days.length ? days[Math.floor(days.length / 2)] : null };
    }
    var bar = h("div", { class: "dm-stack", role: "img" });
    var facts = h("dl", { class: "dm-facts" });
    var cv = h("canvas", { class: "dm-canvas is-short", role: "img", "aria-label": "Pass and blow-up rates by position size" });
    root.appendChild(h("div", { class: "dm-controls" }, [
      slider("dm-race-win", "Win rate", 0.35, 0.65, 0.01, state.win, function (v) { return pct(v, 0); }, function (v) { state.win = v; schedule(); }),
      slider("dm-race-tgt", "Take-profit", 30, 150, 5, state.tgt, function (v) { return v + " pts"; }, function (v) { state.tgt = v; schedule(); }),
      slider("dm-race-stop", "Stop", 20, 120, 5, state.stop, function (v) { return v + " pts"; }, function (v) { state.stop = v; schedule(); }),
      slider("dm-race-size", "Size", 1, 15, 1, state.size, function (v) { return v + " MNQ"; }, function (v) { state.size = v; schedule(); }),
      slider("dm-race-per", "Trades a day", 1, 4, 1, state.per, function (v) { return String(v); }, function (v) { state.per = v; schedule(); })
    ]));
    root.appendChild(bar);
    root.appendChild(facts);
    root.appendChild(h("div", { class: "dm-chart" }, [cv]));
    root.appendChild(h("p", { class: "dm-note", text: "4,000 simulated evaluations at your settings: $3,000 profit target, $2,000 end-of-day trailing drawdown, 21 trading days, $1.50 a contract in fees. The win rate is yours to choose; it is not a claim about any strategy. The chart reruns the race at every size from 1 to 15 MNQ." }));
    var curve = null, timer = null;
    function schedule() { clearTimeout(timer); timer = setTimeout(update, 60); }
    function update() {
      var res = sim(state.size, 4000, 7);
      bar.innerHTML = "";
      [["pass", res.pass, "is-good"], ["blown", res.blown, "is-bad"], ["out of time", res.time, "is-muted"]].forEach(function (x) {
        if (x[1] <= 0) return;
        bar.appendChild(h("span", { class: "dm-seg-fill " + x[2], style: "flex-grow:" + x[1], title: x[0] + " " + pct(x[1]) }, [h("span", { text: x[0] + " " + pct(x[1], 0) })]));
      });
      bar.setAttribute("aria-label", "Pass " + pct(res.pass) + ", blown " + pct(res.blown) + ", out of time " + pct(res.time));
      var be = state.stop / (state.tgt + state.stop);
      var edge = state.win * state.tgt - (1 - state.win) * state.stop - FEE / PT;
      facts.innerHTML = "";
      [["Pass", pct(res.pass)], ["Blown", pct(res.blown)], ["Typical days to pass", res.median ? res.median + " trading days" : "—"],
       ["Break-even win rate for this bracket", pct(be)], ["Edge per trade at your win rate", (edge >= 0 ? "+" : "−") + Math.abs(edge).toFixed(1) + " pts"]].forEach(function (kv) {
        facts.appendChild(h("div", null, [h("dt", { text: kv[0] }), h("dd", { text: kv[1] })]));
      });
      // the same random draws at every size, so the curve shows the effect of size and not luck
      curve = [];
      for (var n = 1; n <= 15; n++) curve.push(sim(n, 3000, 100));
      draw();
    }
    function draw() {
      if (!curve) return;
      var g = canvas2d(cv), ctx = g.ctx, W = g.w, H = g.h, padL = 40, padR = 12, padT = 12, padB = 24;
      var X = function (n) { return padL + ((n - 1) / 14) * (W - padL - padR); };
      var Y = function (p) { return padT + (1 - p) * (H - padT - padB); };
      ctx.font = "11px " + (tok("--dm-mono") || "monospace");
      ctx.textBaseline = "middle"; ctx.textAlign = "right";
      [0, 0.25, 0.5, 0.75, 1].forEach(function (p) {
        ctx.strokeStyle = tok("--dm-line"); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padL, Math.round(Y(p)) + 0.5); ctx.lineTo(W - padR, Math.round(Y(p)) + 0.5); ctx.stroke();
        ctx.fillStyle = tok("--dm-muted"); ctx.fillText(Math.round(p * 100) + "%", padL - 6, Y(p));
      });
      ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
      [1, 3, 5, 7, 9, 11, 13, 15].forEach(function (n) { ctx.fillStyle = tok("--dm-muted"); ctx.fillText(String(n), X(n), H - 6); });
      ctx.fillStyle = tok("--dm-surface-2");
      ctx.fillRect(X(state.size) - 1, padT, 2, H - padT - padB);
      [["pass", tok("--dm-good")], ["blown", tok("--dm-bad")]].forEach(function (s) {
        ctx.strokeStyle = s[1]; ctx.lineWidth = 2.25; ctx.beginPath();
        curve.forEach(function (c, i) { var x = X(i + 1), y = Y(c[s[0]]); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
        ctx.stroke();
        var c = curve[state.size - 1];
        ctx.fillStyle = s[1]; ctx.beginPath(); ctx.arc(X(state.size), Y(c[s[0]]), 4.5, 0, Math.PI * 2); ctx.fill();
      });
      ctx.textAlign = "left";
      var lx = padL + 8, ly = padT + 12;
      [["pass", tok("--dm-good")], ["blown", tok("--dm-bad")]].forEach(function (s) {
        ctx.fillStyle = s[1]; ctx.fillRect(lx, ly - 4, 14, 3);
        ctx.fillStyle = tok("--dm-ink"); ctx.fillText(s[0], lx + 19, ly);
        lx += ctx.measureText(s[0]).width + 36;
      });
      ctx.fillStyle = tok("--dm-muted");
      ctx.fillText("by size (MNQ) →", lx, ly);
    }
    redrawers.push(draw);
    update();
  }

  // ---------- 4. Noise or edge? Mining rules on data with no edge ----------
  function noiseDemo(root) {
    var N = 600, PERMS = 1000, MIN_N = 40;
    var FEAT = ["Morning session", "After a losing trade", "Above VWAP", "Large print at the level", "Trend day", "Monday", "Near a round number", "High-volume bar"];
    var seed = 2026;
    var table = h("div", { class: "dm-table-wrap" });
    var verdict = h("p", { class: "dm-status", "aria-live": "polite" });
    var facts = h("dl", { class: "dm-facts" });
    var cv = h("canvas", { class: "dm-canvas is-short", role: "img", "aria-label": "Best gap found in each of 1,000 shuffles, with the real best gap marked" });
    var btn = h("button", { type: "button", class: "dm-btn", text: "New data" });
    btn.addEventListener("click", function () { seed += 1; update(); });
    root.appendChild(h("div", { class: "dm-controls" }, [h("p", { class: "dm-lede", text: "600 trades, each a coin flip: +100 points 43% of the time, −75 otherwise, so the true edge is zero. Every trade also gets 8 random tags. The miner tests up to 44 rules (each tag, its opposite, every pair; a rule needs 40+ trades) and reports the best." }), h("div", { class: "dm-actions" }, [btn])]));
    root.appendChild(table);
    root.appendChild(verdict);
    root.appendChild(h("div", { class: "dm-chart" }, [cv]));
    root.appendChild(facts);
    root.appendChild(h("p", { class: "dm-note", text: "The shuffle test keeps the tags and reshuffles the results 1,000 times, then asks how often the best of all the rules tested does at least as well as the real best. That covers the whole search, not just the winner: a max-statistic permutation test in the Westfall–Young style, the same family-wise check I run on real research before anything goes live." }));
    var last = null;
    function update() {
      var r = rng(seed), out = new Float64Array(N), tags = [];
      for (var i = 0; i < N; i++) out[i] = r() < 0.43 ? 100 : -75;
      for (var f = 0; f < FEAT.length; f++) { var rate = 0.3 + r() * 0.25, col = new Uint8Array(N); for (var j = 0; j < N; j++) col[j] = r() < rate ? 1 : 0; tags.push(col); }
      var rules = [];
      for (var a = 0; a < FEAT.length; a++) {
        rules.push({ name: FEAT[a], m: tags[a] });
        var neg = new Uint8Array(N); for (var j2 = 0; j2 < N; j2++) neg[j2] = 1 - tags[a][j2];
        rules.push({ name: "Not: " + FEAT[a].charAt(0).toLowerCase() + FEAT[a].slice(1), m: neg });
      }
      for (var p = 0; p < FEAT.length; p++) for (var q = p + 1; q < FEAT.length; q++) {
        var both = new Uint8Array(N); for (var j3 = 0; j3 < N; j3++) both[j3] = tags[p][j3] & tags[q][j3];
        rules.push({ name: FEAT[p] + " + " + FEAT[q].charAt(0).toLowerCase() + FEAT[q].slice(1), m: both });
      }
      rules.forEach(function (ru) { var c = 0; for (var j4 = 0; j4 < N; j4++) c += ru.m[j4]; ru.n = c; });
      var usable = rules.filter(function (ru) { return ru.n >= MIN_N && N - ru.n >= MIN_N; });
      var total = 0; for (var j5 = 0; j5 < N; j5++) total += out[j5];
      function gaps(o, tot) {
        var best = -Infinity;
        for (var u = 0; u < usable.length; u++) {
          var ru = usable[u], s = 0, m = ru.m;
          for (var j6 = 0; j6 < N; j6++) if (m[j6]) s += o[j6];
          var g = s / ru.n - (tot - s) / (N - ru.n);
          if (g > best) best = g;
        }
        return best;
      }
      usable.forEach(function (ru) {
        var s = 0;
        for (var j7 = 0; j7 < N; j7++) if (ru.m[j7]) s += out[j7];
        ru.mean = s / ru.n; ru.rest = (total - s) / (N - ru.n); ru.gap = ru.mean - ru.rest;
      });
      usable.sort(function (x, y) { return y.gap - x.gap; });
      var best = usable[0];
      // the out-of-sample check: mine on the first 300 trades only, then score that rule on the 300 it never saw
      var HALF = N / 2, mined = null;
      rules.forEach(function (ru) {
        var s1 = 0, n1 = 0, s2 = 0, n2 = 0, t1 = 0, t2 = 0;
        for (var j8 = 0; j8 < N; j8++) {
          if (j8 < HALF) { t1 += out[j8]; if (ru.m[j8]) { s1 += out[j8]; n1++; } }
          else { t2 += out[j8]; if (ru.m[j8]) { s2 += out[j8]; n2++; } }
        }
        if (n1 < 20 || HALF - n1 < 20 || n2 < 20 || HALF - n2 < 20) return;
        ru.g1 = s1 / n1 - (t1 - s1) / (HALF - n1);
        ru.g2 = s2 / n2 - (t2 - s2) / (HALF - n2);
        if (!mined || ru.g1 > mined.g1) mined = ru;
      });
      var nulls = new Float64Array(PERMS), o = Float64Array.from(out), ge = 0;
      for (var k = 0; k < PERMS; k++) {
        for (var z = N - 1; z > 0; z--) { var w = Math.floor(r() * (z + 1)), tmp = o[z]; o[z] = o[w]; o[w] = tmp; }
        nulls[k] = gaps(o, total);
        if (nulls[k] >= best.gap) ge++;
      }
      var pval = (ge + 1) / (PERMS + 1);
      last = { nulls: nulls, best: best.gap };
      table.innerHTML = "";
      var t = h("table", { class: "dm-table" });
      t.appendChild(h("thead", null, [h("tr", null, ["Rule", "Trades", "Points a trade", "Rest", "Gap"].map(function (c) { return h("th", { scope: "col", text: c }); }))]));
      var tb = h("tbody");
      usable.slice(0, 5).forEach(function (ru, i) {
        tb.appendChild(h("tr", { class: i === 0 ? "is-top" : "" }, [h("td", { text: ru.name }), h("td", { text: String(ru.n) }), h("td", { text: (ru.mean >= 0 ? "+" : "−") + Math.abs(ru.mean).toFixed(1) }), h("td", { text: (ru.rest >= 0 ? "+" : "−") + Math.abs(ru.rest).toFixed(1) }), h("td", { text: "+" + ru.gap.toFixed(1) })]));
      });
      t.appendChild(tb);
      table.appendChild(t);
      verdict.className = "dm-status " + (pval < 0.05 ? "is-good" : "is-bad");
      verdict.textContent = "Best rule: “" + best.name + "” at +" + best.gap.toFixed(1) + " points a trade over the rest. Shuffle test p = " + pval.toFixed(2) + (pval < 0.05 ? ": it passes, which happens about 1 time in 20 on pure noise." : ": ordinary for a search this size. It would not go live.");
      var sorted = Array.from(nulls).sort(function (x, y) { return x - y; });
      facts.innerHTML = "";
      [["Typical best gap on shuffled results", "+" + sorted[Math.floor(PERMS / 2)].toFixed(1) + " pts"],
       ["Best gap needed to pass (95th percentile)", "+" + sorted[Math.floor(PERMS * 0.95)].toFixed(1) + " pts"],
       ["Best rule mined on trades 1–300", mined ? "+" + mined.g1.toFixed(1) + " pts gap" : "—"],
       ["Same rule on trades 301–600, unseen", mined ? (mined.g2 >= 0 ? "+" : "−") + Math.abs(mined.g2).toFixed(1) + " pts gap" : "—"]].forEach(function (kv) {
        facts.appendChild(h("div", null, [h("dt", { text: kv[0] }), h("dd", { text: kv[1] })]));
      });
      draw();
    }
    function draw() {
      if (!last) return;
      var g = canvas2d(cv), ctx = g.ctx, W = g.w, H = g.h, padL = 12, padR = 12, padT = 14, padB = 24;
      var lo = 0, hi = Math.max(last.best, Math.max.apply(null, last.nulls)) * 1.08;
      var B = 30, bins = new Array(B).fill(0);
      last.nulls.forEach(function (v) { var b = Math.min(B - 1, Math.max(0, Math.floor((v - lo) / (hi - lo) * B))); bins[b]++; });
      var mx = Math.max.apply(null, bins);
      var bw = (W - padL - padR) / B;
      ctx.fillStyle = tok("--dm-muted");
      bins.forEach(function (c, i) {
        var bh = (c / mx) * (H - padT - padB);
        ctx.globalAlpha = 0.55;
        ctx.fillRect(padL + i * bw + 1, H - padB - bh, bw - 2, bh);
      });
      ctx.globalAlpha = 1;
      var x = padL + ((last.best - lo) / (hi - lo)) * (W - padL - padR);
      ctx.strokeStyle = tok("--dm-accent"); ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, H - padB); ctx.stroke();
      ctx.font = "600 12px " + (tok("--dm-mono") || "monospace");
      ctx.fillStyle = tok("--dm-ink");
      ctx.textAlign = x > W - 160 ? "right" : "left";
      ctx.fillText("real best +" + last.best.toFixed(1), x + (ctx.textAlign === "right" ? -8 : 8), padT + 12);
      ctx.font = "11px " + (tok("--dm-mono") || "monospace"); ctx.fillStyle = tok("--dm-muted"); ctx.textAlign = "left";
      ctx.fillText("best gap in each shuffle (points a trade)", padL, H - 6);
    }
    redrawers.push(draw);
    update();
  }

  // ---------- 5. Session replay: real one-minute bars and two levels the engine printed ----------
  // Data: <div data-demo="replay" data-src="data/nq-2026-11-30.json">, { start "06:00", bars [[minute, o, h, l, c]], levels [{ price, side, at }] }
  function replayDemo(root) {
    var src = root.getAttribute("data-src");
    var cv = h("canvas", { class: "dm-canvas is-tall", role: "img", "aria-label": "One-minute NQ candles for the session with two key levels" });
    var events = h("ol", { class: "dm-events" });
    var playBtn = h("button", { type: "button", class: "dm-btn", text: "Replay the session" });
    var scrub = h("input", { type: "range", id: "dm-rp-scrub", min: "0", max: "1", step: "1", value: "1", "aria-label": "Replay position" });
    var clock = h("output", { class: "dm-out", for: "dm-rp-scrub", text: "" });
    var speed = 40, speedSeg = segmented("Replay speed", [{ label: "Normal", value: 40 }, { label: "Fast", value: 120 }], 40, function (v) { speed = v; });
    root.appendChild(h("div", { class: "dm-controls" }, [h("div", { class: "dm-actions" }, [playBtn]), speedSeg,
      h("label", { class: "dm-field is-wide", for: "dm-rp-scrub" }, [h("span", { class: "dm-label" }, ["Time (ET)", clock]), scrub])]));
    root.appendChild(h("div", { class: "dm-chart" }, [cv]));
    root.appendChild(events);
    root.appendChild(h("p", { class: "dm-note", text: "Real NQ one-minute bars from Nov 30, 2026, 06:00–14:15 ET, from my platform's own data. The two levels are shown where and when the engine printed them; why it printed them stays private. Two examples from one session, not a hit rate." }));

    var D = null, idx = 0, playing = false, raf = null, lastT = 0, acc = 0, EV = [];
    function hm(min) {
      var p = D.start.split(":"), t = Number(p[0]) * 60 + Number(p[1]) + min;
      return String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0");
    }
    function minOf(at) { var p = at.split(":"), s = D.start.split(":"); return (Number(p[0]) * 60 + Number(p[1])) - (Number(s[0]) * 60 + Number(s[1])); }
    function fmtP(p) { return p.toLocaleString("en-US", { minimumFractionDigits: p % 1 ? 2 : 0, maximumFractionDigits: 2 }); }
    function buildEvents() {
      var B = D.bars, sup = D.levels.filter(function (l) { return l.side === "support"; })[0], res = D.levels.filter(function (l) { return l.side === "resistance"; })[0];
      var sIdx = minOf(sup.at), rIdx = minOf(res.at), lo = null, hi = null, lo2 = null;
      B.forEach(function (b, i) {
        if (i >= sIdx && i < rIdx && (!lo || b[3] < lo[3])) lo = b;
        if (i < rIdx && (!hi || b[2] > hi[2])) hi = b;
        if (i >= rIdx && (!lo2 || b[3] < lo2[3])) lo2 = b;
      });
      EV = [
        { m: sIdx, text: "Support printed at " + fmtP(sup.price) + "." },
        { m: lo[0], text: "Price sweeps " + Math.round(sup.price - lo[3]) + " points under it to " + fmtP(lo[3]) + ", then climbs back above." },
        { m: hi[0], text: "Session high " + fmtP(hi[2]) + ": +" + Math.round(hi[2] - sup.price) + " points from the support." },
        { m: rIdx, text: "Resistance printed at " + fmtP(res.price) + ", " + (rIdx - hi[0]) + " minute" + (rIdx - hi[0] === 1 ? "" : "s") + " after the high." },
        { m: lo2[0], text: "Low " + fmtP(lo2[3]) + ": −" + Math.round(res.price - lo2[3]) + " points from the resistance." }
      ];
    }
    function renderEvents() {
      events.innerHTML = "";
      EV.forEach(function (e) {
        var on = idx > e.m;
        events.appendChild(h("li", { class: on ? "is-on" : "" }, [h("time", { text: hm(e.m) }), h("span", { text: e.text })]));
      });
    }
    function draw() {
      if (!D) return;
      var g = canvas2d(cv), ctx = g.ctx, W = g.w, H = g.h, B = D.bars, n = B.length;
      var padL = 10, padR = 78, padT = 16, padB = 26;
      var lo = Infinity, hi = -Infinity;
      B.forEach(function (b) { lo = Math.min(lo, b[3]); hi = Math.max(hi, b[2]); });
      lo -= 20; hi += 20;
      var X = function (i) { return padL + (i + 0.5) * (W - padL - padR) / n; };
      var Y = function (p) { return padT + (1 - (p - lo) / (hi - lo)) * (H - padT - padB); };
      var step = niceStep(hi - lo, 6);
      ctx.font = "11px " + (tok("--dm-mono") || "monospace");
      ctx.textBaseline = "middle";
      for (var v = Math.ceil(lo / step) * step; v <= hi; v += step) {
        ctx.strokeStyle = tok("--dm-line"); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padL, Math.round(Y(v)) + 0.5); ctx.lineTo(W - padR, Math.round(Y(v)) + 0.5); ctx.stroke();
        ctx.fillStyle = tok("--dm-muted"); ctx.textAlign = "left"; ctx.fillText(fmtP(v), W - padR + 8, Y(v));
      }
      ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
      for (var m = 0; m < n; m += 60) { ctx.fillStyle = tok("--dm-muted"); ctx.textAlign = m === 0 ? "left" : "center"; ctx.fillText(hm(m), m === 0 ? padL : X(m), H - 8); }
      // levels: drawn from the minute they printed, only once the replay has reached it
      D.levels.forEach(function (l) {
        var at = minOf(l.at);
        if (idx <= at) return;
        var col = l.side === "support" ? tok("--dm-good") : tok("--dm-bad");
        ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(X(at), Y(l.price)); ctx.lineTo(W - padR, Y(l.price)); ctx.stroke();
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(X(at), Y(l.price), 4, 0, Math.PI * 2); ctx.fill();
        ctx.font = "600 11.5px " + (tok("--dm-mono") || "monospace");
        var label = "KEY " + fmtP(l.price) + " " + l.side + " · " + l.at;
        var tw = ctx.measureText(label).width, lx = Math.min(X(at) + 8, W - padR - tw - 4);
        var ly = l.side === "support" ? Y(l.price) + 16 : Y(l.price) - 8;
        if (ly > H - padB - 6) ly = Y(l.price) - 8;
        ctx.textAlign = "left"; ctx.fillText(label, lx, ly);
        ctx.font = "11px " + (tok("--dm-mono") || "monospace");
      });
      var bw = Math.max(1, (W - padL - padR) / n * 0.62);
      for (var i = 0; i < Math.min(idx, n); i++) {
        var b = B[i], up = b[4] >= b[1], col = up ? tok("--dm-good") : tok("--dm-bad"), x = X(i);
        ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, Y(b[2])); ctx.lineTo(Math.round(x) + 0.5, Y(b[3])); ctx.stroke();
        var y1 = Y(Math.max(b[1], b[4])), y2 = Y(Math.min(b[1], b[4]));
        ctx.fillRect(x - bw / 2, y1, bw, Math.max(1, y2 - y1));
      }
      var last = B[Math.max(0, Math.min(idx, n) - 1)];
      ctx.fillStyle = tok("--dm-accent");
      var py = Y(last[4]);
      ctx.fillRect(W - padR + 2, py - 9, padR - 4, 18);
      ctx.fillStyle = tok("--dm-on-accent"); ctx.textAlign = "left"; ctx.textBaseline = "middle";
      ctx.font = "600 11px " + (tok("--dm-mono") || "monospace");
      ctx.fillText(fmtP(last[4]), W - padR + 7, py);
      clock.textContent = hm(Math.min(idx, n) - 1) + " ET";
    }
    function setIdx(i) { idx = Math.max(1, Math.min(D.bars.length, Math.round(i))); scrub.value = String(idx); renderEvents(); draw(); }
    function tick(t) {
      if (!playing) return;
      var dt = lastT ? (t - lastT) / 1000 : 0; lastT = t; acc += dt * speed;
      if (acc >= 1) { var step = Math.floor(acc); acc -= step; setIdx(idx + step); }
      if (idx >= D.bars.length) { stop(); return; }
      raf = requestAnimationFrame(tick);
    }
    function stop() { playing = false; cancelAnimationFrame(raf); playBtn.textContent = idx >= D.bars.length ? "Replay the session" : "Resume"; }
    playBtn.addEventListener("click", function () {
      if (!D) return;
      if (playing) { stop(); playBtn.textContent = "Resume"; return; }
      if (idx >= D.bars.length) setIdx(1);
      playing = true; lastT = 0; acc = 0; playBtn.textContent = "Pause";
      raf = requestAnimationFrame(tick);
    });
    scrub.addEventListener("input", function () { if (playing) stop(); setIdx(Number(scrub.value)); });
    redrawers.push(draw);
    fetch(src).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
      D = d; scrub.max = String(d.bars.length); buildEvents(); setIdx(d.bars.length);
    }).catch(function () {
      root.innerHTML = "";
      root.appendChild(h("p", { class: "dm-note", text: "The session data could not load in this browser." }));
    });
  }

  var DEMOS = { drawdown: drawdownDemo, router: routerDemo, race: raceDemo, noise: noiseDemo, replay: replayDemo };
  function mountAll() {
    document.querySelectorAll("[data-demo]").forEach(function (el) {
      var f = DEMOS[el.getAttribute("data-demo")];
      if (!f || el.getAttribute("data-mounted")) return;
      el.setAttribute("data-mounted", "1");
      el.classList.add("dm");
      try { f(el); } catch (e) {
        el.innerHTML = "";
        el.appendChild(h("p", { class: "dm-note", text: "This demo could not start in this browser." }));
      }
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountAll); else mountAll();
})();
