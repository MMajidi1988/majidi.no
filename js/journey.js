/**
 * majidi.no — Journey map
 * Scroll-driven map of the path from Isfahan to Sandefjord: each step card
 * moves the camera, draws the next stretch of the route and shows a tag.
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
    DOM.steps().forEach((step) => {
      step.classList.toggle('active', Number(step.dataset.stage) === n);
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

  function initSteps() {
    // On small screens the sticky map covers the top half, so trigger below it
    const stacked = window.matchMedia('(max-width: 900px)').matches;
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) setStage(Number(entry.target.dataset.stage), true);
        });
      },
      { rootMargin: stacked ? '-72% 0px -26% 0px' : '-45% 0px -45% 0px' }
    );
    DOM.steps().forEach((step) => observer.observe(step));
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
    initSteps();
    initAsk();

    new ResizeObserver(() => applyCamera(camera)).observe(map);
    window.addEventListener('langChange', () => renderYears(stage, false));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
