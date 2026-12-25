// The mailbox. One Line object holds the messages of one line until the other end has read them.
// Messages arrive already encrypted; the key is never sent here.
import { DurableObject } from "cloudflare:workers";

const DAY = 24 * 60 * 60 * 1000;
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
    switch (`${request.method} ${action}`) {
      case "GET wait":
        return this.wait(request, seat, after);
      case "GET messages":
        return seat < 0 ? reply(404) : Response.json(await this.unread(seat, after));
      case "PUT messages":
        return seat < 0 ? reply(404) : this.keep(request, 1 - seat, Number(n), seats.length > 1);
    }
    return reply(404);
  }

  // An unused code lasts a day; a joined line lasts 30 days after its last message.
  async sit(seats) {
    await this.ctx.storage.put("seats", seats);
    await this.ctx.storage.setAlarm(Date.now() + (seats.length > 1 ? 30 : 1) * DAY);
    return reply(204);
  }

  // Asking for messages after number n also says that everything up to n was read.
  async unread(seat, after) {
    const all = await this.ctx.storage.list({ prefix: `${seat}:` });
    await this.ctx.storage.delete([...all.keys()].filter((key) => numberOf(key) <= after));
    return [...all].map(([key, body]) => [numberOf(key), body]).filter(([n]) => n > after);
  }

  // Numbers only go up. A late, lower one would be lost behind the reader's place, so its sender is told to send again.
  async keep(request, to, n, joined) {
    if (!Number.isSafeInteger(n)) return reply(400);
    if (!(Number(request.headers.get("content-length") ?? NaN) <= MAX_BYTES)) return reply(413);
    const body = await request.text();
    const unread = await this.ctx.storage.list({ prefix: `${to}:` });
    if (n <= ((await this.ctx.storage.get(`last${to}`)) ?? 0)) return reply(409);
    if (unread.size >= MAX_WAITING) return reply(429);
    await this.ctx.storage.put({ [place(to, n)]: body, [`last${to}`]: n });
    if (joined) await this.ctx.storage.setAlarm(Date.now() + 30 * DAY);
    const listeners = this.ctx.getWebSockets(String(to));
    for (const socket of listeners) finish(socket, "message");
    return reply(listeners.length ? 200 : 202); // 202: kept, but no session is waiting for it
  }

  // Holds a connection open until a message is waiting. One connection per seat.
  async wait(request, seat, after) {
    if (request.headers.get("upgrade") !== "websocket") return reply(426);
    const { 0: client, 1: server } = new WebSocketPair();
    if (seat < 0) {
      server.accept();
      finish(server, "ended");
    } else {
      for (const older of this.ctx.getWebSockets(String(seat))) finish(older, "replaced");
      this.ctx.acceptWebSocket(server, [String(seat)]);
      if ((await this.unread(seat, after)).length) finish(server, "message");
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async alarm() {
    for (const socket of this.ctx.getWebSockets()) finish(socket, "ended");
    await this.ctx.storage.deleteAll();
  }
}
