# Balloon prompt

Paste this into Claude Code to build the project.

```
Build a small real-time multiplayer web toy, deployable on Render as a Node web service.

CONCEPT
One shared balloon connected by a hose to a hand pump. Everyone who has the page open pumps the same balloon. Each pump inflates it a little. When it reaches its maximum size, it pops. After a short pause, a new balloon appears and the cycle repeats.

STACK
- Node.js + Express + Socket.IO (WebSockets)
- Plain HTML/CSS/JS frontend in /public, no build step, no framework
- server.js at the project root. package.json with a "start" script: "node server.js"
- Listen on process.env.PORT (fallback 3000)

SERVER (authoritative, in-memory state)
- State: pressure (0 to MAX_PRESSURE, default 100), poppedAt, pumpCount for this balloon, connected user count.
- Event "pump": adds a random 1.5-3.5 to pressure. Ignore pumps while the balloon is popped. Rate-limit each socket to about 8 pumps per second.
- Because the increment is random, nobody knows exactly when it pops.
- When pressure >= MAX_PRESSURE: broadcast "pop", then after 4 seconds reset to a new balloon and broadcast "reset".
- Broadcast "state" ({pressure, max, users, popped}) after each change, throttled to at most 20 per second.
- Send the full state to each client on connect. Update the user count on connect and disconnect.
- Slowly deflate 1 pressure per second if nobody pumps, so the balloon doesn't stay on the edge forever.
- Add a /health route returning "ok".

FRONTEND
- Full-screen, minimal, flat design: off-white background, one saturated balloon colour, a simple dark pump. Clean SVG, no gradients or clip art.
- The balloon scales smoothly with pressure and wobbles slightly as it nears the maximum (tension). Add a subtle squeak/tremble when above 80%.
- A hand pump at the bottom with a handle that moves down when pumped and returns up. A hose connects it to the balloon.
- Pump with a click, tap, or the spacebar. It must work on mobile with touch, no double-tap zoom, and no text selection.
- Other users' pumps should be visible: when anyone pumps, the pump handle also animates, so it feels like a crowd operating it.
- Pop: the balloon bursts into fragments with a quick animation and a short pop sound (generate with the Web Audio API, no audio files). The user who landed the final pump is announced: "Someone popped it!" Do not use names or accounts.
- Show small text: "N people pumping" and "Balloons popped today: X" (X stored in memory is fine).
- After the reset, a new balloon smoothly inflates from small.
- Respect prefers-reduced-motion by removing the wobble.
- Responsive from phone to desktop.

PROJECT SETUP
- Create README.md with a short description and how to run locally (npm install, npm start).
- Create .gitignore (node_modules, .env).
- Keep code tidy, commented where it matters, in a few files max.

GIT AND DEPLOY
- Commit everything and push to the existing GitHub repo.
- Then tell me exactly what to enter on Render: service type (Web Service), runtime, build command, start command, and that the free tier sleeps when idle and resets the balloon on restart.

Before finishing, run it locally, open two browser tabs, and confirm that pumping in one shows up in the other and that the pop and reset work.
```
