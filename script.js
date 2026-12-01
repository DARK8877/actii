(function () {
  'use strict';

  var KEY = 'kase-helper-v1';
  var DATA = window.MARKET_DATA;
  var CONFIG = window.APP_CONFIG || {};

  /* ---------- Форматирование и даты ---------- */
  function nf(v, d) {
    if (v == null || !isFinite(v)) return '—';
    d = d == null ? 2 : d;
    return v.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function money(v, d) { return nf(v, d) + ' ₸'; }
  function sgn(v, d) { return (v > 0.0049 ? '+' : v < -0.0049 ? '−' : '') + nf(Math.abs(v), d); }
  function pct(v) { return sgn(v, 2) + ' %'; }
  function pad(x) { return (x < 10 ? '0' : '') + x; }
  function dmy(iso) { var p = iso.split('-'); return p[2] + '.' + p[1] + '.' + p[0]; }
  function dm(iso) { var p = iso.split('-'); return p[2] + '.' + p[1]; }
  function toDate(iso) { var p = iso.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function calDays(a, b) { return Math.round((toDate(b) - toDate(a)) / 86400000); }
  function bdaysBetween(a, b) {
    var d = new Date(toDate(a).getTime() + 86400000), e = toDate(b), c = 0;
    while (d < e) {
      var w = d.getUTCDay();
      if (w !== 0 && w !== 6) c++;
      d = new Date(d.getTime() + 86400000);
    }
    return c;
  }
  function isoToday() {
    var n = new Date();
    return n.getFullYear() + '-' + pad(n.getMonth() + 1) + '-' + pad(n.getDate());
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function cls(v) { return v >= 0 ? 'up' : 'down'; }

  /* ---------- Разбор и проверка данных ---------- */
  function normDate(s) {
    var m;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
    if (m) return m[3] + '-' + pad(+m[2]) + '-' + pad(+m[1]);
    return null;
  }
  function validateRow(o, h, l, c, v) {
    var ok = function (x) { return typeof x === 'number' && isFinite(x); };
    if (!ok(h) || !ok(l) || !ok(c) || !ok(v)) return 'максимум, минимум, закрытие и объём должны быть числами';
    if (l > h) return 'минимум больше максимума';
    if (c < l || c > h) return 'закрытие вне диапазона минимум–максимум';
    if (o != null && (!ok(o) || o < l || o > h)) return 'открытие вне диапазона минимум–максимум';
    if (v < 0) return 'объём не может быть отрицательным';
    return null;
  }
  function parseCsv(text) {
    var out = [], errs = [];
    text.split(/\r?\n/).forEach(function (line, i) {
      line = line.trim();
      if (!line) return;
      var sep = line.indexOf(';') >= 0 ? ';' : line.indexOf('\t') >= 0 ? '\t' : ',';
      var p = line.split(sep).map(function (s) { return s.trim(); });
      var d = normDate(p[0]);
      if (!d) {
        if (i === 0) return;
        errs.push('Строка ' + (i + 1) + ': не понял дату «' + p[0] + '»');
        return;
      }
      if (p.length < 6) { errs.push('Строка ' + (i + 1) + ': нужно 6 значений'); return; }
      var num = function (s) {
        if (s === '' || s === '-' || s === '—' || /^н\/?д$/i.test(s)) return null;
        s = s.replace(/\s/g, '');
        if (sep !== ',') s = s.replace(',', '.');
        var v = parseFloat(s);
        return isFinite(v) ? v : NaN;
      };
      var o = num(p[1]), h = num(p[2]), l = num(p[3]), c = num(p[4]), v = num(p[5]);
      var bad = validateRow(o, h, l, c, v);
      if (bad) { errs.push('Строка ' + (i + 1) + ': ' + bad); return; }
      out.push({ d: d, o: o, h: h, l: l, c: c, v: v });
    });
    return { rows: out, errors: errs };
  }

  /* ---------- Анализ бумаги ---------- */
  function analyze(inst, today) {
    var rows = inst.rows.slice().sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; });
    var n = rows.length;
    var r = { n: n, signals: [], risks: [], notes: [], score: 0, key: 'nodata', label: 'Нет данных', conf: 0, confText: 'нет данных', lean: 'wait', rows: rows };
    if (!n) {
      r.notes.push('Нет данных о торгах. Добавьте сессии в разделе «Данные и портфель».');
      return r;
    }
    var last = rows[n - 1], prev = n > 1 ? rows[n - 2] : null;
    r.last = last; r.prev = prev; r.price = last.c;
    r.chg = prev ? (last.c / prev.c - 1) * 100 : null;
    r.rangePct = (last.h - last.l) / last.c * 100;
    r.closePos = last.h > last.l ? (last.c - last.l) / (last.h - last.l) : 0.5;
    var closes = rows.map(function (x) { return x.c; });
    function sma(k) {
      var s = closes.slice(-k);
      return s.reduce(function (a, b) { return a + b; }, 0) / s.length;
    }
    function sig(score, t, text) { r.score += score; r.signals.push({ t: t, text: text }); }

    // Тренд
    if (n >= 5) {
      var s5 = sma(5); r.sma5 = s5;
      var d5 = (last.c / s5 - 1) * 100;
      if (d5 > 0.25) sig(1, '+', 'Цена выше средней за 5 сессий (' + money(s5) + ')');
      else if (d5 < -0.25) sig(-1, '-', 'Цена ниже средней за 5 сессий (' + money(s5) + ')');
      else r.signals.push({ t: '0', text: 'Цена около средней за 5 сессий (' + money(s5) + '): явного тренда нет' });
    }
    if (n >= 10) {
      var dd = (r.sma5 / sma(10) - 1) * 100;
      if (dd > 0.25) sig(1, '+', 'Средняя за 5 сессий выше средней за 10: наклон вверх');
      else if (dd < -0.25) sig(-1, '-', 'Средняя за 5 сессий ниже средней за 10: наклон вниз');
    }
    if (n >= 4) {
      var m3 = (last.c / rows[n - 4].c - 1) * 100;
      if (m3 > 1.5) sig(1, '+', 'За 3 сессии цена выросла на ' + nf(m3, 1) + ' %');
      else if (m3 < -1.5) sig(-1, '-', 'За 3 сессии цена упала на ' + nf(-m3, 1) + ' %');
    }
    // RSI
    if (n >= 6) {
      var p = Math.min(14, n - 1), g = 0, l = 0;
      for (var i = n - p; i < n; i++) {
        var df = closes[i] - closes[i - 1];
        if (df > 0) g += df; else l -= df;
      }
      g /= p; l /= p;
      var rsi = l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l);
      r.rsi = rsi;
      if (rsi < 30) sig(1, '+', 'RSI ' + nf(rsi, 0) + ': бумага «перепродана», возможен отскок');
      else if (rsi > 70) sig(-1, '-', 'RSI ' + nf(rsi, 0) + ': бумага «перекуплена», возможна коррекция');
      else r.signals.push({ t: '0', text: 'RSI ' + nf(rsi, 0) + ': нейтральная зона' });
    }
    // Положение закрытия в дневном диапазоне
    if (last.h > last.l) {
      if (r.closePos >= 0.7) sig(0.5, '+', 'Закрытие у верха дневного диапазона');
      else if (r.closePos <= 0.3) sig(-0.5, '-', 'Закрытие у низа дневного диапазона');
    }
    // Объём
    var base = null, baseNote = '';
    if (n >= 6) {
      var sl = rows.slice(Math.max(0, n - 11), n - 1);
      base = sl.reduce(function (a, x) { return a + x.v; }, 0) / sl.length;
      baseNote = 'к среднему за ' + sl.length + ' сессий';
    } else if (inst.w52 && inst.w52.vol) {
      base = inst.w52.vol / 250;
      baseNote = 'к среднегодовому (оценка)';
    }
    r.volRatio = base ? last.v / base : null;
    r.volNote = baseNote;
    r.tradedValue = last.v * last.c;
    if (r.volRatio != null && r.volRatio >= 1.5 && r.chg != null && Math.abs(r.chg) >= 0.5) {
      if (r.chg > 0) sig(0.5, '+', 'Рост на повышенном объёме (' + nf(r.volRatio, 1) + '× ' + baseNote + ')');
      else sig(-0.5, '-', 'Падение на повышенном объёме (' + nf(r.volRatio, 1) + '× ' + baseNote + ')');
    }
    // Годовой диапазон
    if (inst.w52 && inst.w52.hi > inst.w52.lo) {
      var pos = (last.c - inst.w52.lo) / (inst.w52.hi - inst.w52.lo);
      r.pos52 = pos;
      if (pos >= 0.9) sig(-0.5, '-', 'Цена у верхней границы годового диапазона');
      else if (pos <= 0.1) sig(0.5, '+', 'Цена у нижней границы годового диапазона');
      else r.signals.push({ t: '0', text: 'Цена в ' + nf(pos * 100, 0) + ' % годового диапазона (' + nf(inst.w52.lo, 0) + '–' + nf(inst.w52.hi, 0) + ' ₸)' });
    }

    // Риски
    var cnt = Math.min(10, n), atr = 0;
    for (var j = n - cnt; j < n; j++) atr += (rows[j].h - rows[j].l) / rows[j].c * 100;
    atr /= cnt; r.atr = atr;
    if (atr >= 4 || r.rangePct >= 4.5) {
      r.risks.push('Сильные колебания: размах цены за день ' + nf(r.rangePct, 1) + ' %' + (n >= 3 ? ', в среднем ' + nf(atr, 1) + ' %' : ''));
    }
    if (r.tradedValue < 15e6) {
      r.risks.push('Мало торгов: за день проторговано примерно на ' + nf(r.tradedValue / 1e6, 1) + ' млн ₸. Одна крупная заявка двигает цену, а свою заявку трудно исполнить по нужной цене');
    }
    if (r.volRatio != null && r.volRatio < 0.4) {
      r.risks.push('Объём всего ' + nf(r.volRatio, 2) + '× от обычного (' + baseNote + ')');
    }
    if (r.chg != null && Math.abs(r.chg) >= 6) {
      r.risks.push('Резкое движение за день: ' + pct(r.chg));
    }

    // Надёжность данных
    var cf = n >= 15 ? 2 : n >= 5 ? 1 : 0;
    var gaps = [];
    for (var k = 1; k < n; k++) {
      var cd = calDays(rows[k - 1].d, rows[k].d);
      if (cd > 7) gaps.push({ a: rows[k - 1].d, b: rows[k].d, days: cd, idx: k });
    }
    r.gaps = gaps;
    var recent = gaps.filter(function (x) { return x.idx >= n - 5; });
    if (recent.length) {
      cf -= 2;
      r.notes.push('Нет данных за периоды: ' + recent.map(function (x) { return dmy(x.a) + '–' + dmy(x.b) + ' (' + x.days + ' дн.)'; }).join(', ') + '. Тренд и RSI посчитаны по неполному ряду.');
    } else if (gaps.length) {
      cf -= 1;
      r.notes.push('В истории есть пропуск между ' + dmy(gaps[0].a) + ' и ' + dmy(gaps[0].b) + '.');
    }
    var stale = bdaysBetween(last.d, today);
    r.stale = stale;
    if (stale > 2) {
      cf -= 1;
      r.notes.push('Данные устарели: последняя сессия ' + dmy(last.d) + ', с тех пор прошло торговых дней: ' + stale + '.');
    }
    if (n < 5) r.notes.push('Мало истории (дней в данных: ' + n + '): тренд и RSI не считаются, вывод опирается на последнюю сессию и годовой диапазон.');
    if (last.i) r.notes.push('Последняя строка внутридневная (на 17:31), итоговое закрытие может отличаться.');
    r.conf = Math.max(0, cf);
    r.confText = ['низкая', 'средняя', 'высокая'][r.conf];

    if (inst.divNext) {
      var dn = calDays(today, inst.divNext);
      if (dn >= 0 && dn <= 3) r.notes.push('Скоро дивидендная отсечка: ' + dmy(inst.divNext) + '. После неё цена обычно снижается на размер дивиденда.');
    }

    // Итоговая метка
    if (r.risks.length) {
      r.key = 'risk'; r.label = 'Высокий риск';
      r.lean = r.score >= 2 ? 'buy' : r.score <= -2 ? 'sell' : 'wait';
    } else if (r.score >= 2) {
      r.key = 'buy'; r.label = 'Покупать'; r.lean = 'buy';
    } else if (r.score <= -2) {
      r.key = 'sell'; r.label = 'Продавать'; r.lean = 'sell';
    } else {
      r.key = 'wait'; r.label = 'Ждать'; r.lean = 'wait';
    }
    if (r.conf === 0 && (r.key === 'buy' || r.key === 'sell')) {
      r.notes.push('Сигнал «' + r.label.toLowerCase() + '» слабый из-за нехватки данных, поэтому показано «Ждать».');
      r.key = 'wait'; r.label = 'Ждать'; r.lean = 'wait';
    }
    return r;
  }

  function position(inst, r) {
    if (!inst.qty || !r.price) return null;
    var cost = inst.qty * inst.buy, value = inst.qty * r.price, pl = value - cost;
    var p = { cost: cost, value: value, pl: pl, plPct: inst.buy > 0 ? (r.price / inst.buy - 1) * 100 : 0, notes: [] };
    if (inst.buy > 0 && p.plPct <= -25) p.notes.push('Позиция в глубоком минусе. Сигнал выше смотрит на 1–3 дня и не зависит от вашей цены покупки.');
    if (inst.buy > 0 && p.plPct >= 50) p.notes.push('Вы в заметном плюсе. Фиксировать ли прибыль, зависит от ваших целей и налогов.');
    return p;
  }

  /* ---------- Модель данных ---------- */
  var state = { positions: {}, extra: {}, custom: [], sel: null, clipIdx: -1 };

  function loadState() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return;
      var s = JSON.parse(raw);
      if (s && typeof s === 'object') {
        state.positions = s.positions || {};
        state.extra = s.extra || {};
        state.custom = Array.isArray(s.custom) ? s.custom : [];
      }
    } catch (e) {}
  }
  function saveState() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ positions: state.positions, extra: state.extra, custom: state.custom }));
    } catch (e) {}
  }
  function mergeRows(base, extra) {
    var map = {};
    (base || []).forEach(function (a) {
      map[a[0]] = { d: a[0], o: a[1], h: a[2], l: a[3], c: a[4], v: a[5], i: a[6] === 'intraday' };
    });
    (extra || []).forEach(function (x) { map[x.d] = { d: x.d, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v, i: false }; });
    return Object.keys(map).map(function (k) { return map[k]; });
  }
  function buildModel() {
    var list = [];
    DATA.instruments.forEach(function (b) {
      var po = state.positions[b.sym] || {};
      list.push({
        sym: b.sym, name: b.name, base: true,
        qty: po.qty != null ? po.qty : b.qty, buy: po.buy != null ? po.buy : b.buy,
        w52: b.w52, divText: b.divText, divNext: b.divNext,
        rows: mergeRows(b.rows, state.extra[b.sym])
      });
    });
    state.custom.forEach(function (c) {
      var po = state.positions[c.sym] || {};
      list.push({
        sym: c.sym, name: c.name || c.sym, base: false,
        qty: po.qty != null ? po.qty : (c.qty || 0), buy: po.buy != null ? po.buy : (c.buy || 0),
        w52: null, divText: '', divNext: null,
        rows: mergeRows([], state.extra[c.sym])
      });
    });
    return list;
  }
  function evaluate(today) {
    var model = buildModel();
    var res = model.map(function (inst) {
      var r = analyze(inst, today);
      return { inst: inst, r: r, pos: position(inst, r) };
    });
    var cost = 0, value = 0, shares = 0;
    res.forEach(function (x) {
      if (x.pos) { cost += x.pos.cost; value += x.pos.value; }
      shares += x.inst.qty || 0;
    });
    res.forEach(function (x) { x.share = x.pos && value > 0 ? x.pos.value / value * 100 : 0; });
    var latest = null;
    res.forEach(function (x) { if (x.r.last && (!latest || x.r.last.d > latest)) latest = x.r.last.d; });
    return { items: res, cost: cost, value: value, pl: value - cost, plPct: cost > 0 ? (value / cost - 1) * 100 : 0, shares: shares, latest: latest, today: today };
  }

  window.__logic = { analyze: analyze, position: position, parseCsv: parseCsv, calDays: calDays, bdaysBetween: bdaysBetween, validateRow: validateRow, evaluate: evaluate, state: state };
  if (typeof document === 'undefined') return;

  /* ---------- Отрисовка ---------- */
  function $(id) { return document.getElementById(id); }
  var M = { calm: 'M32 108 H48', happy: 'M30 105 Q40 118 50 105', worried: 'M31 112 Q40 103 49 112' };

  function badge(r, small) {
    return '<span class="badge ' + r.key + (small ? ' sm' : '') + '">' + esc(r.label) + '</span>';
  }

  function renderFresh(sum) {
    var el = $('fresh');
    if (!sum.latest) { el.className = 'fresh warn'; el.textContent = 'Нет данных о торгах'; return; }
    var stale = bdaysBetween(sum.latest, sum.today);
    if (stale > 2) {
      el.className = 'fresh warn';
      el.textContent = 'Данные устарели: последняя сессия ' + dmy(sum.latest);
    } else {
      el.className = 'fresh';
      el.textContent = 'Данные на ' + dmy(sum.latest) + (stale ? ' · пропущено сессий: ' + stale : '');
    }
  }

  function renderSummary(sum) {
    var n = sum.items.filter(function (x) { return x.inst.qty > 0; }).length;
    $('summary').innerHTML =
      '<div class="stat"><div class="k">Вложено</div><div class="v">' + money(sum.cost, 0) + '</div></div>' +
      '<div class="stat"><div class="k">Стоимость сейчас</div><div class="v">' + money(sum.value, 0) + '</div><div class="s">по последним ценам</div></div>' +
      '<div class="stat"><div class="k">Результат</div><div class="v ' + cls(sum.pl) + '">' + sgn(sum.pl, 0) + ' ₸</div><div class="s ' + cls(sum.pl) + '">' + pct(sum.plPct) + ' без комиссий</div></div>' +
      '<div class="stat"><div class="k">Акций в портфеле</div><div class="v">' + nf(sum.shares, 0) + ' шт.</div><div class="s">бумаг: ' + n + '</div></div>';
  }

  function cardHTML(x) {
    var i = x.inst, r = x.r, p = x.pos;
    var h = '<article class="card" data-sym="' + esc(i.sym) + '" aria-current="' + (state.sel === i.sym) + '">';
    h += '<div class="card-head"><div><div class="tk">' + esc(i.sym) + '</div><div class="nm">' + esc(i.name) + '</div></div>' + badge(r) + '</div>';
    if (r.last) {
      h += '<div class="px">' + money(r.price) + (r.chg != null ? '<small class="' + cls(r.chg) + '">' + pct(r.chg) + '</small>' : '') + '</div>';
      h += '<div class="line">Сессия ' + dmy(r.last.d) + '</div>';
      h += '<div class="ohlc"><div><span>Открытие</span><b>' + (r.last.o == null ? 'н/д' : nf(r.last.o)) + '</b></div><div><span>Максимум</span><b>' + nf(r.last.h) + '</b></div><div><span>Минимум</span><b>' + nf(r.last.l) + '</b></div><div><span>Закрытие</span><b>' + nf(r.last.c) + '</b></div></div>';
      h += '<div class="line">Объём: <b class="num">' + nf(r.last.v, 0) + ' шт.</b> ≈ ' + nf(r.tradedValue / 1e6, 1) + ' млн ₸' + (r.volRatio != null ? ' · ' + nf(r.volRatio, 2) + '× ' + esc(r.volNote) : '') + '</div>';
      if (i.w52) {
        var pos = Math.max(0, Math.min(1, (r.price - i.w52.lo) / (i.w52.hi - i.w52.lo)));
        h += '<div><div class="line">Годовой диапазон</div><div class="rng"><i style="left:' + (pos * 100).toFixed(1) + '%"></i></div><div class="rng-l"><span>' + nf(i.w52.lo, 0) + '</span><span>' + nf(i.w52.hi, 0) + '</span></div></div>';
      }
    }
    if (p) {
      h += '<div class="pos"><div><b>' + nf(i.qty, 0) + ' шт.</b> по ' + money(i.buy) + '</div><div>Сейчас <b class="num ' + cls(p.pl) + '">' + sgn(p.pl, 0) + ' ₸ (' + pct(p.plPct) + ')</b></div>';
      if (x.share > 0) h += '<div class="line">Доля в портфеле: ' + nf(x.share, 0) + ' %</div>';
      p.notes.forEach(function (t) { h += '<div class="line">' + esc(t) + '</div>'; });
      h += '</div>';
    }
    var items = '';
    r.risks.forEach(function (t) { items += '<li><span class="m r">!</span><span>' + esc(t) + '</span></li>'; });
    r.signals.forEach(function (s) {
      var c = s.t === '+' ? 'p' : s.t === '-' ? 'n' : 'z', m = s.t === '+' ? '▲' : s.t === '-' ? '▼' : '•';
      items += '<li><span class="m ' + c + '">' + m + '</span><span>' + esc(s.text) + '</span></li>';
    });
    if (items) h += '<ul class="reasons">' + items + '</ul>';
    if (r.risks.length && r.lean !== 'wait') h += '<div class="line">Без учёта риска сигналы скорее в сторону: <b>' + (r.lean === 'buy' ? 'покупки' : 'продажи') + '</b></div>';
    h += '<div class="notes"><div>Надёжность сигнала: <b>' + r.confText + '</b></div>';
    r.notes.forEach(function (t) { h += '<div>' + esc(t) + '</div>'; });
    h += '</div>';
    if (i.divText) h += '<div class="divs"><b>Дивиденды.</b> ' + esc(i.divText) + '</div>';
    h += '</article>';
    return h;
  }

  function renderCards(sum) {
    $('cards').innerHTML = sum.items.map(cardHTML).join('');
  }

  function renderTabs(sum) {
    $('tabs').innerHTML = sum.items.map(function (x) {
      return '<button type="button" class="tab" data-tab="' + esc(x.inst.sym) + '" aria-pressed="' + (state.sel === x.inst.sym) + '">' + esc(x.inst.sym) + '</button>';
    }).join('');
  }

  function renderChart(sum) {
    var x = sum.items.filter(function (it) { return it.inst.sym === state.sel; })[0];
    if (!x) { $('chart').innerHTML = ''; $('chartHead').innerHTML = ''; $('chartNote').textContent = ''; return; }
    var i = x.inst, r = x.r;
    if (!r.last) {
      $('chartHead').innerHTML = '<b>' + esc(i.sym) + '</b>';
      $('chart').innerHTML = '<p class="empty">Нет данных о торгах.</p>';
      $('chartNote').textContent = '';
      return;
    }
    $('chartHead').innerHTML = '<b>' + esc(i.sym) + ' · ' + esc(i.name) + '</b><span class="num">' + money(r.price) + ' · ' + dmy(r.last.d) + '</span>';
    var rows = r.rows.slice(-40), n = rows.length;
    if (n < 3) {
      $('chart').innerHTML = '<p class="empty">Для графика нужно минимум 3 торговых дня, сейчас в данных: ' + n + '. Последняя сессия: максимум ' + nf(r.last.h) + ' ₸, минимум ' + nf(r.last.l) + ' ₸, закрытие ' + nf(r.last.c) + ' ₸.</p>';
      $('chartNote').textContent = 'Добавьте недостающие дни в разделе «Данные и портфель».';
      return;
    }
    var W = 640, H = 296, pl = 8, pr = 68, pt = 14, pb1 = 204, vb = 268;
    var lo = Math.min.apply(null, rows.map(function (a) { return a.l; }));
    var hi = Math.max.apply(null, rows.map(function (a) { return a.h; }));
    var showBuy = i.qty > 0 && i.buy > 0 && Math.abs(i.buy / r.price - 1) <= 0.25;
    if (showBuy) { lo = Math.min(lo, i.buy); hi = Math.max(hi, i.buy); }
    var pad8 = (hi - lo) * 0.08 || 1;
    lo -= pad8; hi += pad8;
    var X = function (k) { return pl + (W - pl - pr) * k / (n - 1); };
    var Y = function (v) { return pt + (pb1 - pt) * (1 - (v - lo) / (hi - lo)); };
    var maxV = Math.max.apply(null, rows.map(function (a) { return a.v; })) || 1;
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="График ' + esc(i.sym) + ': цена закрытия и объём">';
    for (var g = 0; g <= 4; g++) {
      var v = lo + (hi - lo) * g / 4, yy = Y(v).toFixed(1);
      s += '<line class="gl" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + yy + '" y2="' + yy + '"/><text class="axl" x="' + (W - pr + 6) + '" y="' + (+yy + 4) + '">' + nf(v, v >= 1000 ? 0 : 1) + '</text>';
    }
    if (showBuy) {
      var by = Y(i.buy).toFixed(1);
      s += '<line class="buyl" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + by + '" y2="' + by + '"/><text class="axl" x="' + (pl + 4) + '" y="' + (by - 5) + '">ваша покупка ' + nf(i.buy, 0) + '</text>';
    }
    var bw = Math.max(2, (W - pl - pr) / n * 0.6);
    rows.forEach(function (a, k) {
      var px = X(k).toFixed(1);
      s += '<line class="wick" x1="' + px + '" x2="' + px + '" y1="' + Y(a.h).toFixed(1) + '" y2="' + Y(a.l).toFixed(1) + '"/>';
      var up = k === 0 ? (a.o == null ? true : a.c >= a.o) : a.c >= rows[k - 1].c;
      var bh = Math.max(1, a.v / maxV * (vb - 226));
      s += '<rect class="vb ' + (up ? 'up' : 'down') + '" x="' + (X(k) - bw / 2).toFixed(1) + '" y="' + (vb - bh).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '"/>';
    });
    for (var k2 = 1; k2 < n; k2++) {
      var gap = calDays(rows[k2 - 1].d, rows[k2].d) > 7;
      s += '<path class="cl' + (gap ? ' gap' : '') + '" d="M' + X(k2 - 1).toFixed(1) + ' ' + Y(rows[k2 - 1].c).toFixed(1) + ' L' + X(k2).toFixed(1) + ' ' + Y(rows[k2].c).toFixed(1) + '"/>';
      if (gap) s += '<text class="gapl" x="' + ((X(k2 - 1) + X(k2)) / 2).toFixed(1) + '" y="' + (pt + 10) + '" text-anchor="middle">пропуск ' + calDays(rows[k2 - 1].d, rows[k2].d) + ' дн.</text>';
    }
    s += '<circle class="cdot" cx="' + X(n - 1).toFixed(1) + '" cy="' + Y(rows[n - 1].c).toFixed(1) + '" r="4"/>';
    s += '<text class="axl" x="' + pl + '" y="' + (H - 6) + '">' + dm(rows[0].d) + '</text>';
    s += '<text class="axl" x="' + ((pl + W - pr) / 2) + '" y="' + (H - 6) + '" text-anchor="middle">' + dm(rows[Math.floor((n - 1) / 2)].d) + '</text>';
    s += '<text class="axl" x="' + (W - pr) + '" y="' + (H - 6) + '" text-anchor="end">' + dm(rows[n - 1].d) + '</text></svg>';
    $('chart').innerHTML = s;
    var note = 'Линия: цена закрытия, штрихи: диапазон дня от минимума до максимума, столбики: объём. По оси X идут торговые дни из имеющихся данных.';
    if (i.qty > 0 && i.buy > 0 && !showBuy) note += ' Ваша цена покупки (' + money(i.buy, 0) + ') далеко от текущих цен и на график не вынесена.';
    $('chartNote').textContent = note;
  }

  function renderEditor(sum) {
    var h = '';
    sum.items.forEach(function (x) {
      var i = x.inst;
      h += '<div class="prow" data-sym="' + esc(i.sym) + '"><strong>' + esc(i.sym) + '</strong>' +
        '<div class="field"><label>Штук</label><input type="number" min="0" step="1" data-f="qty" value="' + i.qty + '" aria-label="Штук ' + esc(i.sym) + '"></div>' +
        '<div class="field"><label>Цена покупки, ₸</label><input type="number" min="0" step="0.01" data-f="buy" value="' + i.buy + '" aria-label="Цена покупки ' + esc(i.sym) + '"></div>' +
        (i.base ? '<span></span>' : '<button type="button" class="btn" data-del="' + esc(i.sym) + '">Убрать</button>') + '</div>';
    });
    $('posEditor').innerHTML = h;
    var cur = $('rowSym').value;
    $('rowSym').innerHTML = sum.items.map(function (x) { return '<option value="' + esc(x.inst.sym) + '">' + esc(x.inst.sym) + '</option>'; }).join('');
    if (cur && sum.items.some(function (x) { return x.inst.sym === cur; })) $('rowSym').value = cur;
  }

  function renderSources() {
    $('sources').innerHTML = (DATA.sources || []).map(function (s) {
      return '<a href="' + esc(s.u) + '" target="_blank" rel="noopener">' + esc(s.t) + '</a>';
    }).join('');
    $('srcNote').textContent = 'Данные собраны ' + dmy(DATA.collectedOn) + ' с открытых страниц KASE и профильных сайтов. Браузерная страница сама не может обращаться к бирже, поэтому новые торговые дни добавляются вручную, таблицей или с вашего адреса данных (параметр dataUrl в файле data.js). Своя лента котировок KASE доступна по платной подписке.';
    $('refreshBtn').hidden = !CONFIG.dataUrl;
  }

  /* ---------- Помощник ---------- */
  var lastSum = null;
  function greeting() {
    var h = new Date().getHours();
    return h < 12 ? 'Доброе утро!' : h < 18 ? 'Добрый день!' : 'Добрый вечер!';
  }
  function moodOf(sum) {
    var risk = false, buy = false, sell = false;
    sum.items.forEach(function (x) {
      if (x.r.key === 'risk') risk = true;
      if (x.r.key === 'buy') buy = true;
      if (x.r.key === 'sell') sell = true;
    });
    return risk || sell ? 'worried' : buy ? 'happy' : 'calm';
  }
  function setMood(m) {
    $('mouth').setAttribute('d', M[m]);
    var b = $('clipBtn');
    b.className = 'clipbtn mood-' + m;
  }
  function overallBubble(sum) {
    var h = '<p><b>' + greeting() + '</b> ' + (sum.latest ? 'Смотрю данные на ' + dmy(sum.latest) + '. ' : '') + 'Вот что вижу на ближайшие 1–3 дня:</p><ul>';
    sum.items.forEach(function (x) {
      h += '<li><span class="tk">' + esc(x.inst.sym) + '</span> ' + badge(x.r, true) + '</li>';
    });
    h += '</ul>';
    var top = sum.items.filter(function (x) { return x.r.key === 'risk'; })[0];
    if (top) h += '<p>Осторожнее с <b>' + esc(top.inst.sym) + '</b>: ' + esc(top.r.risks[0]) + '.</p>';
    var big = sum.items.filter(function (x) { return x.share >= 50; })[0];
    if (big) h += '<p>На <b>' + esc(big.inst.sym) + '</b> приходится ' + nf(big.share, 0) + ' % стоимости портфеля, поэтому её движение определяет почти весь результат.</p>';
    h += '<p class="hint">Нажмите на меня, и я расскажу подробнее по каждой бумаге. Сделки я не совершаю, решаете вы.</p>';
    return h;
  }
  function itemBubble(x) {
    var r = x.r, h = '<p><b>' + esc(x.inst.sym) + '</b> ' + badge(r, true) + ' · надёжность сигнала ' + r.confText + '</p>';
    var lines = r.risks.slice(0, 2).concat(r.signals.slice(0, 2).map(function (s) { return s.text; }));
    if (lines.length) h += '<ul>' + lines.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>';
    if (r.notes.length) h += '<p class="hint">' + esc(r.notes[0]) + '</p>';
    if (x.pos && x.pos.notes.length) h += '<p class="hint">' + esc(x.pos.notes[0]) + '</p>';
    h += '<p class="hint">Нажмите ещё раз, чтобы перейти к следующей бумаге.</p>';
    return h;
  }
  function renderBubble(sum) {
    var idx = state.clipIdx;
    $('bubble').innerHTML = idx >= 0 && idx < sum.items.length ? itemBubble(sum.items[idx]) : overallBubble(sum);
    setMood(moodOf(sum));
  }

  function lookAt(x, y) {
    ['pupilL', 'pupilR'].forEach(function (id) {
      var p = $(id), box = p.parentNode.getBoundingClientRect();
      var cx = box.left + box.width / 2, cy = box.top + box.height / 2;
      var dx = x - cx, dy = y - cy, d = Math.sqrt(dx * dx + dy * dy) || 1, k = Math.min(1, d / 60);
      p.setAttribute('transform', 'translate(' + (dx / d * 4 * k).toFixed(2) + ' ' + (dy / d * 4 * k).toFixed(2) + ')');
    });
  }

  /* ---------- Сборка и события ---------- */
  function renderAll(skipEditor) {
    var sum = evaluate(isoToday());
    lastSum = sum;
    if (!state.sel || !sum.items.some(function (x) { return x.inst.sym === state.sel; })) {
      state.sel = sum.items.length ? sum.items[0].inst.sym : null;
    }
    renderFresh(sum);
    renderSummary(sum);
    renderCards(sum);
    renderTabs(sum);
    renderChart(sum);
    if (!skipEditor) renderEditor(sum);
    renderBubble(sum);
  }
  function msg(id, text, kind) { var m = $(id); m.textContent = text; m.className = 'msg' + (kind ? ' ' + kind : ''); }
  function addRows(sym, rows) {
    var list = state.extra[sym] || [];
    rows.forEach(function (row) {
      list = list.filter(function (a) { return a.d !== row.d; });
      list.push(row);
    });
    state.extra[sym] = list;
    saveState();
  }

  document.addEventListener('click', function (e) {
    var card = e.target.closest('.card[data-sym]');
    if (card) { state.sel = card.getAttribute('data-sym'); renderAll(true); return; }
    var tab = e.target.closest('[data-tab]');
    if (tab) { state.sel = tab.getAttribute('data-tab'); renderAll(true); return; }
    var del = e.target.closest('[data-del]');
    if (del) {
      var sym = del.getAttribute('data-del');
      state.custom = state.custom.filter(function (c) { return c.sym !== sym; });
      delete state.positions[sym]; delete state.extra[sym];
      saveState(); renderAll(); msg('posMsg', 'Бумага ' + sym + ' убрана.', 'ok');
    }
  });
  $('clipBtn').addEventListener('click', function () {
    var n = lastSum.items.length;
    state.clipIdx = state.clipIdx + 1 >= n ? -1 : state.clipIdx + 1;
    renderBubble(lastSum);
  });
  var raf = 0;
  document.addEventListener('pointermove', function (e) {
    if (raf) return;
    var x = e.clientX, y = e.clientY;
    raf = requestAnimationFrame(function () { raf = 0; lookAt(x, y); });
  });
  $('posEditor').addEventListener('change', function (e) {
    var inp = e.target.closest('input[data-f]');
    if (!inp) return;
    var sym = inp.closest('.prow').getAttribute('data-sym'), v = parseFloat(inp.value);
    if (!isFinite(v) || v < 0) { msg('posMsg', 'Введите число не меньше нуля.', 'err'); return; }
    var po = state.positions[sym] || {};
    po[inp.getAttribute('data-f')] = v;
    state.positions[sym] = po;
    saveState(); renderAll(true); msg('posMsg', 'Сохранено.', 'ok');
  });
  $('addForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var sym = $('aSym').value.trim().toUpperCase();
    if (!/^[A-Z0-9_]{2,12}$/.test(sym)) { msg('posMsg', 'Тикер: 2–12 латинских букв, цифр или «_».', 'err'); return; }
    if (buildModel().some(function (i) { return i.sym === sym; })) { msg('posMsg', 'Бумага ' + sym + ' уже есть.', 'err'); return; }
    state.custom.push({ sym: sym, name: $('aName').value.trim(), qty: Math.max(0, parseFloat($('aQty').value) || 0), buy: Math.max(0, parseFloat($('aBuy').value) || 0) });
    saveState(); $('addForm').reset(); renderAll();
    msg('posMsg', 'Добавлено: ' + sym + '. Теперь внесите её торговые дни справа.', 'ok');
  });
  $('rowForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var d = normDate($('rDate').value);
    var val = function (id) { var s = $(id).value.trim(); return s === '' ? null : parseFloat(s); };
    var o = val('rO'), h = val('rH'), l = val('rL'), c = val('rC'), v = val('rV');
    var bad = d ? validateRow(o, h, l, c, v) : 'укажите дату';
    if (bad) { msg('dataMsg', 'Не сохранил: ' + bad + '.', 'err'); return; }
    addRows($('rowSym').value, [{ d: d, o: o, h: h, l: l, c: c, v: v }]);
    $('rowForm').reset(); renderAll(true);
    msg('dataMsg', 'День ' + dmy(d) + ' сохранён, сигналы пересчитаны.', 'ok');
  });
  $('csvBtn').addEventListener('click', function () {
    var res = parseCsv($('csv').value);
    if (res.errors.length) { msg('dataMsg', res.errors.slice(0, 3).join(' '), 'err'); return; }
    if (!res.rows.length) { msg('dataMsg', 'Не нашёл ни одной строки с данными.', 'err'); return; }
    addRows($('rowSym').value, res.rows);
    $('csv').value = ''; renderAll(true);
    msg('dataMsg', 'Импортировано строк: ' + res.rows.length + '.', 'ok');
  });
  var armed = null;
  $('resetBtn').addEventListener('click', function () {
    var b = this;
    if (!armed) {
      b.classList.add('armed'); b.textContent = 'Нажмите ещё раз';
      armed = setTimeout(function () { armed = null; b.classList.remove('armed'); b.textContent = 'Вернуть данные из поставки'; }, 3000);
      return;
    }
    clearTimeout(armed); armed = null;
    b.classList.remove('armed'); b.textContent = 'Вернуть данные из поставки';
    state.positions = {}; state.extra = {}; state.custom = [];
    saveState(); renderAll(); msg('srcMsg', 'Возвращены исходные данные и портфель.', 'ok');
  });
  $('refreshBtn').addEventListener('click', function () {
    if (!CONFIG.dataUrl) return;
    msg('srcMsg', 'Загружаю…', '');
    fetch(CONFIG.dataUrl, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      var count = 0;
      Object.keys(j).forEach(function (sym) {
        var rows = (j[sym] || []).map(function (a) { return { d: a[0], o: a[1], h: a[2], l: a[3], c: a[4], v: a[5] }; })
          .filter(function (x) { return !validateRow(x.o, x.h, x.l, x.c, x.v) && normDate(x.d); });
        if (rows.length && buildModel().some(function (i) { return i.sym === sym; })) { addRows(sym, rows); count += rows.length; }
      });
      renderAll(true);
      msg('srcMsg', 'Обновлено строк: ' + count + '.', 'ok');
    }).catch(function (err) {
      msg('srcMsg', 'Не удалось загрузить данные: ' + err.message + '.', 'err');
    });
  });

  loadState();
  renderSources();
  renderAll();
})();
