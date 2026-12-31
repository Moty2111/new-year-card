/* ==========================================================================
   main.js — интерактив главной страницы новогодней открытки
   --------------------------------------------------------------------------
   Содержит:
   - initCalendar()     — год в заголовках и обратный отсчёт до Нового года;
   - initTilt()         — объёмный 3D-наклон открытки за курсором;
   - initSnow()         — запуск снега (window.Snowfall), кнопка вкл/выкл, burst;
   - initCard()         — открытие/закрытие открытки, фокус и доступность;
   - initWishDialog()   — модальное окно с пожеланиями и анимацией смены;
   - showToast/copyText/initShare() — «Поделиться» и всплывающее уведомление;
   - init()             — точка запуска после загрузки DOM.
   Снег идёт всегда, независимо от prefers-reduced-motion; на главной
   reduced-motion отключает только 3D-наклон и анимации текста пожеланий.
   ========================================================================== */
(() => {
  'use strict';

  /* ---------- Константы и вспомогательные функции ---------- */

  // Кривая плавного замедления для Web Animations API.
  const EASE_OUT = 'cubic-bezier(.16, 1, .3, 1)';
  // Ключ localStorage с настройкой снега ('on' / 'off').
  const SNOW_KEY = 'ny-snow';

  // Системные предпочтения: уменьшенная анимация, точный курсор (мышь), грубый (тач).
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  const coarsePointer = window.matchMedia('(hover: none), (pointer: coarse)');

  // Короткие обёртки для поиска элементов и ограничения значения.
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

  // Тексты пожеланий для диалога на главной странице.
  const WISHES = [
    'Пусть в новом году случится то, о чём ты даже не мечтаешь, — и пусть это окажется лучше ожиданий.',
    'Пусть дорога будет светлой, дом — тёплым, а люди рядом — искренними.',
    'Пусть каждый день приносит хотя бы одну маленькую причину улыбнуться.',
    'Пусть всё задуманное найдёт дорогу к тебе — в самый подходящий момент.',
    'Пусть здоровье будет крепким, сердце — спокойным, а планы — смелыми.',
    'Пусть год будет щедр на встречи, открытия и тихое счастье.',
    'Пусть близкие будут рядом, а чудеса случаются так часто, что ты перестанешь их считать.',
    'Пусть этот год запомнится не количеством дел, а количеством поводов для радости.'
  ];

  /* ---------- Дата и обратный отсчёт ---------- */

  // Подставляет актуальный год в [data-year], title и запускает таймер
  // обратного отсчёта до ближайшего Нового года.
  function initCalendar() {
    const now = new Date();
    const year = now.getFullYear();
    // now всегда >= 1 января текущего года, поэтому с 1 по 7 января
    // ещё празднуем текущий год, а с 8 января считаем до следующего.
    const jan8 = new Date(year, 0, 8, 0, 0, 0);
    const targetYear = now < jan8 ? year : year + 1;

    // Полночь 1 января целевого года — момент окончания отсчёта.
    const target = new Date(targetYear, 0, 1, 0, 0, 0);

    $$('[data-year]').forEach((el) => {
      el.textContent = String(targetYear);
    });
    document.title = 'С Новым ' + targetYear + ' годом! — зимняя открытка';

    // Числовые значения и подписи единиц отсчёта.
    const units = {
      days: $('[data-unit="days"]'),
      hours: $('[data-unit="hours"]'),
      minutes: $('[data-unit="minutes"]'),
      seconds: $('[data-unit="seconds"]')
    };
    const labels = {
      days: $('[data-label="days"]'),
      hours: $('[data-label="hours"]'),
      minutes: $('[data-label="minutes"]'),
      seconds: $('[data-label="seconds"]')
    };
    const caption = $('#countdown-caption');

    // Если разметки таймера нет — дальше не идём.
    if (!units.days) return;

    // Склонение русских существительных: forms = [1, 2-4, 5+].
    const plural = (value, forms) => {
      const n = Math.abs(value) % 100;
      const n1 = n % 10;
      if (n > 10 && n < 20) return forms[2];
      if (n1 > 1 && n1 < 5) return forms[1];
      if (n1 === 1) return forms[0];
      return forms[2];
    };

    // Обновляем DOM только при реальном изменении текста.
    const set = (node, value) => {
      if (node && node.textContent !== value) node.textContent = value;
    };

    let timerId = 0;

    // Пересчёт оставшегося времени и обновление разметки.
    const tick = () => {
      const diff = Math.max(0, target.getTime() - Date.now());
      const total = Math.floor(diff / 1000);
      const days = Math.floor(total / 86400);
      const hours = Math.floor((total % 86400) / 3600);
      const minutes = Math.floor((total % 3600) / 60);
      const seconds = total % 60;

      set(units.days, String(days));
      set(units.hours, String(hours).padStart(2, '0'));
      set(units.minutes, String(minutes).padStart(2, '0'));
      set(units.seconds, String(seconds).padStart(2, '0'));

      set(labels.days, plural(days, ['день', 'дня', 'дней']));
      set(labels.hours, plural(hours, ['час', 'часа', 'часов']));
      set(labels.minutes, plural(minutes, ['минута', 'минуты', 'минут']));
      set(labels.seconds, plural(seconds, ['секунда', 'секунды', 'секунд']));

      // Время вышло — поздравляем и останавливаем интервал.
      if (diff <= 0) {
        set(caption, 'С Новым годом!');
        if (timerId) {
          window.clearInterval(timerId);
          timerId = 0;
        }
      } else {
        set(caption, 'До Нового года осталось');
      }
    };

    tick();
    // Интервал нужен только пока цель в будущем (иначе достаточно разового кадра).
    if (target.getTime() > Date.now()) {
      timerId = window.setInterval(tick, 1000);
    }
  }

  /* ---------- Объёмный наклон ---------- */

  // 3D-параллакс открытки: наклон следует за курсором над #stage.
  // Работает только при точном указателе и без prefers-reduced-motion.
  function initTilt() {
    const stage = $('#stage');
    const card = $('#postcard');
    if (!stage || !card) return { reset() {} };

    // Нормализованное положение курсора в диапазоне -1..1.
    let targetX = 0;
    let targetY = 0;
    // id запланированного requestAnimationFrame (0 — кадр не запланирован).
    let rafId = 0;

    // Применяет накопленные углы к CSS-переменным карточки.
    const apply = () => {
      rafId = 0;
      const open = card.classList.contains('is-open');
      // Открытая карточка наклоняется слабее, чтобы не мешать чтению.
      const max = open ? 2.4 : 3.2;
      card.style.setProperty('--ry', (targetX * max).toFixed(2) + 'deg');
      card.style.setProperty('--rx', (-targetY * max).toFixed(2) + 'deg');
      card.style.setProperty('--mx', targetX.toFixed(3));
      card.style.setProperty('--my', targetY.toFixed(3));
    };

    // Планирует обновление один раз на кадр (троттлинг pointermove).
    const schedule = () => {
      if (!rafId) rafId = window.requestAnimationFrame(apply);
    };

    // Наклон разрешён только мыши/трекпаду и при обычной анимации.
    const canTilt = () => finePointer.matches && !reduceMotion.matches;

    stage.addEventListener('pointermove', (event) => {
      if (!canTilt() || event.pointerType === 'touch') return;
      const rect = stage.getBoundingClientRect();
      // Смещение от центра сцены, приведённое к -1..1.
      targetX = clamp((event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2), -1, 1);
      targetY = clamp((event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2), -1, 1);
      schedule();
    });

    // Мгновенный сброс наклона (используется при открытии/закрытии и смене настроек).
    const reset = () => {
      targetX = 0;
      targetY = 0;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      apply();
    };

    // Курсор ушёл со сцены или окно потеряло фокус — плавно возвращаем в ноль.
    stage.addEventListener('pointerleave', () => {
      targetX = 0;
      targetY = 0;
      schedule();
    });
    window.addEventListener('blur', () => {
      targetX = 0;
      targetY = 0;
      schedule();
    });
    // Если пользователь включил reduced-motion на лету — сбрасываем наклон.
    if (typeof reduceMotion.addEventListener === 'function') {
      reduceMotion.addEventListener('change', () => {
        if (reduceMotion.matches) reset();
      });
    }

    return { reset };
  }

  /* ---------- Снег ---------- */

  // Подключает движок window.Snowfall к #snow-canvas, восстанавливает
  // сохранённую настройку, синхронизирует кнопку #snow-toggle и возвращает
  // обёртку burst() для праздничных всплесков снежинок.
  function initSnow() {
    const canvas = $('#snow-canvas');
    const btn = $('#snow-toggle');
    const engine = window.Snowfall;
    const available = !!(engine && typeof engine.init === 'function' && canvas);

    // Движок или canvas недоступны — прячем кнопку и даём безопасную заглушку.
    if (!available) {
      if (btn) btn.hidden = true;
      return { burst() {} };
    }

    engine.init(canvas);

    // Читаем сохранённое состояние; localStorage может быть недоступен.
    let saved = null;
    try {
      saved = window.localStorage.getItem(SNOW_KEY);
    } catch (error) {
      saved = null;
    }
    if (saved === 'off' && typeof engine.setEnabled === 'function') {
      engine.setEnabled(false);
    }

    // Текущее состояние снега (по умолчанию включён).
    const isOn = () => (typeof engine.isEnabled === 'function' ? engine.isEnabled() : true);

    // Синхронизирует aria-состояние и подпись кнопки с движком.
    const sync = () => {
      if (!btn) return;
      const on = isOn();
      btn.setAttribute('aria-pressed', String(on));
      btn.setAttribute('aria-label', on ? 'Выключить снег' : 'Включить снег');
    };

    sync();

    // Всплеск снежинок из точки (CSS px); при выключенном снеге — no-op.
    const burst = (x, y, count) => {
      if (!isOn() || typeof engine.burst !== 'function') return;
      engine.burst(x, y, count);
    };

    // Кнопка-переключатель: меняет состояние, запоминает выбор и при
    // включении рассыпает небольшой всплеск из-под кнопки.
    if (btn) {
      btn.addEventListener('click', () => {
        const next = !isOn();
        if (typeof engine.setEnabled === 'function') engine.setEnabled(next);
        try {
          window.localStorage.setItem(SNOW_KEY, next ? 'on' : 'off');
        } catch (error) {
          /* хранилище недоступно — просто переключаем */
        }
        sync();
        if (next) {
          const rect = btn.getBoundingClientRect();
          burst(rect.left + rect.width / 2, rect.bottom, 18);
        }
      });
    }

    return { burst };
  }

  /* ---------- Открытка ---------- */

  // Управляет раскрытием/закрытием открытки: классы is-open, data-state,
  // inert/aria-hidden для передней и задней створок, блокировкой на время
  // анимации, фокусом и снежными всплесками.
  function initCard(snow, tilt) {
    const stage = $('#stage');
    const card = $('#postcard');
    const inner = $('#postcard-inner');
    const cover = $('#cover');
    const openBtn = $('#open-card');
    const closeBtn = $('#card-close');
    const title = $('#greeting-title');
    const dialog = $('#wish-dialog');
    const skipLink = $('#skip-link');

    if (!card || !inner || !cover || !openBtn) return;

    const isReduced = () => reduceMotion.matches;
    // Блокировка от повторных кликов, пока идёт CSS-анимация открытия/закрытия.
    let locked = false;

    // Исходное состояние: внутренняя часть недоступна, обложка активна.
    inner.inert = true;
    inner.setAttribute('aria-hidden', 'true');
    cover.inert = false;

    // Запрещает переключение на ms миллисекунд (совпадает с длительностью анимации).
    const lockFor = (ms) => {
      locked = true;
      card.setAttribute('data-locked', 'true');
      window.setTimeout(() => {
        locked = false;
        card.removeAttribute('data-locked');
      }, ms);
    };

    // Доступность открытого состояния: контент доступен, обложка скрыта.
    const setOpenA11y = () => {
      inner.inert = false;
      inner.removeAttribute('aria-hidden');
      cover.inert = true;
    };

    // Доступность закрытого состояния: контент скрыт, обложка доступна.
    const setClosedA11y = () => {
      inner.inert = true;
      inner.setAttribute('aria-hidden', 'true');
      cover.inert = false;
    };

    // Открывает открытку; origin — точка (x, y) для снежного всплеска.
    const open = (origin) => {
      if (locked || card.classList.contains('is-open')) return;
      tilt.reset();
      card.classList.add('is-open');
      card.dataset.state = 'open';
      if (stage) stage.classList.add('is-open');
      setOpenA11y();
      // Длительность совпадает с CSS-переходом открытия; при reduced-motion — почти мгновенно.
      lockFor(isReduced() ? 40 : 1250);
      if (origin) snow.burst(origin.x, origin.y, 42);
      // Два дополнительных всплеска по «углам» раскрывающейся открытки.
      const r = card.getBoundingClientRect();
      snow.burst(r.left + r.width * 0.72, r.top + r.height * 0.28, 18);
      snow.burst(r.left + r.width * 0.52, r.top + r.height * 0.12, 14);
      // Переводим фокус на заголовок, когда створка уже раскрылась.
      window.setTimeout(() => {
        if (card.classList.contains('is-open') && title) {
          title.focus({ preventScroll: true });
        }
      }, isReduced() ? 40 : 720);
    };

    // Закрывает открытку и возвращает фокус на кнопку-обложку.
    const close = () => {
      if (locked || !card.classList.contains('is-open')) return;
      tilt.reset();
      card.classList.remove('is-open');
      card.dataset.state = 'closed';
      if (stage) stage.classList.remove('is-open');
      setClosedA11y();
      // Чуть дольше, чем анимация закрытия, чтобы не поймать промежуточный клик.
      lockFor(isReduced() ? 60 : 1150);
      window.setTimeout(() => {
        if (!card.classList.contains('is-open')) {
          openBtn.focus({ preventScroll: true });
        }
      }, isReduced() ? 70 : 1180);
    };

    // Центр кнопки (или обложки) — точка всплеска снега при клике.
    const buttonPoint = (el) => {
      const rect = (el || openBtn).getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    };

    // Клик по обложке (включая кнопку внутри неё) открывает открытку.
    cover.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      open(buttonPoint(button || openBtn));
    });

    if (closeBtn) closeBtn.addEventListener('click', close);

    // Esc закрывает открытку, но не вмешивается в открытый диалог желаний.
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (dialog && dialog.open) return;
      if (card.classList.contains('is-open')) close();
    });

    // Ссылка «к содержанию»: открывает открытку или переводит фокус на заголовок.
    if (skipLink) {
      skipLink.addEventListener('click', (event) => {
        event.preventDefault();
        if (card.classList.contains('is-open')) {
          if (title) title.focus({ preventScroll: true });
        } else {
          open({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
        }
      });
    }
  }

  /* ---------- Диалог желаний ---------- */

  // Модальное окно #wish-dialog: открытие с случайным пожеланием,
  // смена пожелания (#wish-next), закрытие кнопками/кликом по фону/Esc
  // (Esc и закрытие по фону обрабатывает сам <dialog>).
  function initWishDialog() {
    const dialog = $('#wish-dialog');
    const openBtn = $('#wish-open');
    const closeBtn = $('#wish-close');
    const doneBtn = $('#wish-done');
    const nextBtn = $('#wish-next');
    const quote = $('#wish-quote');

    if (!dialog || !openBtn || !quote) return;

    const quoteMark = (text) => '«' + text + '»';
    const isReduced = () => reduceMotion.matches;

    // Индекс прошлого пожелания (чтобы не повторяться подряд) и
    // токен смены (чтобы отменять устаревшие анимации при быстрых кликах).
    let lastIndex = -1;
    let swapToken = 0;

    // Выбирает случайное пожелание, отличное от предыдущего при возможности.
    const pickWish = () => {
      let index = Math.floor(Math.random() * WISHES.length);
      if (WISHES.length > 1 && index === lastIndex) {
        index = (index + 1 + Math.floor(Math.random() * (WISHES.length - 1))) % WISHES.length;
      }
      lastIndex = index;
      return WISHES[index];
    };

    // Плавное появление текста пожелания (Web Animations API).
    // При reduced-motion или без поддержки animate() ничего не делаем.
    const animateIn = (delay = 0) => {
      if (isReduced() || typeof quote.animate !== 'function') return;
      quote.animate(
        [
          { opacity: 0, transform: 'translateY(14px) scale(.985)', filter: 'blur(3px)' },
          { opacity: 1, transform: 'translateY(0) scale(1)', filter: 'blur(0)' }
        ],
        { duration: 600, delay, easing: EASE_OUT, fill: 'backwards' }
      );
    };

    // Открывает диалог с новым пожеланием.
    const show = () => {
      swapToken += 1;
      quote.getAnimations().forEach((animation) => animation.cancel());
      quote.textContent = quoteMark(pickWish());

      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
      // Небольшая задержка, чтобы анимация началась после открытия окна.
      animateIn(140);
    };

    // Меняет пожелание: короткое исчезновение, подмена текста, появление.
    const reroll = () => {
      const token = ++swapToken;
      const text = quoteMark(pickWish());

      quote.getAnimations().forEach((animation) => animation.cancel());

      // Без анимации просто подменяем текст.
      if (isReduced() || typeof quote.animate !== 'function') {
        quote.textContent = text;
        return;
      }

      const out = quote.animate(
        [
          { opacity: 1, transform: 'translateY(0)' },
          { opacity: 0, transform: 'translateY(-8px)' }
        ],
        { duration: 150, easing: 'ease-in', fill: 'forwards' }
      );

      out.onfinish = () => {
        // Если за время анимации нажали ещё раз — этот результат устарел.
        if (token !== swapToken) return;
        quote.textContent = text;
        out.cancel();
        quote.animate(
          [
            { opacity: 0, transform: 'translateY(12px) scale(.985)' },
            { opacity: 1, transform: 'translateY(0) scale(1)' }
          ],
          { duration: 500, easing: EASE_OUT }
        );
      };
    };

    // Закрывает диалог (с фолбэком для браузеров без dialog.close).
    const close = () => {
      if (typeof dialog.close === 'function') {
        if (dialog.open) dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    };

    openBtn.addEventListener('click', show);

    if (nextBtn) nextBtn.addEventListener('click', reroll);
    if (closeBtn) closeBtn.addEventListener('click', close);
    if (doneBtn) doneBtn.addEventListener('click', close);

    // Клик по подложке (сам элемент dialog) закрывает окно.
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) close();
    });

    // После закрытия: отменяем анимации, сбрасываем токен и возвращаем фокус.
    dialog.addEventListener('close', () => {
      swapToken += 1;
      quote.getAnimations().forEach((animation) => animation.cancel());
      openBtn.focus({ preventScroll: true });
    });
  }

  /* ---------- Поделиться и уведомление ---------- */

  // id таймера скрытия тоста (общий, чтобы перезапускать отсчёт при новом сообщении).
  let toastTimer = 0;

  // Показывает #toast с сообщением на 3 секунды.
  function showToast(message) {
    const toast = $('#toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.classList.remove('is-visible');
    }, 3000);
  }

  // Копирует текст в буфер обмена: Clipboard API, а при недоступности —
  // скрытая textarea + document.execCommand('copy'). Возвращает успех.
  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (error) {
        /* пробуем запасной способ */
      }
    }

    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    // Убираем поле за пределы экрана, чтобы не дёргать прокрутку.
    area.style.cssText = 'position:fixed;top:-1000px;left:-1000px;opacity:0;';
    document.body.appendChild(area);
    area.select();

    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (error) {
      ok = false;
    }
    area.remove();
    return ok;
  }

  // Кнопка #share-btn: на тач-устройствах пробует нативный шаринг,
  // иначе копирует ссылку, показывает тост и рассыпает снежинки.
  function initShare(snow) {
    const btn = $('#share-btn');
    if (!btn) return;

    btn.addEventListener('click', async () => {
      const url = window.location.href;

      if (coarsePointer.matches && typeof navigator.share === 'function') {
        try {
          await navigator.share({
            title: document.title,
            text: 'Открытка с Новым годом — загляните, там письмо ✨',
            url
          });
          return;
        } catch (error) {
          // Пользователь сам отменил шаринг — ничего не делаем;
          // при прочих ошибках падаем в запасной сценарий с копированием.
          if (error && error.name === 'AbortError') return;
        }
      }

      const copied = await copyText(url);
      showToast(copied ? 'Ссылка на открытку скопирована ✨' : 'Скопируйте ссылку из адресной строки');

      if (copied) {
        const rect = btn.getBoundingClientRect();
        snow.burst(rect.left + rect.width / 2, rect.top + rect.height / 2, 22);
      }
    });
  }

  /* ---------- Запуск ---------- */

  // Инициализирует все модули страницы в нужном порядке.
  function init() {
    initCalendar();
    const tilt = initTilt();
    const snow = initSnow();
    initCard(snow, tilt);
    initWishDialog();
    initShare(snow);
  }

  // Запуск после построения DOM (или сразу, если скрипт загружен позже).
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
