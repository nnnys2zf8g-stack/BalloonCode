// Balloon client: sends pumps, renders the shared state from the server.
(() => {
  const socket = io();

  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  const balloon = $('balloon');
  const shardsLayer = $('shards');
  const handle = $('handle');
  const usersEl = $('users');
  const poppedEl = $('popped-today');
  const messageEl = $('message');
  const hintEl = $('hint');

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ---- Shared state (from server) ----
  let max = 100;
  let targetPressure = 0;
  let popped = false;

  // ---- Local animation state ----
  let shownPressure = 0;      // eased toward targetPressure
  let growIn = 1;             // 0..1, used to inflate a fresh balloon from nothing
  let lastHandleKick = -1e9;  // time of the most recent pump (anyone's)
  let shards = [];
  let messageTimer = null;

  // Balloon scale at 0% and 100% pressure.
  const MIN_SCALE = 0.3;
  const MAX_SCALE = 1.15;

  // ---- Audio (Web Audio, created on first user gesture) ----
  let audio = null;
  function ensureAudio() {
    if (!audio) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audio = new Ctx();
    }
    if (audio.state === 'suspended') audio.resume();
    return audio;
  }

  function playPop() {
    if (!audio || audio.state !== 'running') return;
    const t = audio.currentTime;

    // Burst of filtered noise.
    const len = Math.floor(audio.sampleRate * 0.25);
    const buf = audio.createBuffer(1, len, audio.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const noise = audio.createBufferSource();
    noise.buffer = buf;
    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(4000, t);
    filter.frequency.exponentialRampToValueAtTime(400, t + 0.2);
    const ng = audio.createGain();
    ng.gain.setValueAtTime(0.9, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    noise.connect(filter).connect(ng).connect(audio.destination);
    noise.start(t);

    // Low thump underneath.
    const osc = audio.createOscillator();
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    const og = audio.createGain();
    og.gain.setValueAtTime(0.6, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(og).connect(audio.destination);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  // Short rubbery squeak, played quietly when the balloon is tense.
  function playSqueak() {
    if (!audio || audio.state !== 'running') return;
    const t = audio.currentTime;
    const f = 700 + Math.random() * 500;
    const osc = audio.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(f * 1.6, t + 0.09);
    const g = audio.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.035, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    osc.connect(g).connect(audio.destination);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  // ---- Input: click, tap, spacebar ----
  let localPumps = [];
  function pump() {
    ensureAudio();
    if (popped) return;
    // Mirror the server's ~8/sec limit so the handle doesn't move for ignored pumps.
    const now = performance.now();
    localPumps = localPumps.filter((t) => now - t < 1000);
    if (localPumps.length >= 8) return;
    localPumps.push(now);

    socket.emit('pump');
    onAnyPump();          // animate immediately; the server echo from us is skipped
    hintEl.style.opacity = '0';
  }

  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button > 0) return; // left button / touch only
    e.preventDefault();
    pump();
  });
  // Belt and braces against double-tap zoom and long-press menus on mobile.
  stage.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  stage.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) pump();
    }
  });

  function onAnyPump() {
    lastHandleKick = performance.now();
    if (shownPressure / max > 0.8 && Math.random() < 0.6) playSqueak();
  }

  // ---- Server events ----
  socket.on('state', (s) => {
    max = s.max;
    targetPressure = s.pressure;
    usersEl.textContent = s.users === 1 ? '1 person pumping' : `${s.users} people pumping`;
    poppedEl.textContent = `Balloons popped today: ${s.poppedToday}`;
    if (s.popped && !popped) {
      // Joined during the pause after a pop: just hide the balloon.
      popped = true;
      balloon.style.display = 'none';
    }
  });

  socket.on('pumped', ({ by }) => {
    if (by !== socket.id) onAnyPump();
  });

  socket.on('pop', ({ poppedToday, by }) => {
    poppedEl.textContent = `Balloons popped today: ${poppedToday}`;
    if (!popped) burst();
    popped = true;
    showMessage(by === socket.id ? 'You popped it!' : 'Someone popped it!');
  });

  socket.on('reset', (s) => {
    popped = false;
    targetPressure = s.pressure;
    shownPressure = 0;
    growIn = 0; // inflate the new balloon from nothing
    balloon.style.display = '';
    hideMessage();
  });

  socket.on('disconnect', () => { usersEl.textContent = 'Reconnecting…'; });

  function showMessage(text) {
    messageEl.textContent = text;
    messageEl.classList.add('show');
    clearTimeout(messageTimer);
    messageTimer = setTimeout(hideMessage, 3200);
  }
  function hideMessage() { messageEl.classList.remove('show'); }

  // ---- Pop: break the balloon into flying fragments ----
  function currentScale() {
    return (MIN_SCALE + (MAX_SCALE - MIN_SCALE) * Math.min(1, shownPressure / max)) * easeOut(growIn);
  }

  function burst() {
    playPop();
    const s = currentScale();
    balloon.style.display = 'none';
    const count = reducedMotion.matches ? 8 : 16;
    const svgNS = 'http://www.w3.org/2000/svg';
    for (let i = 0; i < count; i++) {
      // Random point inside the balloon's ellipse (centre ~ (0,-128) at scale 1).
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random());
      const x = Math.cos(a) * r * 90 * s;
      const y = -128 * s + Math.sin(a) * r * 115 * s;
      const size = (10 + Math.random() * 18) * s;
      const el = document.createElementNS(svgNS, 'path');
      // Irregular little shard.
      el.setAttribute('d',
        `M0 ${-size} L${size * 0.8} ${size * (Math.random() - 0.2)} L${-size * 0.6} ${size * 0.7} Z`);
      shardsLayer.appendChild(el);
      const speed = 260 + Math.random() * 320;
      const dir = Math.atan2(y + 128 * s, x) + (Math.random() - 0.5) * 0.6;
      shards.push({
        el, x, y,
        vx: Math.cos(dir) * speed,
        vy: Math.sin(dir) * speed - 120,
        rot: Math.random() * 360,
        vr: (Math.random() - 0.5) * 900,
        life: 0,
      });
    }
  }

  function updateShards(dt) {
    const DURATION = 0.7;
    shards = shards.filter((p) => {
      p.life += dt;
      if (p.life >= DURATION) { p.el.remove(); return false; }
      p.vy += 900 * dt; // gravity
      p.vx *= 0.97;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.el.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${p.rot.toFixed(0)})`);
      p.el.style.opacity = String(1 - p.life / DURATION);
      return true;
    });
  }

  // ---- Render loop ----
  const easeOut = (t) => 1 - Math.pow(1 - Math.min(1, t), 3);
  let lastFrame = performance.now();

  function frame(now) {
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;

    // Ease displayed pressure toward the server value.
    shownPressure += (targetPressure - shownPressure) * (1 - Math.exp(-dt * 10));
    if (growIn < 1) growIn = Math.min(1, growIn + dt / 0.9);

    if (!popped) {
      const ratio = Math.min(1, shownPressure / max);
      let s = currentScale();
      let sx = s, sy = s, rot = 0, tx = 0, ty = 0;

      if (!reducedMotion.matches) {
        const t = now / 1000;
        // Tension wobble starts at 60% and grows toward the max.
        const tension = Math.max(0, (ratio - 0.6) / 0.4);
        if (tension > 0) {
          rot = Math.sin(t * 7) * 2.5 * tension;
          const squish = Math.sin(t * 11) * 0.025 * tension;
          sx = s * (1 + squish);
          sy = s * (1 - squish);
        }
        // Nervous tremble above 80%.
        if (ratio > 0.8) {
          const k = (ratio - 0.8) / 0.2;
          tx = (Math.random() - 0.5) * 2.4 * k;
          ty = (Math.random() - 0.5) * 2.4 * k;
        }
      }
      balloon.setAttribute('transform',
        `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) rotate(${rot.toFixed(2)}) scale(${sx.toFixed(4)} ${sy.toFixed(4)})`);
    }

    // Pump handle: quick press down, slower return.
    const since = (now - lastHandleKick) / 1000;
    let down = 0;
    if (since < 0.06) down = since / 0.06;
    else if (since < 0.3) down = 1 - easeOut((since - 0.06) / 0.24);
    handle.setAttribute('transform', `translate(0 ${(down * 44).toFixed(1)})`);

    updateShards(dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
