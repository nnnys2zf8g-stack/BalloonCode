# Balloon

One shared balloon, connected by a hose to a hand pump. Everyone who has the page open pumps the same balloon. Each pump adds a random amount of air, so nobody knows exactly which pump will pop it. After a pop, a new balloon inflates a few seconds later.

Built with Node.js, Express and Socket.IO. The frontend is plain HTML, CSS and JavaScript in `public/`, with no build step.

## Run locally

Requires Node.js 18 or newer.

```bash
npm install
npm start
```

Then open http://localhost:3000 in a couple of browser tabs and pump with a click, a tap or the spacebar.

The server listens on `process.env.PORT` (default 3000) and has a `/health` route that returns `ok`.

## Notes

- All state lives in memory: restarting the server starts a fresh balloon and resets the "popped today" count.
- Each connection is limited to about 8 pumps per second.
- The balloon slowly deflates when nobody is pumping.
