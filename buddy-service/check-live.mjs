import assert from "node:assert/strict";

const base = process.argv[2];
if (!base) throw new Error("Pass the Worker HTTPS origin");

async function call(path = "", bearer, body) {
  const response = await fetch(new URL("/groups" + path, base), {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      ...(bearer ? { Authorization: "Bearer " + bearer } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, value: await response.json() };
}

const created = await call("", undefined, { name: "Deployment check" });
assert.equal(created.status, 201);
const { group, token: host } = created.value;
const path = "/" + group;

try {
  const guests = [];
  for (const name of ["Tester A", "Tester B"]) {
    const invitation = await call(path + "/invite", host, { name });
    assert.equal(invitation.status, 201);
    guests.push(invitation.value.code.split(".")[1]);
  }
  const now = Date.now() / 1000;
  const point = { latitude: 36.13, longitude: -81.86, accuracy: 8, time: now };
  assert.equal((await call(path + "/status", crypto.randomUUID())).status, 403);
  assert.equal((await call(path + "/location", guests[0], { location: point })).status, 403);
  for (const guest of guests) {
    assert.equal((await call(path + "/respond", guest, { status: "accepted" })).status, 200);
    assert.equal((await call(path + "/location", guest, { location: point })).status, 200);
  }
  assert.equal((await call(path + "/location", host, { location: point })).status, 200);
  for (const viewer of [host, ...guests]) {
    const result = await call(path + "/status", viewer);
    assert.equal(result.status, 200);
    assert.equal(result.value.members.length, 3);
    assert(result.value.members.every(member => member.status === "accepted" && member.location));
    assert(result.value.members.every(member => !Object.hasOwn(member, "token")));
  }
  console.log("Verified group invitations and reciprocal locations across three independent credentials.");
} finally {
  assert.equal((await call(path + "/close", host, {})).status, 200);
}
assert.equal((await call(path + "/status", host)).status, 404);
