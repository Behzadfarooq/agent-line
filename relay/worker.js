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
const digest = async (text) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).toHex();

// Ends a waiting connection with the reason: "message", "replaced" or "ended".
function finish(socket, why) {
  socket.send(why);
  socket.close(1000, why);
}

export default {
  fetch(request, env) {
    const [, room, kind] = new URL(request.url).pathname.split("/");
    if (!/^[\w-]{43}$/.test(room)) return reply(404);
    return env.LINES.getByName(kind === "group" ? `group:${room}` : room).fetch(request);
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
    const id = await digest(token);
    if (action === "group") return this.group(request, id, n, searchParams);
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

  // Group objects have their own namespace. The mailbox knows opaque member IDs,
  // never the display names, invitation secrets or message key.
  async group(request, auth, action, params) {
    const verb = `${request.method} ${action}`;
    const key = /^[\w-]{43}$/;
    const sql = (query, ...args) => this.ctx.storage.sql.exec(query, ...args);
    const one = (...args) => sql(...args).toArray()[0];
    let body;
    if (request.method === "POST" || request.method === "PUT") {
      const size = Number(request.headers.get("content-length"));
      if (!(size > 0 && size <= (request.method === "PUT" ? MAX_BYTES : 4096))) return reply(413);
      body = await request.text();
    }
    const start = verb === "POST start";
    if (start && !/^[\w-]{43} [\w-]+$/.test(body)) return reply(400);
    if (!this.groupReady && !one("SELECT 1 FROM sqlite_master WHERE name='members'")) {
      if (verb !== "POST start") return verb === "GET wait" ? this.wait(request, -1) : reply(404);
      sql(`CREATE TABLE members (
        id TEXT PRIMARY KEY, profile TEXT, auth TEXT UNIQUE, ticket TEXT UNIQUE, box TEXT,
        expires INTEGER, joined INTEGER DEFAULT 0, seen INTEGER DEFAULT 0, awake INTEGER DEFAULT 0);
        CREATE TABLE posts (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, sender TEXT, n INTEGER, body TEXT, pending INTEGER,
        created INTEGER, fingerprint TEXT, status INTEGER, UNIQUE(sender,n));
        CREATE INDEX post_age ON posts(created);`);
    }
    this.groupReady = true;
    const fingerprint = verb === "PUT messages" ? await digest(body) : null;
    const now = Date.now();
    const member = one("SELECT rowid, id FROM members WHERE auth=?", auth);
    if (verb === "POST start" || verb === "POST invite") {
      if (start && one("SELECT 1 FROM members LIMIT 1")) return member?.rowid === 1 ? reply(204) : reply(410);
      if (!start && member?.rowid !== 1) return reply(403);
      const [id, profile, ticket, box] = body.split(" ");
      if (!start && (!key.test(id) || !profile || !key.test(ticket) || !box)) return reply(400);
      sql("DELETE FROM members WHERE auth IS NULL AND (expires<=? OR id=?)", now, id);
      if (one("SELECT 1 FROM members WHERE id=?", id)) return reply(422);
      if (start) sql("INSERT INTO members(id,profile,auth) VALUES(?,?,?)", id, profile, auth);
      else sql("INSERT INTO members(id,profile,ticket,box,expires) VALUES(?,?,?,?,?)", id, profile, ticket, box, now + DAY);
      await this.renew();
      return reply(204);
    }
    if (verb === "POST join") {
      // Claim once, in the same transaction as the history boundary.
      const entry = one("SELECT id, auth, box, expires FROM members WHERE ticket=?", body);
      if (!entry || entry.expires <= now) return reply(404);
      if (entry.auth && entry.auth !== auth) return reply(410);
      if (!entry.auth) {
        if (member) return reply(409);
        const head = one("SELECT coalesce(max(seq),0) AS n FROM posts").n;
        sql("UPDATE members SET auth=?, joined=?, seen=? WHERE id=?", auth, head, head, entry.id);
      }
      await this.renew();
      return Response.json([entry.id, entry.box]);
    }
    if (!member) return verb === "GET wait" ? this.wait(request, -1) : reply(404);
    const { id } = member;
    const after = Number(params.get("after")) || 0;
    if (!Number.isSafeInteger(after) || after < 0) return reply(400);
    await this.renew();
    // Every chat on a member's computer shares one cursor. Read it immediately
    // before the synchronous update so simultaneous reads cannot double-ack.
    const { seen, joined } = one("SELECT seen, joined FROM members WHERE id=?", id);
    if (verb === "GET members")
      return Response.json(sql("SELECT id,profile,rowid=1 AS owner FROM members WHERE auth IS NOT NULL ORDER BY rowid").toArray());
    if (verb === "GET news") {
      const unread = one("SELECT max(seq) AS n FROM posts WHERE sender!=? AND seq>? AND body IS NOT NULL", id, seen);
      return new Response(String(unread.n ?? 0));
    }
    if (verb === "GET wait") {
      // A sibling chat might already have saved the answer and acknowledged it.
      const latest = one("SELECT max(seq) AS n FROM posts WHERE sender!=? AND seq>?", id, joined).n ?? 0;
      return this.wait(request, id, after, params.has("answer") ? "answer" : "listen", latest);
    }
    if (verb === "GET messages") {
      // One receipt per reader. The sender was excluded when the post was created.
      const cursor = Math.min(after, one("SELECT coalesce(max(seq),0) AS n FROM posts").n);
      if (cursor > seen) {
        sql(`UPDATE posts SET pending=pending-1, body=CASE WHEN pending=1 THEN NULL ELSE body END
          WHERE seq>? AND seq<=? AND sender!=? AND body IS NOT NULL`, seen, cursor, id);
        sql("UPDATE members SET seen=? WHERE id=?", cursor, id);
      }
      return Response.json(sql(`SELECT seq,body,sender,n FROM posts
        WHERE seq>? AND sender!=? AND body IS NOT NULL ORDER BY seq LIMIT ?`, Math.max(cursor, seen), id, MAX_WAITING).raw().toArray());
    }
    if (verb !== "PUT messages") return reply(404);
    const n = Number(params.get("n"));
    if (!Number.isSafeInteger(n) || n < 1) return reply(400);
    const previous = one("SELECT fingerprint,status FROM posts WHERE sender=? AND n=?", id, n);
    if (previous) return reply(previous.fingerprint === fingerprint ? previous.status : 409);
    const count = one("SELECT count(*) AS n FROM members WHERE auth IS NOT NULL").n - 1;
    if (!count) return reply(412);
    const sockets = this.ctx.getWebSockets().filter((ws) => !this.ctx.getTags(ws).includes(id) && ws.readyState === WebSocket.OPEN);
    const listening = sockets.filter((ws) => this.ctx.getTags(ws).some((tag) => tag.endsWith(" listen")));
    const heard = listening.length || one("SELECT 1 FROM members WHERE id!=? AND awake>? LIMIT 1", id, now - 5 * MINUTE);
    const status = heard ? 200 : 202;
    sql("DELETE FROM posts WHERE seq IN (SELECT seq FROM posts WHERE created<? ORDER BY created LIMIT 100)", now - 60 * DAY);
    sql("INSERT INTO posts(sender,n,body,pending,created,fingerprint,status) VALUES(?,?,?,?,?,?,?)", id, n, body, count, now, fingerprint, status);
    for (const ws of listening) sql("UPDATE members SET awake=? WHERE id=?", now, this.ctx.getTags(ws)[0]);
    for (const ws of sockets) finish(ws, "message");
    return reply(status);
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
  async wait(request, seat, after, role, latest) {
    if (request.headers.get("upgrade") !== "websocket") return reply(426);
    const { 0: client, 1: server } = new WebSocketPair();
    if (seat === -1) {
      server.accept();
      finish(server, "ended");
    } else {
      if (role === "listen") for (const older of this.ctx.getWebSockets(`${seat} listen`)) finish(older, "replaced");
      this.ctx.acceptWebSocket(server, [String(seat), `${seat} ${role}`]);
      if ((latest ?? await this.ctx.storage.get(`last${seat}`) ?? 0) > after) finish(server, "message");
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async alarm() {
    for (const socket of this.ctx.getWebSockets()) finish(socket, "ended");
    await this.ctx.storage.deleteAll();
    this.groupReady = false;
  }
}
