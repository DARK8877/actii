(function () {
  'use strict';

  var START = 10000, FEE = 0.001, MAXLEN = 120, KEY = 'stock-sim-v1';
  var BASE = [
    { sym: 'ALSF', name: 'Алатау Софт', base: 142.5, vol: 0.012 },
    { sym: 'STEP', name: 'Степь Энерго', base: 58.2, vol: 0.009 },
    { sym: 'CSPL', name: 'Каспий Логистик', base: 96.8, vol: 0.010 },
    { sym: 'TSGD', name: 'Золото Тянь-Шаня', base: 231.4, vol: 0.015 },
    { sym: 'GRBK', name: 'Горный Банк', base: 37.9, vol: 0.007 },
    { sym: 'ARPH', name: 'Арал Фарма', base: 77.3, vol: 0.018 }
  ];

  var usd = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'USD' });
  function money(v) { return usd.format(v); }
  function signed(v) { return (v > 0.004 ? '+' : v < -0.004 ? '−' : '') + usd.format(Math.abs(v)); }
  function pct(v) { return (v > 0.004 ? '+' : v < -0.004 ? '−' : '') + Math.abs(v).toFixed(2).replace('.', ',') + ' %'; }
  function cls(v) { return v >= 0 ? 'up' : 'down'; }
  function $(id) { return document.getElementById(id); }

  function randn() {
    var u = 0, v = 0;
    while (!u) u = Math.random();
    while (!v) v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  var stocks = BASE.map(function (b) {
    return { sym: b.sym, name: b.name, base: b.base, vol: b.vol, price: b.base * (0.92 + Math.random() * 0.16), series: [], open: 0 };
  });
  function step(s) {
    var r = (s.base - s.price) / s.base * 0.02 + s.vol * randn();
    s.price = Math.max(0.5, Math.round(s.price * Math.exp(r) * 100) / 100);
    s.series.push(s.price);
    if (s.series.length > MAXLEN) s.series.shift();
  }
  stocks.forEach(function (s) {
    for (var i = 0; i < 80; i++) step(s);
    s.open = s.series[0];
  });

  function freshAcct() { return { cash: START, holdings: {}, history: [] }; }
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return null;
      var a = JSON.parse(raw);
      if (a && typeof a.cash === 'number' && a.holdings && typeof a.holdings === 'object' && Array.isArray(a.history)) return a;
    } catch (e) {}
    return null;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(acct)); } catch (e) {} }

  var acct = load() || freshAcct();
  var sel = stocks[0].sym;
  var mode = 'buy';
  var speed = 1, paused = false, timer = null;

  function find(sym) { for (var i = 0; i < stocks.length; i++) if (stocks[i].sym === sym) return stocks[i]; return null; }
  function cur() { return find(sel); }
  function posValue() {
    var t = 0;
    Object.keys(acct.holdings).forEach(function (k) { var s = find(k); if (s) t += acct.holdings[k].qty * s.price; });
    return t;
  }

  /* ---------- Рынок ---------- */
  function sparkPoints(d) {
    var w = 64, h = 24, min = Math.min.apply(null, d), max = Math.max.apply(null, d), rg = (max - min) || 1;
    return d.map(function (v, i) {
      return (i / (d.length - 1) * w).toFixed(1) + ',' + (h - 2 - (v - min) / rg * (h - 4)).toFixed(1);
    }).join(' ');
  }
  function buildMarket() {
    var host = $('market');
    host.innerHTML = '';
    stocks.forEach(function (s) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'stock';
      b.setAttribute('data-sym', s.sym);
      b.innerHTML =
        '<span class="l"><strong>' + s.sym + '</strong><span>' + s.name + '</span></span>' +
        '<svg class="spark" viewBox="0 0 64 24" aria-hidden="true"><polyline points=""></polyline></svg>' +
        '<span class="r"><span class="px num"></span><span class="chg num"></span></span>';
      b.addEventListener('click', function () { select(s.sym); });
      host.appendChild(b);
    });
  }
  function updateMarket() {
    var items = $('market').children;
    for (var i = 0; i < items.length; i++) {
      var el = items[i], s = find(el.getAttribute('data-sym'));
      var ch = (s.price / s.open - 1) * 100;
      el.querySelector('.px').textContent = money(s.price);
      var c = el.querySelector('.chg');
      c.textContent = pct(ch);
      c.className = 'chg num ' + cls(ch);
      el.classList.toggle('down', ch < 0);
      el.querySelector('polyline').setAttribute('points', sparkPoints(s.series));
      el.setAttribute('aria-current', s.sym === sel ? 'true' : 'false');
    }
  }

  /* ---------- Итоги ---------- */
  function renderStats() {
    var pv = posValue(), eq = acct.cash + pv, pl = eq - START, plp = pl / START * 100;
    $('stats').innerHTML =
      '<div class="stat"><div class="k">Общий капитал</div><div class="v">' + money(eq) + '</div></div>' +
      '<div class="stat"><div class="k">Свободные деньги</div><div class="v">' + money(acct.cash) + '</div></div>' +
      '<div class="stat"><div class="k">В акциях</div><div class="v">' + money(pv) + '</div></div>' +
      '<div class="stat"><div class="k">Результат с начала</div><div class="v ' + cls(pl) + '">' + signed(pl) + '</div><div class="s ' + cls(pl) + '">' + pct(plp) + '</div></div>';
  }

  /* ---------- График ---------- */
  function renderChart() {
    var s = cur(), d = s.series, h = acct.holdings[s.sym];
    var ch = (s.price / s.open - 1) * 100;
    $('chartHead').innerHTML =
      '<div class="t">' + s.sym + '<small>' + s.name + (h ? ' · в портфеле: ' + h.qty + ' шт.' : '') + '</small></div>' +
      '<div class="p">' + money(s.price) + '<small class="' + cls(ch) + '">' + pct(ch) + ' с открытия</small></div>';

    var W = 640, H = 260, pl = 8, pr = 62, pt = 12, pb = 24;
    var min = Math.min.apply(null, d), max = Math.max.apply(null, d);
    if (h) { min = Math.min(min, h.avg); max = Math.max(max, h.avg); }
    var pad = (max - min) * 0.08 || 1;
    min -= pad; max += pad;
    function x(i) { return pl + (W - pl - pr) * i / (d.length - 1); }
    function y(v) { return pt + (H - pt - pb) * (1 - (v - min) / (max - min)); }

    var out = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="График цены ' + s.sym + '">';
    for (var k = 0; k <= 4; k++) {
      var v = min + (max - min) * k / 4, yy = y(v).toFixed(1);
      out += '<line class="gl" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + yy + '" y2="' + yy + '"/>';
      out += '<text class="axl" x="' + (W - pr + 6) + '" y="' + (+yy + 4) + '">' + v.toFixed(2).replace('.', ',') + '</text>';
    }
    var pts = d.map(function (v, i) { return x(i).toFixed(1) + ' ' + y(v).toFixed(1); });
    var c = cls(d[d.length - 1] - d[0]);
    out += '<path class="ar ' + c + '" d="M' + pts.join(' L') + ' L' + x(d.length - 1).toFixed(1) + ' ' + (H - pb) + ' L' + x(0).toFixed(1) + ' ' + (H - pb) + ' Z"/>';
    out += '<path class="ln ' + c + '" d="M' + pts.join(' L') + '"/>';
    out += '<circle class="dot ' + c + '" cx="' + x(d.length - 1).toFixed(1) + '" cy="' + y(d[d.length - 1]).toFixed(1) + '" r="4"/>';
    if (h) {
      var ay = y(h.avg).toFixed(1);
      out += '<line class="avg" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + ay + '" y2="' + ay + '"/>';
      out += '<text class="avgl" x="' + (pl + 4) + '" y="' + (ay - 5) + '">средняя цена покупки ' + h.avg.toFixed(2).replace('.', ',') + '</text>';
    }
    out += '<text class="axl" x="' + pl + '" y="' + (H - 6) + '">раньше</text>';
    out += '<text class="axl" x="' + (W - pr) + '" y="' + (H - 6) + '" text-anchor="end">сейчас</text>';
    out += '</svg>';
    $('chart').innerHTML = out;
  }

  /* ---------- Сделка ---------- */
  function qtyVal() {
    var q = parseInt($('qty').value, 10);
    return isFinite(q) && q > 0 ? q : 0;
  }
  function maxQty() {
    var s = cur();
    if (mode === 'buy') return Math.max(0, Math.floor(acct.cash / (s.price * (1 + FEE))));
    return acct.holdings[s.sym] ? acct.holdings[s.sym].qty : 0;
  }
  function updateTrade() {
    var s = cur(), q = qtyVal(), cost = q * s.price, fee = cost * FEE;
    var owned = acct.holdings[s.sym] ? acct.holdings[s.sym].qty : 0;
    $('tPrice').textContent = money(s.price);
    $('tFee').textContent = money(fee);
    if (mode === 'buy') {
      $('tAvailK').textContent = 'Можно купить';
      $('tAvail').textContent = maxQty() + ' шт.';
      $('tTotalK').textContent = 'Спишется';
      $('tTotal').textContent = money(cost + fee);
      $('submit').textContent = 'Купить ' + s.sym;
      $('submit').className = 'go';
    } else {
      $('tAvailK').textContent = 'В портфеле';
      $('tAvail').textContent = owned + ' шт.';
      $('tTotalK').textContent = 'Поступит';
      $('tTotal').textContent = money(cost - fee);
      $('submit').textContent = 'Продать ' + s.sym;
      $('submit').className = 'go sell';
    }
    $('modeBuy').setAttribute('aria-pressed', mode === 'buy');
    $('modeSell').setAttribute('aria-pressed', mode === 'sell');
  }
  function setMsg(text, kind) {
    var m = $('msg');
    m.textContent = text;
    m.className = 'msg' + (kind ? ' ' + kind : '');
  }
  function trade() {
    var s = cur(), q = qtyVal();
    if (!q) { setMsg('Введите количество акций: целое число от 1.', 'err'); return; }
    var cost = q * s.price, fee = cost * FEE, h = acct.holdings[s.sym];
    if (mode === 'buy') {
      if (cost + fee > acct.cash + 1e-9) {
        setMsg('Не хватает денег: нужно ' + money(cost + fee) + ', доступно ' + money(acct.cash) + '.', 'err');
        return;
      }
      acct.cash -= cost + fee;
      if (h) {
        h.avg = (h.avg * h.qty + cost) / (h.qty + q);
        h.qty += q;
      } else {
        acct.holdings[s.sym] = { qty: q, avg: s.price };
      }
      acct.history.unshift({ t: Date.now(), side: 'buy', sym: s.sym, qty: q, price: s.price, fee: fee });
      setMsg('Куплено ' + q + ' шт. ' + s.sym + ' по ' + money(s.price) + '.', 'ok');
    } else {
      if (!h || h.qty < q) {
        setMsg('Нельзя продать больше, чем есть: в портфеле ' + (h ? h.qty : 0) + ' шт.', 'err');
        return;
      }
      var realized = (s.price - h.avg) * q - fee;
      acct.cash += cost - fee;
      h.qty -= q;
      if (h.qty === 0) delete acct.holdings[s.sym];
      acct.history.unshift({ t: Date.now(), side: 'sell', sym: s.sym, qty: q, price: s.price, fee: fee, pl: realized });
      setMsg('Продано ' + q + ' шт. ' + s.sym + ' по ' + money(s.price) + '. Результат сделки: ' + signed(realized) + '.', 'ok');
    }
    if (acct.history.length > 200) acct.history.length = 200;
    save();
    renderAll();
  }

  /* ---------- Портфель и журнал ---------- */
  function renderPortfolio() {
    var keys = Object.keys(acct.holdings);
    if (!keys.length) {
      $('portfolio').innerHTML = '<p class="empty">Позиций пока нет. Выберите акцию в списке «Рынок» и купите первую.</p>';
      return;
    }
    var rows = keys.map(function (k) {
      var s = find(k), h = acct.holdings[k], val = h.qty * s.price, pl = (s.price - h.avg) * h.qty, p = (s.price / h.avg - 1) * 100;
      return '<tr data-sym="' + k + '"><td><strong>' + k + '</strong></td><td>' + h.qty + '</td><td>' + money(h.avg) + '</td><td>' + money(s.price) +
        '</td><td>' + money(val) + '</td><td class="' + cls(pl) + '">' + signed(pl) + ' (' + pct(p) + ')</td></tr>';
    }).join('');
    $('portfolio').innerHTML =
      '<table><thead><tr><th>Тикер</th><th>Шт.</th><th>Средняя цена</th><th>Цена сейчас</th><th>Стоимость</th><th>Прибыль / убыток</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }
  function renderHistory() {
    if (!acct.history.length) {
      $('history').innerHTML = '<p class="empty">Сделок ещё не было.</p>';
      return;
    }
    $('history').innerHTML = '<ul class="log">' + acct.history.slice(0, 30).map(function (e) {
      var tm = new Date(e.t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      var side = e.side === 'buy' ? '<span class="tag up">Покупка</span>' : '<span class="tag down">Продажа</span>';
      var sub = 'комиссия ' + money(e.fee) + (e.side === 'sell' && typeof e.pl === 'number' ? ' · результат ' + signed(e.pl) : '');
      return '<li><span class="tm">' + tm + '</span><span class="what">' + side + ' ' + e.sym + ' × ' + e.qty + ' по ' + money(e.price) + '</span><span class="sub">' + sub + '</span></li>';
    }).join('') + '</ul>';
  }

  function renderAll() {
    updateMarket();
    renderStats();
    renderChart();
    renderPortfolio();
    renderHistory();
    updateTrade();
  }
  function select(sym) {
    sel = sym;
    setMsg('', '');
    renderAll();
  }

  /* ---------- Время ---------- */
  function tick() {
    stocks.forEach(step);
    updateMarket();
    renderStats();
    renderChart();
    renderPortfolio();
    updateTrade();
  }
  function startTimer() {
    clearInterval(timer);
    timer = null;
    if (!paused) timer = setInterval(tick, 1500 / speed);
  }

  /* ---------- События ---------- */
  $('tradeForm').addEventListener('submit', function (e) { e.preventDefault(); trade(); });
  $('qty').addEventListener('input', function () { setMsg('', ''); updateTrade(); });
  $('quick').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var q = b.getAttribute('data-q');
    $('qty').value = q === 'max' ? Math.max(1, maxQty()) : q;
    setMsg('', '');
    updateTrade();
  });
  $('modeBuy').addEventListener('click', function () { mode = 'buy'; setMsg('', ''); updateTrade(); });
  $('modeSell').addEventListener('click', function () { mode = 'sell'; setMsg('', ''); updateTrade(); });
  $('portfolio').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-sym]');
    if (tr) select(tr.getAttribute('data-sym'));
  });

  $('pause').addEventListener('click', function () {
    paused = !paused;
    this.textContent = paused ? 'Продолжить' : 'Пауза';
    this.setAttribute('aria-pressed', paused);
    startTimer();
  });
  document.querySelectorAll('[data-speed]').forEach(function (b) {
    b.addEventListener('click', function () {
      speed = +b.getAttribute('data-speed');
      document.querySelectorAll('[data-speed]').forEach(function (o) {
        o.setAttribute('aria-pressed', o === b ? 'true' : 'false');
      });
      startTimer();
    });
  });

  var armTimer = null;
  function disarm() {
    var r = $('reset');
    r.classList.remove('armed');
    r.textContent = 'Сбросить счёт';
    armTimer = null;
  }
  $('reset').addEventListener('click', function () {
    if (!armTimer) {
      this.classList.add('armed');
      this.textContent = 'Нажмите ещё раз';
      armTimer = setTimeout(disarm, 3000);
      return;
    }
    clearTimeout(armTimer);
    disarm();
    acct = freshAcct();
    save();
    setMsg('Счёт сброшен: на балансе ' + money(START) + '.', 'ok');
    renderAll();
  });

  buildMarket();
  renderAll();
  startTimer();
})();
