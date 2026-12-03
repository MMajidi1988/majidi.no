/**
 * majidi.no — Journey map
 * Auto-playing map of the path from Isfahan to Sandefjord. When the section
 * scrolls into view it plays stage by stage: the camera moves, the next
 * stretch of the route draws, a tag names the place, and the side panel
 * slides to that stage's card. Story-style progress bars allow jumping.
 */

(function () {
  'use strict';

  function trackEvent(eventName, params) {
    if (typeof gtag === 'function') {
      gtag('event', eventName, params || {});
    }
  }

  /**
   * Camera per stage: [centerX, centerY, width] in map units (viewBox 0 0 1000 760).
   * `names` lists the pins whose city label shows, so close cities don't collide.
   */
  const STAGES = [
    { years: [2008, 2012], camera: [700, 640, 420], zone: 'iran', names: ['sbu'] },
    { years: [2014, 2017], camera: [697.4, 666.5, 24], zone: 'iran', names: ['sbu', 'azad'] },
    { years: [2017, 2021], camera: [697.4, 666.5, 24], zone: 'iran', names: ['sbu', 'azad', 'isfahan'] },
    { years: [2022, 2024], camera: [303, 283, 110], zone: 'norway', names: ['oslomet'] },
    { years: [2023, 2024], camera: [303, 283, 80], zone: 'norway', names: ['oslomet'] },
    { years: [2024, 2026], camera: [305, 278, 30], zone: 'norway', names: ['oslomet', 'fornebu'] },
    { years: [2026, null], camera: [303, 283, 70], zone: 'norway', names: ['oslomet', 'jotun'] },
  ];
  const FLIGHT_STAGE = 3;
  const OVERVIEW = [500, 470, 1000];
  const MAP_URL = 'assets/images/journey-map.svg';

  // Time on each stage while playing; the flight stage also needs ~3.7 s to fly
  const DWELL = 4500;
  const FLIGHT_DWELL = 7500;

  const LABELS = {
    play: { en: 'Play journey', no: 'Spill av reisen' },
    pause: { en: 'Pause journey', no: 'Sett reisen på pause' },
    replay: { en: 'Replay journey', no: 'Spill av reisen på nytt' },
  };

  const DOM = {
    map: () => document.getElementById('journeyMap'),
    svg: () => document.getElementById('journeySvg'),
    land: () => document.getElementById('journeyLand'),
    flight: () => document.getElementById('journeyFlight'),
    plane: () => document.getElementById('journeyPlane'),
    yearFrom: () => document.getElementById('journeyYearFrom'),
    yearTo: () => document.getElementById('journeyYearTo'),
    segments: () => document.querySelectorAll('#journeySvg .jr-seg'),
    anchored: () => document.querySelectorAll('#journeyMap [data-x]'),
    pins: () => document.querySelectorAll('#journeyMap .jr-pin'),
    tags: () => document.querySelectorAll('#journeyMap .jr-tag'),
    steps: () => document.querySelectorAll('.jr-step'),
    askButtons: () => document.querySelectorAll('.jr-ask'),
    section: () => document.getElementById('journey'),
    side: () => document.getElementById('journeySide'),
    playBtn: () => document.getElementById('journeyPlay'),
    dots: () => document.querySelectorAll('.jr-dot'),
  };

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  let stage = -1;
  let shownYear = STAGES[0].years[0];
  let camera = STAGES[0].camera.slice();
  let token = 0;

  function lang() {
    return document.documentElement.lang === 'no' ? 'no' : 'en';
  }

  /* ─── Camera ─── */

  function viewBox(cam) {
    const map = DOM.map();
    const aspect = map.clientHeight / Math.max(map.clientWidth, 1);
    const w = cam[2];
    const h = w * aspect;
    return { x: cam[0] - w / 2, y: cam[1] - h / 2, w, h };
  }

  function applyCamera(cam) {
    camera = cam;
    const vb = viewBox(cam);
    DOM.svg().setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);

    // HTML overlay (pins, tags) follows the camera so text stays crisp at any zoom
    const map = DOM.map();
    const scale = map.clientWidth / vb.w;
    // Map units per screen pixel: keeps route lines the same thickness at every zoom
    DOM.svg().style.setProperty('--unit', 1 / scale);
    DOM.anchored().forEach((el) => {
      const x = (Number(el.dataset.x) - vb.x) * scale;
      const y = (Number(el.dataset.y) - vb.y) * scale;
      el.style.transform = `translate(${x}px, ${y}px)`;
    });
  }

  function toScreen(point) {
    const vb = viewBox(camera);
    const scale = DOM.map().clientWidth / vb.w;
    return { x: (point.x - vb.x) * scale, y: (point.y - vb.y) * scale };
  }

  function ease(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  /**
   * Animate the camera; zoom interpolates in log space so it feels even
   */
  function moveCamera(target, duration, myToken) {
    const from = camera.slice();
    if (reducedMotion.matches || duration === 0) {
      applyCamera(target.slice());
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const start = performance.now();
      function frame(now) {
        if (myToken !== token) return resolve();
        const t = Math.min(1, (now - start) / duration);
        const k = ease(t);
        applyCamera([
          from[0] + (target[0] - from[0]) * k,
          from[1] + (target[1] - from[1]) * k,
          Math.exp(Math.log(from[2]) + (Math.log(target[2]) - Math.log(from[2])) * k),
        ]);
        if (t < 1) requestAnimationFrame(frame);
        else resolve();
      }
      requestAnimationFrame(frame);
    });
  }

  /* ─── Route ─── */

  function setSegment(path, drawn, animate) {
    const length = path.getTotalLength();
    path.style.transition = animate && !reducedMotion.matches ? '' : 'none';
    path.style.strokeDasharray = `${length}`;
    path.style.strokeDashoffset = drawn ? '0' : `${length}`;
  }

  /**
   * Draw the Iran → Norway arc with the plane riding its tip
   */
  function fly(duration, myToken) {
    const path = DOM.flight();
    const plane = DOM.plane();
    const length = path.getTotalLength();
    path.style.transition = 'none';
    path.style.strokeDasharray = `${length}`;
    plane.classList.add('flying');

    return new Promise((resolve) => {
      const start = performance.now();
      function frame(now) {
        if (myToken !== token) {
          plane.classList.remove('flying');
          return resolve();
        }
        const t = Math.min(1, (now - start) / duration);
        const d = ease(t) * length;
        path.style.strokeDashoffset = `${length - d}`;

        const p = toScreen(path.getPointAtLength(d));
        const q = toScreen(path.getPointAtLength(Math.min(length, d + 1)));
        const angle = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI + 90;
        plane.style.transform = `translate(${p.x}px, ${p.y}px) rotate(${angle}deg)`;

        if (t < 1) requestAnimationFrame(frame);
        else {
          plane.classList.remove('flying');
          resolve();
        }
      }
      requestAnimationFrame(frame);
    });
  }

  /* ─── Year counter ─── */

  function renderYears(n, animate) {
    const [from, to] = STAGES[n].years;
    DOM.yearTo().textContent = `→ ${to || (lang() === 'no' ? 'nå' : 'now')}`;

    const el = DOM.yearFrom();
    const startYear = shownYear;
    shownYear = from;
    if (!animate || reducedMotion.matches || startYear === from) {
      el.textContent = from;
      return;
    }
    const start = performance.now();
    function frame(now) {
      const t = Math.min(1, (now - start) / 700);
      el.textContent = Math.round(startYear + (from - startYear) * ease(t));
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  /* ─── Stages ─── */

  async function setStage(n, animate) {
    if (n === stage) return;
    const prev = stage;
    stage = n;
    const myToken = ++token;
    const config = STAGES[n];
    const map = DOM.map();

    map.dataset.zone = config.zone;
    DOM.pins().forEach((pin) => {
      pin.classList.toggle('visited', n >= Number(pin.dataset.show));
      pin.classList.toggle('named', config.names.includes(pin.dataset.key));
    });
    DOM.tags().forEach((tag) => {
      tag.classList.toggle('active', Number(tag.dataset.stage) === n);
    });
    // Cards before the current one leave upwards, later ones wait below
    DOM.steps().forEach((step) => {
      const s = Number(step.dataset.stage);
      step.classList.toggle('active', s === n);
      step.classList.toggle('past', s < n);
    });
    DOM.dots().forEach((dot) => {
      const s = Number(dot.dataset.stage);
      dot.classList.toggle('active', s === n);
      dot.classList.toggle('done', s < n);
      dot.setAttribute('aria-current', s === n ? 'step' : 'false');
    });
    renderYears(n, animate);

    DOM.segments().forEach((path) => {
      if (path !== DOM.flight()) setSegment(path, n >= Number(path.dataset.from), animate);
    });

    const crossesFlight = (prev < FLIGHT_STAGE) !== (n < FLIGHT_STAGE) && prev !== -1;
    const flyingForward = crossesFlight && n >= FLIGHT_STAGE;

    if (!animate || reducedMotion.matches) {
      setSegment(DOM.flight(), n >= FLIGHT_STAGE, false);
      return moveCamera(config.camera, 0, myToken);
    }

    if (flyingForward) {
      map.classList.add('jr-in-flight');
      setSegment(DOM.flight(), false, false);
      await moveCamera(OVERVIEW, 900, myToken);
      if (myToken === token) await fly(1700, myToken);
      if (myToken === token) map.classList.remove('jr-in-flight');
      if (myToken === token) await moveCamera(config.camera, 1100, myToken);
      return;
    }

    map.classList.remove('jr-in-flight');
    setSegment(DOM.flight(), n >= FLIGHT_STAGE, crossesFlight);
    if (crossesFlight) await moveCamera(OVERVIEW, 900, myToken);
    if (myToken === token) await moveCamera(config.camera, 1100, myToken);
  }

  /* ─── Setup ─── */

  async function loadLand() {
    try {
      const res = await fetch(MAP_URL);
      const doc = new DOMParser().parseFromString(await res.text(), 'image/svg+xml');
      const land = DOM.land();
      doc.querySelectorAll('path').forEach((p) => land.appendChild(document.importNode(p, true)));
    } catch (_) {
      // The route and pins still work on an empty sea
    }
  }

  /* ─── Autoplay ─── */

  const player = {
    playing: false,
    ended: false,
    visible: false,
    hold: false,
    started: false,
    timer: 0,
    due: 0,
    remaining: 0,
  };

  function dwell(n) {
    return n === FLIGHT_STAGE ? FLIGHT_DWELL : DWELL;
  }

  function canRun() {
    return player.playing && player.visible && !player.hold;
  }

  function pauseTimer() {
    if (!player.timer) return;
    clearTimeout(player.timer);
    player.timer = 0;
    player.remaining = Math.max(0, player.due - performance.now());
  }

  function resumeTimer() {
    if (player.timer || !canRun()) return;
    player.due = performance.now() + player.remaining;
    player.timer = setTimeout(advance, player.remaining);
  }

  function advance() {
    player.timer = 0;
    if (stage < STAGES.length - 1) {
      goTo(stage + 1);
    } else {
      player.playing = false;
      player.ended = true;
      refresh();
    }
  }

  /**
   * Show stage n and restart its dwell timer and progress bar
   */
  function goTo(n) {
    pauseTimer();
    player.ended = false;
    player.remaining = dwell(n);
    DOM.section().style.setProperty('--dwell', `${dwell(n)}ms`);
    setStage(n, true);
    refresh();
  }

  /**
   * Sync classes and the play button with the player state, then run or pause
   */
  function refresh() {
    const section = DOM.section();
    section.classList.toggle('jr-playing', player.playing);
    section.classList.toggle('jr-paused', player.playing && !canRun());

    const state = player.ended ? 'replay' : player.playing ? 'pause' : 'play';
    const btn = DOM.playBtn();
    btn.dataset.state = state;
    btn.setAttribute('aria-label', LABELS[state][lang()]);

    if (canRun()) resumeTimer();
    else pauseTimer();
  }

  function initPlayer() {
    DOM.playBtn().addEventListener('click', () => {
      if (player.ended) {
        player.playing = true;
        goTo(0);
        return;
      }
      player.playing = !player.playing;
      refresh();
    });

    // Jumping keeps playing from the chosen stop if the journey was playing
    DOM.dots().forEach((dot) =>
      dot.addEventListener('click', () => {
        trackEvent('journey_jump', { event_label: dot.dataset.stage });
        goTo(Number(dot.dataset.stage));
      })
    );

    // Hold while the visitor reads or uses the card
    const side = DOM.side();
    const hold = (on) => () => {
      player.hold = on;
      refresh();
    };
    side.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && hold(true)());
    side.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && hold(false)());
    side.addEventListener('focusin', hold(true));
    side.addEventListener('focusout', hold(false));

    // Start on first sight; pause whenever the section is off screen
    new IntersectionObserver(
      ([entry]) => {
        player.visible = entry.isIntersecting;
        if (player.visible && !player.started) {
          player.started = true;
          player.playing = !reducedMotion.matches;
          trackEvent('journey_autoplay_start');
        }
        refresh();
      },
      { threshold: 0.45 }
    ).observe(DOM.map());
  }

  function initAsk() {
    DOM.askButtons().forEach((btn) =>
      btn.addEventListener('click', () => {
        const question = btn.getAttribute(`data-q-${lang()}`) || btn.dataset.qEn;
        trackEvent('journey_ask', { event_label: question });
        window.dispatchEvent(new CustomEvent('chatAsk', { detail: { question } }));
      })
    );
  }

  function init() {
    const map = DOM.map();
    if (!map) return;

    loadLand();
    setStage(0, false);
    player.remaining = dwell(0);
    DOM.section().style.setProperty('--dwell', `${dwell(0)}ms`);
    initPlayer();
    initAsk();

    new ResizeObserver(() => applyCamera(camera)).observe(map);
    window.addEventListener('langChange', () => {
      renderYears(stage, false);
      refresh();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
