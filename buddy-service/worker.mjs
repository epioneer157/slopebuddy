import {terrainRequest} from "./terrain.mjs";
export {ResortTerrain} from "./terrain.mjs";
import { invitationPage } from "./friends.mjs";
export { SkiFriends } from "./friends.mjs";

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const groupLifetime = 16 * 60 * 60 * 1000;
const locationLifetime = 5 * 60;
const json = (body, status = 200) => Response.json(body, {
  status, headers: { "Cache-Control": "no-store" },
});
const problem = (status) => json({ error: status }, status);

export default {
  async scheduled(_event, env) {
    const network = env.FRIENDS.get(env.FRIENDS.idFromName("friend-network"));
    const response = await network.fetch("https://internal/session-invite-cleanup", { method: "POST" });
    if (!response.ok) throw new Error(`Session invitation cleanup failed: ${response.status}`);
  },
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (request.method === "GET" && path === "/.well-known/apple-app-site-association") {
      const prefix = env.APPLE_APP_ID_PREFIX;
      if (!/^[A-Z0-9]{10}$/.test(prefix ?? "")) return problem(503);
      const detail = {appID:prefix+".com.epioneer.slopebuddy",paths:["/join"]};
      if (env.SLOPE_PLUS_PREVIEW==="1") detail.paths.push("/join/qr");
      return Response.json({applinks:{apps:[],details:[detail]}},
        {headers:{"Cache-Control":"public, max-age=300"}});
    }
    if (request.method === "GET" && path.startsWith("/terrain/v1/")) return terrainRequest(path.slice(12),env);
    if (request.method === "GET" && path.startsWith("/terrain/v2/")) return terrainRequest(path.slice(12),env,"v2");
    if (path === "/health/sessions" && request.method === "GET") {
      return env.FRIENDS.get(env.FRIENDS.idFromName("friend-network")).fetch(request);
    }
    const [, resource, providedID, operation, extra] = path.split("/");
    if (env.SLOPE_PLUS_PREVIEW==="1" && resource==="join" && (!providedID||providedID==="qr") && !operation && !extra && request.method==="GET") {
      const direct=providedID==="qr";
      return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SlopeBuddy Plus Beta</title><style>body{font:18px system-ui;max-width:440px;margin:3rem auto;padding:1rem;background:#eaf5fb;color:#16466f}a{display:block;background:#ed731b;color:white;padding:12px;border-radius:12px;text-align:center;text-decoration:none;font-weight:700}a[hidden]{display:none}</style><h1>SlopeBuddy Plus Beta</h1><p>This invitation works only with the internal experimental TestFlight build.</p><a id="open" hidden>Join in SlopeBuddy Beta</a><script>const fragment=location.hash.slice(1).split('~')[0],query=new URLSearchParams(location.search).get('code');const c=fragment||query||'';if(query)history.replaceState(null,'',location.pathname+(c?'#'+encodeURIComponent(c):''));if((!fragment||!query||fragment===query)&&/^[a-f0-9-]{36}[.][a-f0-9-]{36}$/i.test(c)){const a=document.getElementById('open');a.href='slopebuddy-plus://invite?code='+encodeURIComponent(c)+'&confirm=${direct?0:1}';a.hidden=false}</script></html>`,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
    }
    if (resource === "join" && !providedID && request.method === "GET") return invitationPage();
    if (resource === "friends" && providedID && !operation && !extra) {
      return env.FRIENDS.get(env.FRIENDS.idFromName("friend-network")).fetch(request);
    }
    if (resource !== "groups" || extra) return problem(404);
    const id = providedID || (request.method === "POST" ? crypto.randomUUID() : "");
    if (!uuid.test(id)) return problem(404);
    const target = new URL(request.url);
    target.pathname = "/" + id.toLowerCase() + "/" + (providedID ? operation || "status" : "create");
    if (providedID && operation === "create") return problem(404);
    return env.GROUPS.get(env.GROUPS.idFromName(id.toLowerCase())).fetch(new Request(target, request));
  },
};

export class SkiGroup {
  constructor(state) {
    this.storage = state.storage;
  }

  async fetch(request) {
    const [, id, action] = new URL(request.url).pathname.split("/");
    const token = request.headers.get("Authorization")?.replace(/^Bearer /, "");
    let body;
    if (request.method === "POST") {
      const text = await request.text();
      if (text.length > 4096) return problem(413);
      try { body = JSON.parse(text); } catch { return problem(400); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return problem(400);
    } else if (action !== "status" || request.method !== "GET") {
      return problem(405);
    }

    return this.storage.transaction(async storage => {
      const group = await storage.get("group");
      if (action === "create" && !group) {
        const name = typeof body?.name === "string" ? body.name.trim().slice(0, 40) : "";
        if (!name) return problem(400);
        const host = member(name, "accepted");
        await storage.put("group", { host: host.id, members: [host], expires: Date.now() + groupLifetime });
        await storage.setAlarm(Date.now() + groupLifetime);
        return json({ group: id, token: host.token, host: true }, 201);
      }
      if (!group || group.expires < Date.now()) return problem(404);
      const caller = group.members.find(entry => entry.token === token);
      if (!caller) return problem(403);
      const isHost = caller.id === group.host;

      if (action === "status") return json(snapshot(group, caller));
      if (action === "invite" && isHost) {
        const name = typeof body.name === "string" ? body.name.trim().slice(0, 40) : "";
        if (!name || group.members.length >= 12) return problem(400);
        const recipient = member(name, "invited");
        group.members.push(recipient);
        await storage.put("group", group);
        return json({ code: id + "." + recipient.token }, 201);
      }
      if (action === "respond" && caller.status === "invited" && ["accepted", "declined"].includes(body.status)) {
        caller.status = body.status;
      } else if (action === "location" && caller.status === "accepted") {
        if (!validLocation(body.location) || body.location.time <= (caller.clearedAt ?? 0)) return problem(400);
        if (!caller.location || body.location.time > caller.location.time) {
          const { latitude, longitude, time, accuracy } = body.location;
          caller.location = { latitude, longitude, time, accuracy };
        }
      } else if (action === "clear" && caller.status === "accepted") {
        delete caller.location;
        caller.clearedAt = Date.now() / 1000;
      } else if (action === "remove" && isHost && body.status !== group.host) {
        group.members = group.members.filter(entry => entry.id !== body.status);
      } else if (action === "close" && isHost) {
        await storage.delete("group");
        await storage.deleteAlarm();
        return json({ owner: caller.name, selfID: caller.id, members: [] });
      } else {
        return problem(403);
      }
      await storage.put("group", group);
      return json(snapshot(group, caller));
    });
  }

  async alarm() { await this.storage.deleteAll(); }
}

function member(name, status) {
  return { id: crypto.randomUUID(), token: crypto.randomUUID(), name, status };
}

function snapshot(group, caller) {
  return {
    owner: group.members.find(entry => entry.id === group.host).name,
    selfID: caller.id,
    members: group.members.filter(entry => caller.status === "accepted" || entry.id === caller.id)
      .map(({ id, name, status, location }) => {
        const current = location && Date.now() / 1000 - location.time <= locationLifetime;
        return { id, name, status, location: current ? location : null };
      }),
  };
}

function validLocation(point) {
  return point && ["latitude", "longitude", "time", "accuracy"]
    .every(field => Number.isFinite(point[field])) &&
    Math.abs(point.latitude) <= 90 && Math.abs(point.longitude) <= 180 &&
    point.accuracy > 0 && point.accuracy <= 45 && Math.abs(Date.now() / 1000 - point.time) < 90;
}
