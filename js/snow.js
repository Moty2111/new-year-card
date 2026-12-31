/*!
 * snow.js — лёгкий движок падающего снега на Canvas 2D (vanilla JS, без зависимостей).
 *
 * Подключение: <script src="js/snow.js" defer></script>
 * API: window.Snowfall.{ init, setEnabled, burst, setWind, destroy, isEnabled }
 *   Snowfall.init(canvas, options?)  — инициализация/переинициализация на <canvas>
 *   Snowfall.setEnabled(bool)        — вкл/выкл снег (false: стоп цикла + очистка)
 *   Snowfall.burst(x, y, count=24)   — праздничный всплеск снежинок из точки (CSS px)
 *   Snowfall.setWind(x, y)           — мягкий ветер, x/y в диапазоне -1..1
 *   Snowfall.destroy()               — снять слушатели и остановить цикл
 *   Snowfall.isEnabled()             — текущее состояние
 *
 * Содержит: спрайты снежинок (soft/star), три слоя глубины, частицы burst
 * с трением и гравитацией, адаптацию под DPR и размер окна, паузу при
 * скрытой вкладке, опциональный respectReducedMotion (по умолчанию false —
 * снег идёт всегда, даже при prefers-reduced-motion: reduce).
 */
(function () {
  'use strict';

  var TAU = Math.PI * 2;

  // Значения по умолчанию (можно переопределить в init(canvas, options)).
  var DEFAULTS = {
    density: 0.62,                              // относительная плотность снега (облегчено для слабых ПК)
    maxFlakes: null,                            // потолок частиц (null => авто: 56 desktop / 30 mobile)
    colors: ['#ffffff', '#edf8ff', '#fff3d6'],  // белые / голубоватые / тёплые
    respectReducedMotion: false                  // уважать prefers-reduced-motion
  };

  // Слои глубины: доля частиц, размер (CSS px), скорость (px/s), прозрачность,
  // покачивание, вращение, множитель ветра и параметры спрайта.
  var LAYERS = [
    {
      // Дальний план: мелкие мягкие боке-пятна, почти не реагируют на ветер.
      share: 0.44, rMin: 1.2, rMax: 2.2, speedMin: 16, speedMax: 28,
      alphaMin: 0.42, alphaMax: 0.62, swayMin: 5, swayMax: 14,
      freqMin: 0.25, freqMax: 0.55, rotSpeed: 0.3, wind: 0.35,
      type: 'soft', halo: 1.4, spriteSize: 48, blur: 0
    },
    {
      // Средний план: небольшие звёздчатые снежинки (без размытия — легче рендер).
      share: 0.34, rMin: 2.1, rMax: 3.3, speedMin: 32, speedMax: 52,
      alphaMin: 0.62, alphaMax: 0.84, swayMin: 9, swayMax: 22,
      freqMin: 0.32, freqMax: 0.75, rotSpeed: 0.55, wind: 0.65,
      type: 'star', halo: 1.6, spriteSize: 64, blur: 0
    },
    {
      // Ближний план: крупные яркие снежинки, полный ветер (без размытия).
      share: 0.22, rMin: 3.4, rMax: 5.6, speedMin: 58, speedMax: 90,
      alphaMin: 0.82, alphaMax: 0.98, swayMin: 14, swayMax: 30,
      freqMin: 0.4, freqMax: 0.9, rotSpeed: 0.75, wind: 1,
      type: 'star', halo: 1.85, spriteSize: 96, blur: 0
    }
  ];

  // Текущее (единственное) состояние; null — снег не инициализирован.
  var S = null;

  /* ---------- Мелкие утилиты ---------- */

  // Ограничение значения отрезком [a, b].
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  // Случайное число в диапазоне [a, b).
  function rand(a, b) { return a + Math.random() * (b - a); }
  // Проверка на конечное число (отсекает NaN/Infinity).
  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  // Преобразует CSS-цвет (#rgb, #rrggbb, rgb()/rgba()) в массив [r, g, b].
  // Некорректное значение заменяется на белый.
  function parseColor(css) {
    if (typeof css !== 'string') return [255, 255, 255];
    var s = css.trim();
    var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
    if (m) {
      var h = m[1];
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
    m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s);
    if (m) return [clamp(+m[1], 0, 255), clamp(+m[2], 0, 255), clamp(+m[3], 0, 255)];
    return [255, 255, 255];
  }

  // Объединяет пользовательские опции со значениями по умолчанию,
  // отбрасывая некорректные и ограничивая диапазоны.
  function mergeOptions(options) {
    var src = options && typeof options === 'object' ? options : {};
    var o = {
      density: DEFAULTS.density,
      maxFlakes: DEFAULTS.maxFlakes,
      colors: DEFAULTS.colors.slice(),
      respectReducedMotion: DEFAULTS.respectReducedMotion
    };
    if (isNum(src.density) && src.density > 0) o.density = clamp(src.density, 0.05, 3);
    if (isNum(src.maxFlakes) && src.maxFlakes > 0) o.maxFlakes = Math.floor(src.maxFlakes);
    if (Array.isArray(src.colors)) {
      var cols = src.colors.filter(function (c) { return typeof c === 'string' && c.trim(); });
      if (cols.length) o.colors = cols.slice(0, 8); // не больше 8 цветов-спрайтов
    }
    if (typeof src.respectReducedMotion === 'boolean') o.respectReducedMotion = src.respectReducedMotion;
    return o;
  }

  /* ---------- Спрайты (рендерятся один раз, не в цикле) ---------- */

  // Рисует спрайт снежинки заданного слоя и цвета на отдельном canvas.
  // type 'soft' — мягкое боке-пятно, 'star' — ореол + шестилучевая снежинка.
  function makeSprite(layer, rgb) {
    var size = layer.spriteSize;
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    // halo — запас вокруг видимого радиуса, чтобы ореол не обрезался краем.
    var sp = { canvas: canvas, halo: layer.halo, rotate: layer.type === 'star' };
    var g = canvas.getContext('2d');
    if (!g) return sp;

    var cx = size / 2;
    var R = size / (2 * layer.halo); // визуальный радиус внутри спрайта
    var rgbStr = rgb[0] + ',' + rgb[1] + ',' + rgb[2];
    var grad = g.createRadialGradient(cx, cx, 0, cx, cx, size / 2);

    if (layer.type === 'soft') {
      // Дальний план: мягкое боке-пятно.
      grad.addColorStop(0, 'rgba(255,255,255,0.95)');
      grad.addColorStop(0.3, 'rgba(' + rgbStr + ',0.85)');
      grad.addColorStop(0.6, 'rgba(' + rgbStr + ',0.32)');
      grad.addColorStop(1, 'rgba(' + rgbStr + ',0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(cx, cx, size / 2, 0, TAU);
      g.fill();
      return sp;
    }

    // Средний/ближний план: ореол + шестилучевая снежинка.
    grad.addColorStop(0, 'rgba(' + rgbStr + ',0.5)');
    grad.addColorStop(0.42, 'rgba(' + rgbStr + ',0.16)');
    grad.addColorStop(1, 'rgba(' + rgbStr + ',0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(cx, cx, size / 2, 0, TAU);
    g.fill();

    // Центральное ядро снежинки.
    g.fillStyle = 'rgba(' + rgbStr + ',0.92)';
    g.beginPath();
    g.arc(cx, cx, R * 0.34, 0, TAU);
    g.fill();

    // Шесть лучей (шаг 60°) с парой боковых веточек на каждом.
    g.strokeStyle = 'rgba(255,255,255,0.94)';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    var armW = Math.max(1.1, R * 0.115);
    for (var i = 0; i < 6; i++) {
      var a = (Math.PI / 3) * i;
      var ca = Math.cos(a), sa = Math.sin(a);
      g.lineWidth = armW;
      g.beginPath();
      g.moveTo(cx, cx);
      g.lineTo(cx + ca * R, cx + sa * R);
      g.stroke();
      // Пара коротких боковых веточек на луче (на 58% длины, под углом ±0.72 рад).
      g.lineWidth = armW * 0.8;
      var bx = cx + ca * R * 0.58, by = cx + sa * R * 0.58;
      for (var s = -1; s <= 1; s += 2) {
        var ba = a + s * 0.72;
        g.beginPath();
        g.moveTo(bx, by);
        g.lineTo(bx + Math.cos(ba) * R * 0.3, by + Math.sin(ba) * R * 0.3);
        g.stroke();
      }
    }
    return sp;
  }

  // Собирает таблицу спрайтов: [слой][цвет].
  function buildSprites(colors) {
    var rgbs = colors.map(parseColor);
    var out = [];
    for (var li = 0; li < LAYERS.length; li++) {
      var row = [];
      for (var ci = 0; ci < rgbs.length; ci++) row.push(makeSprite(LAYERS[li], rgbs[ci]));
      out.push(row);
    }
    return out;
  }

  /* ---------- Частицы ---------- */

  // Создаёт одну снежинку: слой выбирается по share, размер/скорость
  // масштабируются под площадь и высоту окна.
  // spread = true — сразу по всей высоте (старт/ресайз), false — над верхним краем.
  function createFlake(st, spread) {
    var r = Math.random();
    // Кумулятивное распределение по долям слоёв (0.44 / 0.78 / 1.0).
    var li = r < LAYERS[0].share ? 0 : (r < LAYERS[0].share + LAYERS[1].share ? 1 : 2);
    var L = LAYERS[li];
    // Лёгкая адаптация размера/скорости к площади и высоте окна.
    var sizeScale = clamp(Math.sqrt((st.W * st.H) / (1280 * 720)), 0.72, 1.2);
    var speedScale = clamp(st.H / 800, 0.65, 1.35);
    // Направление вращения случайное; нулевая скорость заменяется на +rotSpeed.
    var rotSpeed = rand(-L.rotSpeed, L.rotSpeed);
    if (!rotSpeed) rotSpeed = L.rotSpeed;
    return {
      layer: li,
      x: rand(-24, st.W + 24),                    // запас за краями, чтобы снежинки влетали плавно
      y: spread ? rand(-st.H * 0.05, st.H) : rand(-40, -8),
      r: rand(L.rMin, L.rMax) * sizeScale,
      v: rand(L.speedMin, L.speedMax) * speedScale,
      a: rand(L.alphaMin, L.alphaMax),
      ci: (Math.random() * st.sprites[li].length) | 0, // индекс цвета-спрайта
      swayAmp: rand(L.swayMin, L.swayMax),
      swayFreq: rand(L.freqMin, L.freqMax),
      swayPhase: rand(0, TAU),
      rot: rand(0, TAU),
      rotSpeed: rotSpeed,
      wind: L.wind
    };
  }

  // Сколько снежинок нужно при текущем размере окна и density.
  function targetCount(st) {
    var mobile = st.W < 768;
    var max = st.opts.maxFlakes != null
      ? clamp(st.opts.maxFlakes, 1, 400)
      : (mobile ? 30 : 56);
    // Базовое количество при density по умолчанию (0.62): 26 (mobile) / 50 (desktop).
    var base = mobile ? 26 : 50;
    var n = Math.round(base * st.opts.density / DEFAULTS.density);
    return clamp(n, 1, max);
  }

  // Подгоняет число снежинок к целевому: лишние удаляются с конца,
  // недостающие создаются сразу распределёнными по экрану.
  function syncCount(st) {
    var n = targetCount(st);
    while (st.flakes.length > n) st.flakes.pop();
    while (st.flakes.length < n) st.flakes.push(createFlake(st, true));
  }

  /* ---------- Размеры и DPR ---------- */

  // Измеряет canvas, выставляет буфер с учётом DPR (не выше 1.25 — экономия
  // производительности на слабом рендере), переносит снежинки при изменении
  // размера и синхронизирует их количество.
  function measure(st) {
    var canvas = st.canvas;
    var W = canvas.clientWidth || window.innerWidth || 1;
    var H = canvas.clientHeight || window.innerHeight || 1;
    // Ограничение DPR: буфер меньше в разы, снег всё равно мягкий и лёгкий.
    var dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    if (!(dpr > 0)) dpr = 1;

    var bw = Math.max(1, Math.round(W * dpr));
    var bh = Math.max(1, Math.round(H * dpr));
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;

    var prevW = st.W, prevH = st.H;
    st.W = W;
    st.H = H;
    st.dpr = dpr;
    // Переводим контекст в CSS-пиксели: рисуем в координатах 0..W / 0..H.
    st.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Пропорционально переносим уже летящие снежинки при изменении окна.
    if (prevW && prevH && (prevW !== W || prevH !== H)) {
      var sx = W / prevW, sy = H / prevH;
      for (var i = 0; i < st.flakes.length; i++) {
        st.flakes[i].x *= sx;
        st.flakes[i].y *= sy;
      }
    }
    syncCount(st);
  }

  // Отложенная (debounce 120 мс) реакция на resize/orientationchange/ResizeObserver:
  // несколько событий подряд сливаются в одно измерение.
  function scheduleResize(st) {
    if (st.resizeTimer) clearTimeout(st.resizeTimer);
    st.resizeTimer = setTimeout(function () {
      st.resizeTimer = 0;
      if (S !== st) return; // состояние уже переинициализировано/уничтожено
      var W = st.canvas.clientWidth || window.innerWidth || 1;
      var H = st.canvas.clientHeight || window.innerHeight || 1;
      var dpr = Math.min(window.devicePixelRatio || 1, 1.25) || 1;
      if (W === st.W && H === st.H && dpr === st.dpr) return; // размер не изменился — не трогаем canvas
      measure(st);
    }, 120);
  }

  /* ---------- Анимация ---------- */

  // Цикл нужен, если вкладка видима, анимация не отключена опцией
  // respectReducedMotion и есть что рисовать: включённый снег или активные burst.
  function shouldRun(st) {
    return !!(st && st.visible && !st.reduced && (st.enabled || st.bursts.length > 0));
  }

  // Один шаг физики за dt секунд: ветер, движение снежинок, частицы burst.
  function step(st, dt) {
    // Плавное сглаживание ветра (экспоненциальное приближение к цели).
    var k = 1 - Math.exp(-dt * 3.5);
    st.windX += (st.windTX - st.windX) * k;
    st.windY += (st.windTY - st.windY) * k;

    if (st.enabled) {
      var W = st.W, H = st.H;
      var windX = st.windX * 90; // px/s для ближнего слоя при ветре 1
      var windY = st.windY * 40;
      for (var i = 0; i < st.flakes.length; i++) {
        var f = st.flakes[i];
        // Покачивание: производная синуса (cos) даёт горизонтальную скорость.
        f.swayPhase += f.swayFreq * dt;
        var swayV = Math.cos(f.swayPhase) * f.swayAmp * f.swayFreq;
        f.x += (swayV + windX * f.wind) * dt;
        f.y += (f.v + windY * f.wind) * dt;
        f.rot += f.rotSpeed * dt;
        if (f.rot > TAU) f.rot -= TAU;
        else if (f.rot < 0) f.rot += TAU;

        // Запас m — радиус снежинки плюс 6 px, чтобы переносить за экран целиком.
        var m = f.r * 2 + 6;
        // Вышла за нижний/верхний край — переносим на противоположный со случайным x.
        if (f.y - m > H) { f.y = -m; f.x = rand(-24, W + 24); }
        else if (f.y + m < 0) { f.y = H + m; f.x = rand(-24, W + 24); }
        // Вышла за боковой край — возвращаем с другой стороны.
        if (f.x - m > W) f.x = -m;
        else if (f.x + m < 0) f.x = W + m;
      }
    }

    // Частицы burst: трение, гравитация, затухание.
    // Идём с конца, чтобы безопасно удалять погасшие через splice.
    var arr = st.bursts;
    for (var j = arr.length - 1; j >= 0; j--) {
      var p = arr[j];
      p.life -= dt;
      if (p.life <= 0) { arr.splice(j, 1); continue; }
      var drag = Math.exp(-p.drag * dt);
      p.vx *= drag;
      p.vy = p.vy * drag + p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.rotSpeed * dt;
    }
  }

  // Рисует фоновые снежинки по слоям.
  function drawFlakes(st) {
    var ctx = st.ctx, dpr = st.dpr, W = st.W, H = st.H;
    // По слоям: дальний — без вращения (одна трансформация на слой),
    // средний/ближний — с поворотом спрайта.
    for (var li = 0; li < LAYERS.length; li++) {
      var row = st.sprites[li];
      var rotMode = LAYERS[li].type === 'star';
      if (!rotMode) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (var i = 0; i < st.flakes.length; i++) {
        var f = st.flakes[i];
        if (f.layer !== li) continue;
        // Отсечение невидимых: за пределами экрана с запасом 32 px.
        if (f.x < -32 || f.x > W + 32 || f.y < -32 || f.y > H + 32) continue;
        var sp = row[f.ci] || row[0];
        var half = f.r * sp.halo;
        ctx.globalAlpha = f.a;
        if (rotMode) {
          // Матрица поворота сразу в пикселях буфера (dpr) с переносом в (f.x, f.y).
          var c = Math.cos(f.rot) * dpr, s = Math.sin(f.rot) * dpr;
          ctx.setTransform(c, s, -s, c, f.x * dpr, f.y * dpr);
          ctx.drawImage(sp.canvas, -half, -half, half * 2, half * 2);
        } else {
          ctx.drawImage(sp.canvas, f.x - half, f.y - half, half * 2, half * 2);
        }
      }
    }
    // Возвращаем базовую трансформацию и прозрачность.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
  }

  // Рисует частицы праздничных всплесков (спрайты ближнего слоя):
  // к концу жизни частица уменьшается и растворяется.
  function drawBursts(st) {
    var arr = st.bursts;
    if (!arr.length) return;
    var ctx = st.ctx, dpr = st.dpr;
    var row = st.sprites[st.sprites.length - 1]; // ближние звёздные спрайты
    for (var i = 0; i < arr.length; i++) {
      var p = arr[i];
      var t = clamp(p.life / p.maxLife, 0, 1); // оставшаяся доля жизни 0..1
      var sp = row[p.ci % row.length];
      var r = p.r * (0.55 + 0.45 * t);          // плавное уменьшение радиуса
      var half = r * sp.halo;
      var c = Math.cos(p.rot) * dpr, s = Math.sin(p.rot) * dpr;
      ctx.globalAlpha = p.alpha * Math.pow(t, 1.4); // нелинейное затухание прозрачности
      ctx.setTransform(c, s, -s, c, p.x * dpr, p.y * dpr);
      ctx.drawImage(sp.canvas, -half, -half, half * 2, half * 2);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
  }

  // Полный кадр: очистка, снежинки (если включены), всплески.
  function render(st) {
    var ctx = st.ctx;
    ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    ctx.clearRect(0, 0, st.W, st.H);
    if (st.enabled) drawFlakes(st);
    drawBursts(st);
  }

  // Полная очистка canvas (в том числе при выключении снега/уничтожении).
  function clearAll(st) {
    var ctx = st.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, st.canvas.width, st.canvas.height);
    ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
  }

  // Кадр анимационного цикла (requestAnimationFrame).
  function tick(now) {
    var st = S;
    if (!st) return;
    st.raf = 0;
    if (!shouldRun(st)) {
      st.running = false;
      st.lastTime = null;
      st.lastPaint = 0;
      return;
    }
    // Ограничение ~30 кадрами в секунду: на слабом рендере снег остаётся
    // плавным, но не отнимает каждый кадр у остальной страницы.
    if (st.lastPaint && now - st.lastPaint < 30) {
      st.raf = requestAnimationFrame(tick);
      return;
    }
    st.lastPaint = now;

    var dt = st.lastTime == null ? 0 : (now - st.lastTime) / 1000;
    st.lastTime = now;
    if (!(dt > 0)) dt = 0;
    if (dt > 0.05) dt = 0.05; // кламп: после паузы/скрытия вкладки нет скачка

    step(st, dt);
    render(st);

    if (!shouldRun(st)) {
      // Последний burst погас, а основной снег выключен — очищаем и встаём.
      st.running = false;
      st.lastTime = null;
      st.lastPaint = 0;
      if (!st.enabled) clearAll(st);
      return;
    }
    st.raf = requestAnimationFrame(tick);
  }

  // Запускает цикл rAF, если он ещё не идёт и есть что анимировать.
  function startLoop(st) {
    if (!st || st.running || !shouldRun(st)) return;
    st.running = true;
    st.lastTime = null;
    st.lastPaint = 0;
    st.raf = requestAnimationFrame(tick);
  }

  // Останавливает цикл rAF (без очистки canvas).
  function stopLoop(st) {
    if (!st) return;
    if (st.raf) cancelAnimationFrame(st.raf);
    st.raf = 0;
    st.running = false;
    st.lastTime = null;
  }

  /* ---------- Подписка на медиазапрос reduced-motion ---------- */

  // Кроссбраузерное добавление/удаление слушателя matchMedia
  // (старые Safari используют addListener/removeListener).
  function addMQ(mq, fn) {
    if (mq.addEventListener) mq.addEventListener('change', fn);
    else if (mq.addListener) mq.addListener(fn);
  }

  function removeMQ(mq, fn) {
    if (mq.removeEventListener) mq.removeEventListener('change', fn);
    else if (mq.removeListener) mq.removeListener(fn);
  }

  /* ---------- Публичный API ---------- */

  // Инициализирует (или переинициализирует) снег на переданном <canvas>.
  // Возвращает true при успехе, false — если canvas/контекст недоступны.
  function init(canvas, options) {
    if (!canvas || typeof canvas.getContext !== 'function') return false;
    if (S) destroy();

    var ctx = null;
    try { ctx = canvas.getContext('2d'); } catch (e) { ctx = null; }
    if (!ctx) return false;

    var opts = mergeOptions(options);
    var st = {
      canvas: canvas,
      ctx: ctx,
      opts: opts,
      sprites: buildSprites(opts.colors),
      W: 0, H: 0, dpr: 1,
      flakes: [],
      bursts: [],
      enabled: true,
      running: false,
      raf: 0,
      lastTime: null,
      visible: !document.hidden,
      windX: 0, windY: 0, windTX: 0, windTY: 0,
      reduced: false,
      mq: null, onMq: null,
      ro: null, resizeTimer: 0, onResize: null, onVis: null
    };
    S = st;

    // prefers-reduced-motion: флаг учитывается только при respectReducedMotion: true.
    // По умолчанию (false) снег идёт всегда, даже если система просит меньше анимаций.
    if (window.matchMedia) {
      st.mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      st.reduced = !!(opts.respectReducedMotion && st.mq.matches);
      st.onMq = function () {
        if (S !== st) return;
        st.reduced = !!(st.opts.respectReducedMotion && st.mq.matches);
        // При снятии ограничения возобновляем цикл, если снег включён и вкладка видима.
        if (st.enabled && st.visible) startLoop(st);
      };
      addMQ(st.mq, st.onMq);
    }

    // Пауза, когда вкладка скрыта (экономия ресурсов и корректный dt после возврата).
    st.onVis = function () {
      if (S !== st) return;
      st.visible = !document.hidden;
      if (!st.visible) stopLoop(st);
      else if (st.enabled) startLoop(st);
    };
    document.addEventListener('visibilitychange', st.onVis);

    // Ресайз окна: ResizeObserver на canvas + debounce-фолбэк через window.resize.
    st.onResize = function () { scheduleResize(st); };
    window.addEventListener('resize', st.onResize, { passive: true });
    window.addEventListener('orientationchange', st.onResize, { passive: true });
    if (typeof ResizeObserver === 'function') {
      st.ro = new ResizeObserver(st.onResize);
      st.ro.observe(canvas);
    }

    measure(st);
    if (st.enabled && st.visible) startLoop(st);
    return true;
  }

  // Включает/выключает снег. Выключение останавливает цикл, убирает burst
  // и очищает canvas; включение запускает цикл, если вкладка видима.
  function setEnabled(v) {
    var st = S;
    if (!st) return;
    st.enabled = !!v;
    if (!st.enabled) {
      stopLoop(st);
      st.bursts.length = 0;
      clearAll(st);
    } else if (st.visible) {
      startLoop(st);
    }
  }

  // Текущее состояние снега (false, если движок не инициализирован).
  function isEnabled() {
    return !!(S && S.enabled);
  }

  // Праздничный всплеск из точки (x, y) в CSS-пикселях:
  // count частиц (по умолчанию 24, максимум 200) разлетаются веером
  // с лёгким подбросом вверх, трением и гравитацией.
  function burst(x, y, count) {
    var st = S;
    if (!st) return;
    if (st.reduced) return; // уважаем reduced-motion: без анимации
    if (!isNum(x) || !isNum(y)) return;
    var n = count === undefined || count === null ? 24 : clamp(Math.floor(Number(count) || 0), 0, 200);
    if (!n) return;

    var colors = st.sprites[st.sprites.length - 1].length;
    for (var i = 0; i < n; i++) {
      var ang = rand(0, TAU);
      var sp = rand(50, 240);       // начальная скорость разлёта, px/s
      var life = rand(1.0, 1.6);    // время жизни частицы, с
      st.bursts.push({
        x: x,
        y: y,
        vx: Math.cos(ang) * sp + rand(-20, 20),
        vy: Math.sin(ang) * sp - rand(30, 70), // лёгкий подброс вверх
        gravity: rand(140, 200),
        drag: rand(1.4, 2.2),
        life: life,
        maxLife: life,
        r: rand(2.2, 4.4),
        rot: rand(0, TAU),
        rotSpeed: rand(-4, 4),
        ci: (Math.random() * colors) | 0,
        alpha: rand(0.75, 1)
      });
    }
    // Потолок в 320 частиц: при частых кликах старые удаляются первыми.
    if (st.bursts.length > 320) st.bursts.splice(0, st.bursts.length - 320);

    // Если основной снег выключен — цикл всё равно временно стартует ради всплеска.
    if (!st.running && st.visible && !st.reduced) startLoop(st);
  }

  // Задаёт целевой ветер (x, y в диапазоне -1..1); фактический ветер
  // плавно догоняет цель в step().
  function setWind(x, y) {
    var st = S;
    if (!st) return;
    st.windTX = isNum(x) ? clamp(x, -1, 1) : 0;
    st.windTY = isNum(y) ? clamp(y, -1, 1) : 0;
  }

  // Полностью останавливает движок: снимает все слушатели и наблюдатели,
  // очищает canvas и сбрасывает состояние.
  function destroy() {
    var st = S;
    if (!st) return;
    stopLoop(st);
    document.removeEventListener('visibilitychange', st.onVis);
    window.removeEventListener('resize', st.onResize);
    window.removeEventListener('orientationchange', st.onResize);
    if (st.mq && st.onMq) removeMQ(st.mq, st.onMq);
    if (st.ro) {
      try { st.ro.disconnect(); } catch (e) { /* noop */ }
      st.ro = null;
    }
    if (st.resizeTimer) clearTimeout(st.resizeTimer);
    st.bursts.length = 0;
    clearAll(st);
    S = null;
  }

  /* ---------- Экспорт глобального объекта Snowfall ---------- */
  window.Snowfall = {
    init: init,
    setEnabled: setEnabled,
    burst: burst,
    setWind: setWind,
    destroy: destroy,
    isEnabled: isEnabled
  };
})();
