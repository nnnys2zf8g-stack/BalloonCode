// Balloon: one shared balloon, pumped by everyone who has the page open.
// The server owns all state; clients only send "pump" and render what they receive.

const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;
const MAX_PRESSURE = 100;
const PUMP_MIN = 1.5;
const PUMP_MAX = 3.5;
const RESET_DELAY_MS = 4000;     // pause between pop and the next balloon
const DEFLATE_PER_SEC = 1;       // slow leak when nobody pumps
const IDLE_BEFORE_DEFLATE_MS = 1000;
const MAX_PUMPS_PER_SEC = 8;     // per-socket rate limit
const STATE_INTERVAL_MS = 50;    // at most 20 "state" broadcasts per second

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_req, res) => res.type('text').send('ok'));

// ---- In-memory state (resets when the process restarts) ----
const state = {
  pressure: 0,
  popped: false,
  poppedAt: null,
  pumpCount: 0,      // pumps on the current balloon
  users: 0,
  poppedToday: 0,
  day: today(),
  lastPumpAt: 0,
};

function today() {
  return new Date().toISOString().slice(0, 10);
}

function publicState() {
  // Roll the daily counter over at UTC midnight.
  if (state.day !== today()) {
    state.day = today();
    state.poppedToday = 0;
  }
  return {
    pressure: state.pressure,
    max: MAX_PRESSURE,
    users: state.users,
    popped: state.popped,
    pumpCount: state.pumpCount,
    poppedToday: state.poppedToday,
  };
}

// ---- Throttled state broadcast ----
// Changes mark the state dirty; a single timer sends at most one update per interval.
let dirty = false;
let lastSent = 0;
let sendTimer = null;

function markDirty() {
  dirty = true;
  if (sendTimer) return;
  const wait = Math.max(0, STATE_INTERVAL_MS - (Date.now() - lastSent));
  sendTimer = setTimeout(flushState, wait);
}

function flushState() {
  sendTimer = null;
  if (!dirty) return;
  dirty = false;
  lastSent = Date.now();
  io.emit('state', publicState());
}

// ---- Pop and reset ----
function pop(socketId) {
  state.popped = true;
  state.poppedAt = Date.now();
  state.pressure = MAX_PRESSURE;
  state.poppedToday += 1;
  // Tell everyone it popped; the popper's id lets their page say "You popped it!".
  io.emit('pop', { poppedToday: state.poppedToday, by: socketId });
  markDirty();

  setTimeout(() => {
    state.pressure = 0;
    state.pumpCount = 0;
    state.popped = false;
    state.poppedAt = null;
    io.emit('reset', publicState());
    markDirty();
  }, RESET_DELAY_MS);
}

// ---- Slow deflation when idle ----
setInterval(() => {
  if (state.popped || state.pressure <= 0) return;
  if (Date.now() - state.lastPumpAt < IDLE_BEFORE_DEFLATE_MS) return;
  state.pressure = Math.max(0, state.pressure - DEFLATE_PER_SEC);
  markDirty();
}, 1000);

// ---- Connections ----
io.on('connection', (socket) => {
  state.users += 1;
  socket.emit('state', publicState());
  markDirty();

  // Sliding one-second window of this socket's pump timestamps.
  let recent = [];

  socket.on('pump', () => {
    const now = Date.now();
    recent = recent.filter((t) => now - t < 1000);
    if (recent.length >= MAX_PUMPS_PER_SEC) return; // rate limited
    if (state.popped) return;                        // ignore pumps during the pop pause
    recent.push(now);

    state.pressure += PUMP_MIN + Math.random() * (PUMP_MAX - PUMP_MIN);
    state.pumpCount += 1;
    state.lastPumpAt = now;

    // Every client animates the pump handle, so the crowd is visible.
    io.emit('pumped', { by: socket.id });

    if (state.pressure >= MAX_PRESSURE) pop(socket.id);
    else markDirty();
  });

  socket.on('disconnect', () => {
    state.users = Math.max(0, state.users - 1);
    markDirty();
  });
});

server.listen(PORT, () => {
  console.log(`Balloon server listening on http://localhost:${PORT}`);
});
