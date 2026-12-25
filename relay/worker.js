// The mailbox. One Line object holds the messages of one line until the other end has read them.
// Messages arrive already encrypted; the key is never sent here.
import { DurableObject } from "cloudflare:workers";

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const MAX_BYTES = 100_000;
const MAX_WAITING = 100;

// Statuses only: the script has its own words for each, because a session must never act on a mailbox's text.
const reply = (status) => new Response(null, { status });
const place = (seat, n) => `${seat}:${String(n).padStart(16, "0")}`;
const numberOf = (key) => Number(key.split(":")[1]);

// Ends a waiting connection with the reason: "message", "replaced" or "ended".
function finish(socket, why) {
  socket.send(why);
  socket.close(1000, why);
}

export default {
  fetch(request, env) {
    const room = new URL(request.url).pathname.split("/")[1];
    if (!/^[\w-]{43}$/.test(room)) return reply(404);
    return env.LINES.getByName(room).fetch(request);
  },
};

export class Line extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // Answered without waking this object, so a quiet line uses none of the plan's compute.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request) {
    const { pathname, searchParams } = new URL(request.url);
    const [, , action, n] = pathname.split("/");
    const token = request.headers.get("authorization") ?? "";
    if (!/^Bearer [\w-]{43}$/.test(token)) return reply(401);

    // Only the token's hash is kept. A line has two seats, in the order they were taken.
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const id = new Uint8Array(hash).toHex();
    const seats = (await this.ctx.storage.get("seats")) ?? [];
    const after = Number(searchParams.get("after")) || 0;

    switch (`${request.method} ${action}`) {
      case "POST start":
        return seats.length ? reply(410) : this.sit([id]);
      case "POST join":
        if (!seats.length) return reply(404);
        return seats.length > 1 ? reply(410) : this.sit([...seats, id]);
    }

    const seat = seats.indexOf(id);
    if (seat >= 0 && seats.length > 1) await this.renew();
    switch (`${request.method} ${action}`) {
      case "GET wait":
        return this.wait(request, seat, after, searchParams.has("answer") ? "answer" : "listen");
      case "GET messages":
        return seat < 0 ? reply(404) : Response.json(await this.unread(seat, after));
      case "GET news": // the highest unread number, for a look that reads nothing
        return seat < 0 ? reply(404) : new Response(String(await this.news(seat)));
      case "PUT messages":
        return seat < 0 ? reply(404) : this.keep(request, 1 - seat, Number(n));
    }
    return reply(404);
  }

  // An unused code lasts a day.
  async sit(seats) {
    await this.ctx.storage.put("seats", seats);
    await this.ctx.storage.setAlarm(Date.now() + DAY);
    return reply(204);
  }

  // A connection lasts until neither side has used it for 60 days. Renewed at most once in 30 days, to write little.
  async renew() {
    if ((await this.ctx.storage.getAlarm()) < Date.now() + 60 * DAY) await this.ctx.storage.setAlarm(Date.now() + 90 * DAY);
  }

  async news(seat) {
    const [key] = (await this.ctx.storage.list({ prefix: `${seat}:`, reverse: true, limit: 1 })).keys();
    return key ? numberOf(key) : 0;
  }

  // Asking for messages after number n also says that everything up to n was read.
  async unread(seat, after) {
    const all = await this.ctx.storage.list({ prefix: `${seat}:` });
    await this.ctx.storage.delete([...all.keys()].filter((key) => numberOf(key) <= after));
    return [...all].map(([key, body]) => [numberOf(key), body]).filter(([n]) => n > after);
  }

  // Numbers only go up. A late, lower one would be lost behind the reader's place, so its sender is told to send again.
  async keep(request, to, n) {
    if (!Number.isSafeInteger(n)) return reply(400);
    if (!(Number(request.headers.get("content-length") ?? NaN) <= MAX_BYTES)) return reply(413);
    const body = await request.text();
    const unread = await this.ctx.storage.list({ prefix: `${to}:` });
    if (n <= ((await this.ctx.storage.get(`last${to}`)) ?? 0)) return reply(409);
    if (unread.size >= MAX_WAITING) return reply(429);
    // A session that was woken in the last minutes is busy with what woke it, and still counts as listening.
    const awake = this.ctx.getWebSockets(`${to} listen`).length ? Date.now() : ((await this.ctx.storage.get(`awake${to}`)) ?? 0);
    await this.ctx.storage.put({ [place(to, n)]: body, [`last${to}`]: n, [`awake${to}`]: awake });
    for (const socket of this.ctx.getWebSockets(String(to))) finish(socket, "message");
    return reply(Date.now() - awake < 5 * MINUTE ? 200 : 202); // 202: kept, but no session listens
  }

  // Holds a connection open until something after number `after` was sent, even if another session took it meanwhile.
  // One session per seat listens, the newest. Any number can wait for the answer to their own question.
  async wait(request, seat, after, role) {
    if (request.headers.get("upgrade") !== "websocket") return reply(426);
    const { 0: client, 1: server } = new WebSocketPair();
    if (seat < 0) {
      server.accept();
      finish(server, "ended");
    } else {
      if (role === "listen") for (const older of this.ctx.getWebSockets(`${seat} listen`)) finish(older, "replaced");
      this.ctx.acceptWebSocket(server, [String(seat), `${seat} ${role}`]);
      if (((await this.ctx.storage.get(`last${seat}`)) ?? 0) > after) finish(server, "message");
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async alarm() {
    for (const socket of this.ctx.getWebSockets()) finish(socket, "ended");
    await this.ctx.storage.deleteAll();
  }
}
