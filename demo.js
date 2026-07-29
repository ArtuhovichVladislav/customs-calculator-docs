(function () {
  'use strict';

  // id уходит в библиотеку как есть, label — только для интерфейса демо.
  var FIXED_COST_DEFS = [
    { id: 'delivery',   label: 'Доставка',         amount: 1400, currency: 'EUR' },
    { id: 'warehouse',  label: 'Склад',            amount: 200,  currency: 'BYN' },
    { id: 'epts',       label: 'ЭПТС',             amount: 70,   currency: 'BYN' },
    { id: 'agentFee',   label: 'Комиссия посредника', amount: 1500, currency: 'BYN' },
    { id: 'customsFee', label: 'Таможенный сбор',  amount: 120,  currency: 'BYN' },
  ];

  var FIXED_COST_CURRENCIES = ['EUR', 'USD', 'BYN'];

  var CURRENCY_SYMBOLS = { EUR: '€', USD: '$', BYN: 'руб.' };

  // В API шесть значений engineType, но различных поведений всего три. UI сгруппирован по
  // этим трём классам; внутри класса «ice» тип уточняется селектом — на суммы он сегодня не
  // влияет, но именно он уходит в engineType и попадает в сниппет кода.
  var ENGINE_CLASSES = {
    ice:      { types: ['fuel', 'hybrid_mhev', 'hybrid_hev', 'hybrid_phev'], fallback: 'fuel' },
    electric: { types: ['electric'],    fallback: 'electric' },
    erev:     { types: ['hybrid_erev'], fallback: 'hybrid_erev' },
  };

  // Объём ДВС не участвует в расчёте только у чисто электрических ТС: гибриды платят
  // утильсбор по строке 1.2 перечня, от объёма двигателя.
  function needsVolume(engineType) { return engineType !== 'electric'; }

  // Разворачивает выбранный класс + уточняющий селект в конкретное значение engineType.
  function resolveEngineType() {
    var cls = ENGINE_CLASSES[getRadio('d-engine')] || ENGINE_CLASSES.ice;
    if (cls.types.length === 1) return cls.fallback;
    var sub = el('d-engine-sub');
    var value = sub ? sub.value : '';
    return cls.types.indexOf(value) !== -1 ? value : cls.fallback;
  }

  // ── Helpers ──────────────────────────────────────────────────────────
  function el(id) { return document.getElementById(id); }
  function fmt(n, d) {
    return n.toLocaleString('ru-RU', {
      minimumFractionDigits: 0,
      maximumFractionDigits: d !== undefined ? d : 2,
    });
  }
  function setText(id, text) { var e = el(id); if (e) e.textContent = text; }

  // У <select> слушаем только change. Если добавить input, панель результата
  // перерисовывается ещё при открытом списке — на мобильных он от этого уезжает.
  function bindInput(node) {
    if (!node) return;
    node.addEventListener('change', runDemo);
    if (node.tagName !== 'SELECT') node.addEventListener('input', runDemo);
  }
  function getRadio(name) {
    var node = document.querySelector('input[name="' + name + '"]:checked');
    return node ? node.value : '';
  }

  // ── Фиксированные расходы ────────────────────────────────────────────

  /**
   * Сегментированный переключатель валюты: три склеенные пилюли с символом.
   * Нативный <select> здесь не годится — на мобильных его выпадающий список
   * отрисовывается не у поля. Обработчик вешаем на группу сразу при создании:
   * общий делегат для `.radios` навешивается один раз при загрузке и до
   * динамически созданных групп не доходит.
   */
  function buildCurrencyPills(def) {
    var group = document.createElement('div');
    group.className = 'radios seg';
    group.id = 'fc-currency-' + def.id;

    FIXED_COST_CURRENCIES.forEach(function (code) {
      var pill = document.createElement('label');
      pill.className = 'rb' + (code === def.currency ? ' on' : '');
      pill.title = code;

      var input = document.createElement('input');
      input.type = 'radio';
      input.name = 'fc-currency-' + def.id;
      input.value = code;
      input.checked = code === def.currency;

      pill.appendChild(input);
      pill.appendChild(document.createTextNode(CURRENCY_SYMBOLS[code] || code));
      group.appendChild(pill);
    });

    group.addEventListener('click', function (e) {
      var pill = e.target.closest('.rb');
      if (!pill) return;
      group.querySelectorAll('.rb').forEach(function (p) { p.classList.remove('on'); });
      pill.classList.add('on');
      pill.querySelector('input').checked = true;
      runDemo();
    });

    return group;
  }

  // Поля ввода и строки результата строятся из одного списка, чтобы они не разъезжались.
  function renderFixedCostInputs() {
    var host = el('d-fixed-costs');
    if (!host) return;

    FIXED_COST_DEFS.forEach(function (def) {
      // Та же разметка, что у остальных полей калькулятора (.df + .df-price),
      // чтобы шрифт подписи и отступы совпадали без отдельных стилей.
      var field = document.createElement('div');
      field.className = 'df';

      var label = document.createElement('label');
      label.setAttribute('for', 'fc-amount-' + def.id);
      label.textContent = def.label;

      var pair = document.createElement('div');
      pair.className = 'df-price';

      var amount = document.createElement('input');
      amount.type = 'number';
      amount.min = '0';
      amount.id = 'fc-amount-' + def.id;
      amount.value = def.amount;

      pair.appendChild(amount);
      pair.appendChild(buildCurrencyPills(def));
      field.appendChild(label);
      field.appendChild(pair);
      host.appendChild(field);

      bindInput(amount);
    });
  }

  // Собирает массив в том виде, в котором его ждёт библиотека.
  function readFixedCosts() {
    return FIXED_COST_DEFS.map(function (def) {
      var amountNode = el('fc-amount-' + def.id);
      var checked = document.querySelector(
        'input[name="fc-currency-' + def.id + '"]:checked');
      return {
        id: def.id,
        amount: amountNode ? parseFloat(amountNode.value) || 0 : def.amount,
        currency: checked ? checked.value : def.currency,
      };
    });
  }

  // Каждый расход показываем в той валюте, в которой он задан — так строка совпадает
  // с полем ввода. В расчёт он всё равно идёт через конвертацию в EUR внутри библиотеки.
  function renderFixedCostRows(costs) {
    var host = el('res-fixed');
    if (!host) return;
    host.textContent = '';

    costs.forEach(function (cost, i) {
      var row = document.createElement('div');
      row.className = 'rrow';

      var rl = document.createElement('span');
      rl.className = 'rl';
      rl.textContent = FIXED_COST_DEFS[i].label;

      var rd = document.createElement('span');
      rd.className = 'rd';

      var rv = document.createElement('span');
      rv.className = 'rv';
      rv.textContent = fmt(cost.amount) + ' ' + (CURRENCY_SYMBOLS[cost.currency] || cost.currency);

      row.appendChild(rl);
      row.appendChild(rd);
      row.appendChild(rv);
      host.appendChild(row);
    });
  }

  // ── Radio button UI ──────────────────────────────────────────────────
  document.querySelectorAll('.radios').forEach(function (group) {
    group.addEventListener('click', function (e) {
      var label = e.target.closest('.rb');
      if (!label) return;
      var input = label.querySelector('input[type="radio"]');
      if (!input) return;
      group.querySelectorAll('.rb').forEach(function (lb) { lb.classList.remove('on'); });
      label.classList.add('on');
      input.checked = true;
      runDemo();
    });
  });

  // ── Inputs ──────────────────────────────────────────────────────────
  // d-currency сюда не входит: это группа .radios, её ведёт делегат выше.
  ['d-price', 'd-engine-sub', 'd-volume', 'd-discount',
   'd-commission', 'd-usd', 'd-eur'].forEach(function (id) {
    bindInput(el(id));
  });

  // ── Token builders ───────────────────────────────────────────────────
  function kw(t)  { return '<span class="t-kw">'   + t + '</span>'; }
  function fn(t)  { return '<span class="t-fn">'   + t + '</span>'; }
  function key(t) { return '<span class="t-key">'  + t + '</span>'; }
  function str(t) { return '<span class="t-str">"' + t + '"</span>'; }
  function num(t) { return '<span class="t-num">'  + t + '</span>'; }
  function bl(t)  { return '<span class="t-bool">' + t + '</span>'; }
  function cm(t)  { return '<span class="t-cm">// ' + t + '</span>'; }

  // ── Code snippet builder ─────────────────────────────────────────────
  function buildSnippet(p, result) {
    var lines = [];
    lines.push(kw('const') + ' result = ' + fn('CustomsCalc') + '.calculate({');
    lines.push('  ' + key('age')        + ':        ' + str(p.age) + ',');
    lines.push('  ' + key('price')      + ':      '   + num(p.price) + ',');
    lines.push('  ' + key('currency')   + ':   '      + str(p.currency.toUpperCase()) + ',');
    lines.push('  ' + key('engineType') + ': '        + str(p.engineType) + ',');
    if (needsVolume(p.engineType)) {
      lines.push('  ' + key('volume') + ':     ' + num(p.volume) + ',');
    }
    lines.push('  ' + key('face')       + ':       '  + str(p.face) + ',');
    lines.push('  ' + key('discount')   + ':   '      + bl(p.discount) + ',');
    if (p.commission) {
      lines.push('  ' + key('commission') + ': ' + num(p.commission) + ',');
    }
    lines.push('  ' + key('fixedCosts') + ': [');
    p.fixedCosts.forEach(function (item, i) {
      var comma = i < p.fixedCosts.length - 1 ? ',' : '';
      lines.push(
        '    { ' + key('id') + ': ' + str(item.id) + ', ' +
        key('amount') + ': ' + num(item.amount) + ', ' +
        key('currency') + ': ' + str(item.currency) + ' }' + comma
      );
    });
    lines.push('  ],');
    lines.push(
      '  ' + key('rates') + ':      { ' +
      key('usd') + ': ' + num(p.rates.usd) + ', ' +
      key('eur') + ': ' + num(p.rates.eur) + ' }'
    );
    lines.push('});');
    lines.push('');
    lines.push(cm('→ {'));
    lines.push(cm('  priceEur:      ' + result.priceEur.toFixed(2)));
    lines.push(cm('  priceUsd:      ' + result.priceUsd.toFixed(2)));
    lines.push(cm('  dutyEur:       ' + result.dutyEur.toFixed(2)));
    lines.push(cm('  dutyNote:      "' + result.dutyNote + '"'));
    lines.push(cm('  vatEur:        ' + result.vatEur.toFixed(2)));
    lines.push(cm('  utilByn:       ' + result.utilByn.toFixed(2)));
    lines.push(cm('  commissionEur: ' + result.commissionEur.toFixed(2)));
    lines.push(cm('  totalEur:      ' + result.totalEur.toFixed(2)));
    lines.push(cm('  totalUsd:      ' + result.totalUsd.toFixed(2)));
    lines.push(cm('}'));
    return lines.join('\n');
  }

  // ── Plain-text snippet for clipboard ─────────────────────────────────
  function buildPlainSnippet(p, result) {
    var lines = [];
    lines.push('const result = CustomsCalc.calculate({');
    lines.push('  age:        "' + p.age + '",');
    lines.push('  price:      ' + p.price + ',');
    lines.push('  currency:   "' + p.currency.toUpperCase() + '",');
    lines.push('  engineType: "' + p.engineType + '",');
    if (needsVolume(p.engineType)) lines.push('  volume:     ' + p.volume + ',');
    lines.push('  face:       "' + p.face + '",');
    lines.push('  discount:   ' + p.discount + ',');
    if (p.commission) lines.push('  commission: ' + p.commission + ',');
    lines.push('  fixedCosts: [');
    p.fixedCosts.forEach(function (item, i) {
      var comma = i < p.fixedCosts.length - 1 ? ',' : '';
      lines.push('    { id: "' + item.id + '", amount: ' + item.amount + ', currency: "' + item.currency + '" }' + comma);
    });
    lines.push('  ],');
    lines.push('  rates: { usd: ' + p.rates.usd + ', eur: ' + p.rates.eur + ' }');
    lines.push('});');
    lines.push('');
    lines.push('// → {');
    lines.push('//   priceEur:      ' + result.priceEur.toFixed(2));
    lines.push('//   priceUsd:      ' + result.priceUsd.toFixed(2));
    lines.push('//   dutyEur:       ' + result.dutyEur.toFixed(2));
    lines.push('//   dutyNote:      "' + result.dutyNote + '"');
    lines.push('//   vatEur:        ' + result.vatEur.toFixed(2));
    lines.push('//   utilByn:       ' + result.utilByn.toFixed(2));
    lines.push('//   commissionEur: ' + result.commissionEur.toFixed(2));
    lines.push('//   totalEur:      ' + result.totalEur.toFixed(2));
    lines.push('//   totalUsd:      ' + result.totalUsd.toFixed(2));
    lines.push('// }');
    return lines.join('\n');
  }

  // ── Main ─────────────────────────────────────────────────────────────
  var lastParams, lastResult;

  function runDemo() {
    var engineType = resolveEngineType();

    var subWrap = el('d-engine-sub-wrap');
    if (subWrap) {
      var cls = ENGINE_CLASSES[getRadio('d-engine')] || ENGINE_CLASSES.ice;
      subWrap.style.display = cls.types.length > 1 ? '' : 'none';
    }
    var volumeWrap = el('d-volume-wrap');
    if (volumeWrap) volumeWrap.style.display = needsVolume(engineType) ? '' : 'none';

    var volumeLabel = el('d-volume-label');
    if (volumeLabel) {
      volumeLabel.textContent = engineType === 'fuel'
        ? 'Объём двигателя, см³'
        : 'Объём ДВС, см³';
    }

    var face = getRadio('d-face');
    var discountWrap = el('d-discount-wrap');
    // Льгота Указа №140 — только для физлиц, библиотека её для юрлица игнорирует.
    if (discountWrap) discountWrap.style.display = face === 'legal' ? 'none' : '';

    var faceHint = el('d-face-hint');
    if (faceHint) {
      faceHint.textContent = face === 'legal'
        ? 'Утильсбор по ставкам юрлиц, НДС 20% (кроме электро), льгота не применяется.'
        : '';
    }

    var price  = parseFloat(el('d-price').value) || 0;
    var volume = parseFloat(el('d-volume').value) || 0;
    if (price <= 0) return;
    if (needsVolume(engineType) && volume <= 0) return;

    var params = {
      age:        getRadio('d-age'),
      price:      price,
      currency:   getRadio('d-currency'),
      engineType: engineType,
      volume:     volume,
      face:       face,
      discount:   face !== 'legal' && el('d-discount').checked,
      commission: parseFloat(el('d-commission').value) || 0,
      fixedCosts: readFixedCosts(),
      rates: {
        usd: parseFloat(el('d-usd').value) || 2.82,
        eur: parseFloat(el('d-eur').value) || 3.3,
      },
    };

    var result = CustomsCalc.calculate(params);
    lastParams = params;
    lastResult = result;

    // Update result panel
    var currUp = params.currency.toUpperCase();
    var sym = currUp === 'EUR' ? '€' : '$';
    var priceDisp = currUp === 'EUR' ? result.priceEur : result.priceUsd;

    // Комиссия — процент от стоимости, поэтому показываем её в той же валюте, что и стоимость.
    // Библиотека отдаёт commissionEur, пересчёт в USD — задача отображения.
    var commissionDisp = currUp === 'EUR'
      ? result.commissionEur
      : result.commissionEur * params.rates.eur / params.rates.usd;

    setText('res-price', fmt(priceDisp) + ' ' + sym);
    setText('res-commission', fmt(commissionDisp) + ' ' + sym);
    // dutyNote приходит без оформления, скобки — забота интерфейса. Печатаем слева
    // у подписи строки, а не приклеиваем к сумме: справа остаётся только число.
    setText('res-duty-label', result.dutyNote ? ' (' + result.dutyNote + ')' : '');
    setText('res-duty', fmt(result.dutyEur) + ' €');
    var vatRow = el('res-vat-row');
    if (vatRow) vatRow.style.display = result.vatEur ? '' : 'none';
    setText('res-vat', fmt(result.vatEur) + ' €');
    setText('res-util', fmt(result.utilByn) + ' руб.');
    renderFixedCostRows(params.fixedCosts);
    setText('res-total-eur', Math.round(result.totalEur) + ' €');
    setText('res-total-usd', '≈ ' + Math.round(result.totalUsd) + ' $');

    // Update code snippet
    var codeEl = el('live-code');
    if (codeEl) codeEl.innerHTML = buildSnippet(params, result);
  }

  // ── Copy button ───────────────────────────────────────────────────────
  el('copy-btn').addEventListener('click', function () {
    if (!lastParams || !lastResult) return;
    var text = buildPlainSnippet(lastParams, lastResult);
    navigator.clipboard.writeText(text).then(function () {
      var btn = el('copy-btn');
      btn.textContent = 'copied!';
      btn.classList.add('done');
      setTimeout(function () {
        btn.textContent = 'copy';
        btn.classList.remove('done');
      }, 1800);
    });
  });

  // ── Init ─────────────────────────────────────────────────────────────
  renderFixedCostInputs();
  runDemo();
}());
