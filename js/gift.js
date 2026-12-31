/* ==========================================================================
   gift.js — интерактив страницы подарка (gift.html)
   --------------------------------------------------------------------------
   Содержит:
   - список пожеланий и выбор случайного без повтора подряд (nextWish);
   - spawnSparks()      — CSS-искры вокруг подарка (span.spark в #gift-burst);
   - burstAroundGift()  — снежный всплеск (window.Snowfall.burst) + искры;
   - setWish()          — смена текста пожелания с анимацией is-new;
   - openDialog/closeDialog — модальное окно #gift-dialog;
   - обработчики кнопок: #big-gift-btn (открытие подарка), #gift-next
     (следующее пожелание), #gift-accept и #gift-modal-close (закрытие),
     клик по фону (backdrop), возврат фокуса на кнопку подарка;
   - initSnow()         — запуск снега на #snow-canvas.
   Важно: анимации на этой странице намеренно не отключаются при
   prefers-reduced-motion (снег и искры идут всегда).
   ========================================================================== */
(() => {
  /* ---------- Ссылки на элементы и данные ---------- */

  const card = document.getElementById('gift-card');
  const btn = document.getElementById('big-gift-btn');
  const dialog = document.getElementById('gift-dialog');
  const wishEl = document.getElementById('gift-wish');
  const closeBtn = document.getElementById('gift-modal-close');
  const nextBtn = document.getElementById('gift-next');
  const acceptBtn = document.getElementById('gift-accept');
  const burstLayer = document.getElementById('gift-burst');

  // Тексты пожеланий; \n\n — разделитель абзацев внутри одного пожелания.
  const wishes = [
    'Пусть новый, 2027 год принесёт то, о чём ты давно мечтаешь: тихое счастье в доме, верных людей рядом и смелость для новых начинаний.\n\nПусть каждый день даёт повод улыбнуться, а всё самое заветное обязательно сбудется!',
    'Пусть этот год будет щедрым на добрые встречи, тёплые слова и светлые новости.\n\nПусть здоровье не подводит, близкие всегда будут рядом, а в сердце живут радость и спокойствие.',
    'Под бой курантов загадай самое важное — и пусть мечты найдут к тебе дорогу.\n\nПусть впереди ждут удивительные открытия, уютные вечера и люди, с которыми легко и тепло.',
    'Пусть снег за окном укрывает старые заботы, а новый год входит в твой дом с миром и достатком.\n\nПусть каждый месяц приносит маленькое чудо, а удача идёт с тобой рука об руку.',
    'Желаю, чтобы в новом году было больше поводов для смеха, объятий и долгих разговоров с близкими.\n\nПусть работа радует, дом согревает, а планы сбываются один за другим.',
    'Пусть этот год станет для тебя годом вдохновения и исполнения желаний.\n\nПусть хватает сил на большие мечты и времени на маленькие радости, а рядом всегда будут те, кто любит и верит в тебя.',
    'Под ёлкой пусть лежат не только подарки, но и надежды на лучшее — все они обязательно исполнятся.\n\nПусть каждый день этого года будет добрым и счастливым!',
    'Пусть новый год подарит тебе ясные утра, уютные вечера и как можно больше поводов для гордости за себя.\n\nПусть всё задуманное свершится, а доброта возвращается к тебе сторицей.'
  ];

  // Палитра искр (передаётся в CSS-переменную --clr).
  const COLORS = ['#ffe08a', '#fff3c9', '#ff9aa8', '#8ff0d6', '#c9b8ff', '#ffd36a'];

  // Состояние подарка:
  // opened — подарок уже открывали (крышка снята, кнопка стала «ещё одно пожелание»);
  // busy — идёт анимация/таймер, повторные клики игнорируются;
  // wishIdx — индекс предыдущего пожелания (защита от повтора подряд);
  // openTimer — id таймера отложенного открытия диалога.
  let opened = false;
  let busy = false;
  let wishIdx = -1;
  let openTimer = 0;

  /* ---------- Снег и искры ---------- */

  // Безопасный вызов Snowfall.burst: молча выходит, если движок недоступен,
  // снег выключен пользователем или вызов бросил исключение.
  function snowBurst(x, y, n) {
    const S = window.Snowfall;
    if (S && typeof S.burst === 'function' && (!S.isEnabled || S.isEnabled())) {
      try { S.burst(x, y, n); } catch (e) { /* noop */ }
    }
  }

  // Возвращает случайное пожелание, не совпадающее с предыдущим (если пожеланий >= 2).
  function nextWish() {
    if (wishes.length < 2) return wishes[0];
    let i = Math.floor(Math.random() * wishes.length);
    if (i === wishIdx) i = (i + 1) % wishes.length;
    wishIdx = i;
    return wishes[i];
  }

  // Создаёт n CSS-искр вокруг кнопки подарка. Каждая искра — span.spark
  // с CSS-переменными движения; удаляется сама по animationend.
  function spawnSparks(n) {
    if (!burstLayer || !btn) return;
    const r = btn.getBoundingClientRect();
    // Центр всплеска — чуть выше середины кнопки (верх подарка).
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height * 0.4;

    for (let i = 0; i < n; i++) {
      const s = document.createElement('span');
      // Каждая третья искра — звезда, каждая вторая из оставшихся — шарик,
      // остальные — базовый .spark.
      const kind = i % 3;
      s.className = 'spark' + (kind === 0 ? ' spark--star' : kind === 1 ? ' spark--orb' : '');

      // Равномерное распределение по кругу с небольшим случайным разбросом.
      const ang = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.9;
      // Дальность разлёта 90–260 px; по вертикали сжимаем (0.85) и
      // подбрасываем вверх (40–110 px), чтобы веер был похож на салют.
      const dist = 90 + Math.random() * 170;
      const dx = Math.cos(ang) * dist;
      const dy = Math.sin(ang) * dist * 0.85 - (40 + Math.abs(Math.sin(ang)) * 70);

      s.style.left = cx + 'px';
      s.style.top = cy + 'px';
      s.style.setProperty('--dx', dx.toFixed(1) + 'px');
      s.style.setProperty('--dy', dy.toFixed(1) + 'px');
      s.style.setProperty('--rot', (Math.random() * 520 - 260).toFixed(0) + 'deg');
      s.style.setProperty('--dur', (0.85 + Math.random() * 0.75).toFixed(2) + 's');
      s.style.setProperty('--sz', (6 + Math.random() * 9).toFixed(1) + 'px');
      s.style.setProperty('--clr', COLORS[i % COLORS.length]);

      burstLayer.appendChild(s);
      s.addEventListener('animationend', () => s.remove(), { once: true });
    }
  }

  // Взрыв снега и искр вокруг подарка в момент открытия.
  // first = true — первое открытие (щедрее), false — повторные пожелания.
  function burstAroundGift(first) {
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height * 0.38;

    if (first) {
      // Центральный всплеск + два боковых симметричных + 18 искр.
      snowBurst(cx, cy, 40);
      snowBurst(r.left + r.width * 0.22, r.top + r.height * 0.5, 12);
      snowBurst(r.left + r.width * 0.78, r.top + r.height * 0.5, 12);
      spawnSparks(18);
    } else {
      // Повторное открытие — компактнее, чтобы не перегружать экран.
      snowBurst(cx, cy, 18);
      spawnSparks(8);
    }
  }

  /* ---------- Диалог пожелания ---------- */

  // Текст пожелания с «выпрыгиванием» при каждой смене: снимаем и заново
  // добавляем класс is-new; чтение offsetWidth перезапускает CSS-анимацию.
  function setWish(text) {
    if (!wishEl) return;
    wishEl.classList.remove('is-new');
    void wishEl.offsetWidth;
    wishEl.textContent = text;
    wishEl.classList.add('is-new');
  }

  // Показывает новое пожелание и открывает модальное окно #gift-dialog.
  function openDialog() {
    if (!dialog) return;
    setWish(nextWish());
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  // Закрывает диалог; в фолбэке без dialog.close() возвращает фокус вручную
  // (при нативном close() это делает обработчик события 'close').
  function closeDialog() {
    if (!dialog) return;
    if (typeof dialog.close === 'function') {
      if (dialog.open) dialog.close();
    } else {
      dialog.removeAttribute('open');
      if (btn) btn.focus({ preventScroll: true });
    }
  }

  /* ---------- Открытие подарка ---------- */

  // Клик по #big-gift-btn:
  // 1) первый раз — тряска (620 мс), затем крышка «взлетает» (класс is-open,
  //    карточка is-revealed), салют и через 520 мс открывается диалог;
  // 2) повторно — пульсация, компактный всплеск и диалог через 220 мс.
  if (btn) {
    btn.addEventListener('click', () => {
      if (busy) return;

      if (!opened) {
        busy = true;
        // Перезапуск CSS-анимации тряски: снять класс, форсировать reflow, добавить.
        btn.classList.remove('is-shaking');
        void btn.offsetWidth;
        btn.classList.add('is-shaking');

        // 620 мс — длительность тряски до «взлёта» крышки.
        window.setTimeout(() => {
          btn.classList.remove('is-shaking');
          btn.classList.add('is-open');
          btn.setAttribute('aria-label', 'Открыть ещё одно пожелание');
          opened = true;
          if (card) card.classList.add('is-revealed');
          burstAroundGift(true);

          /* Даём крышке взлететь и только потом показываем окно с пожеланием */
          window.clearTimeout(openTimer);
          openTimer = window.setTimeout(() => {
            busy = false;
            openDialog();
          }, 520);
        }, 620);
      } else {
        busy = true;
        // Перезапуск анимации пульсации кнопки.
        btn.classList.remove('is-pulse');
        void btn.offsetWidth;
        btn.classList.add('is-pulse');
        burstAroundGift(false);

        // 220 мс — успевает пройти короткая пульсация перед показом диалога.
        window.clearTimeout(openTimer);
        openTimer = window.setTimeout(() => {
          busy = false;
          openDialog();
        }, 220);
      }
    });
  }

  /* ---------- События диалога ---------- */

  if (dialog) {
    // Закрытие: крестик и кнопка «Принять».
    if (closeBtn) closeBtn.addEventListener('click', closeDialog);
    if (acceptBtn) acceptBtn.addEventListener('click', closeDialog);

    // «Ещё пожелание» — только смена текста, без перезапуска анимации окна.
    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        setWish(nextWish());
      });
    }

    /* Клик по затемнённому фону (backdrop) закрывает окно:
       event.target === dialog бывает только при клике вне внутреннего контента */
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) closeDialog();
    });

    // Возврат фокуса на кнопку подарка после закрытия (в т.ч. по Esc).
    dialog.addEventListener('close', () => {
      if (btn) btn.focus({ preventScroll: true });
    });
  }

  /* ---------- Запуск снега ---------- */

  // Инициализирует движок снега на #snow-canvas, если он доступен.
  function initSnow() {
    if (window.Snowfall && typeof window.Snowfall.init === 'function') {
      const c = document.getElementById('snow-canvas');
      if (c) window.Snowfall.init(c);
    }
  }

  // Запуск после построения DOM (или сразу, если скрипт загружен позже).
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', initSnow);
  } else {
    initSnow();
  }
})();
