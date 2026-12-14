const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const validID = value => typeof value === "string" && uuid.test(value);
const now = () => Date.now() / 1000;
const liveDuration = 16 * 3600;
const locationAge = 90;
const resortPresenceAge = 90;

export class BuddySessions {
  constructor(storage) {
    this.storage = storage;
    this.sql = storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS buddy_sessions(id TEXT PRIMARY KEY, owner TEXT NOT NULL, resort TEXT NOT NULL, name TEXT NOT NULL, started REAL NOT NULL, ended REAL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS buddy_session_members(session TEXT, id TEXT, accepted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(session,id))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS resort_presence(id TEXT PRIMARY KEY, resort TEXT NOT NULL, time REAL NOT NULL)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS buddy_session_members_id ON buddy_session_members(id)");
  }

  rows(query, ...args) { return this.sql.exec(query, ...args).toArray(); }

  areFriends(a, b) {
    return this.rows("SELECT 1 FROM friends WHERE a=? AND b=?", ...[a, b].sort()).length > 0;
  }

  active(room) {
    return this.rows("SELECT * FROM buddy_sessions WHERE id=? AND started>? AND ended IS NULL", room, now()-liveDuration)[0];
  }

  canJoin(id, room) {
    const session = this.active(room);
    if (!session) return false;
    if (session.owner === id) return true;
    return this.areFriends(id, session.owner) && this.rows(
      "SELECT 1 FROM buddy_session_members WHERE session=? AND id=? AND accepted=1", room, id
    ).length > 0;
  }

  setResort(id, resort) {
    if (resort === null) {
      this.sql.exec("DELETE FROM resort_presence WHERE id=?", id);
    } else if (typeof resort === "string" && resort.length > 0 && resort.length <= 150) {
      this.sql.exec("INSERT OR REPLACE INTO resort_presence VALUES (?,?,?)", id, resort, now());
    } else return 400;
    this.sql.exec("DELETE FROM resort_presence WHERE time<=?", now()-resortPresenceAge);
    return 200;
  }

  nearby(id) {
    return this.rows(`SELECT other.id FROM resort_presence mine JOIN resort_presence other ON mine.resort=other.resort
      JOIN friends f ON (f.a=mine.id AND f.b=other.id) OR (f.b=mine.id AND f.a=other.id)
      WHERE mine.id=? AND mine.time>? AND other.time>?`, id, now()-resortPresenceAge, now()-resortPresenceAge)
      .map(person => person.id);
  }

  listFor(id) {
    return this.rows(`SELECT s.id,s.resort,s.name,p.name AS host,m.accepted,s.owner
      FROM buddy_sessions s JOIN profiles p ON p.id=s.owner
      LEFT JOIN buddy_session_members m ON m.session=s.id AND m.id=?
      WHERE s.ended IS NULL AND s.started>? AND (s.owner=? OR m.id=?)
      ORDER BY s.started DESC`, id, now()-liveDuration, id, id)
      .filter(room => room.owner === id || this.areFriends(id, room.owner))
      .map(({id: room,resort,name,host,accepted,owner}) => ({
        id: room, resort, name, host, owner, mine: owner === id,
        participants: [
          {id: owner, name: host, joined: true},
          ...this.rows(`SELECT m.id,p.name,m.accepted FROM buddy_session_members m
            JOIN profiles p ON p.id=m.id WHERE m.session=? ORDER BY p.name`, room)
            .filter(person => (owner === id || accepted || person.id === id) && this.areFriends(owner, person.id))
            .map(person => ({id: person.id, name: person.name, joined: Boolean(person.accepted)})),
        ],
        joined: owner === id || Boolean(accepted),
        sharing: this.rows(`SELECT p.id,p.name FROM active_groups a JOIN locations l ON l.id=a.id
          JOIN profiles p ON p.id=a.id WHERE a.host=? AND l.time>? ORDER BY p.name`,room,now()-locationAge)
          .filter(person => this.canJoin(person.id,room)).map(person => person.name),
      }));
  }

  start(id, {group, resort, name, recipients}) {
    if (!validID(group) || typeof resort !== "string" || !resort || resort.length > 150 ||
        typeof name !== "string" || !name || name.length > 150 || !this.allowedRecipients(id, recipients)) return 400;
    return this.storage.transactionSync(() => {
      const current = this.rows("SELECT owner,ended FROM buddy_sessions WHERE id=?",group)[0];
      if (current) return current.owner === id && !current.ended ? 200 : 409;
      this.sql.exec("INSERT INTO buddy_sessions VALUES (?,?,?,?,?,NULL)",group,id,resort,name,now());
      for (const recipient of recipients) this.sql.exec("INSERT INTO buddy_session_members VALUES (?,?,0)",group,recipient);
      return 200;
    });
  }

  invite(id, {group, recipients}) {
    if (!validID(group) || !this.allowedRecipients(id, recipients)) return 400;
    if (this.active(group)?.owner !== id) return 403;
    return this.storage.transactionSync(() => {
      const count = this.rows("SELECT COUNT(*) AS total FROM buddy_session_members WHERE session=?", group)[0].total;
      const existing = new Set(this.rows("SELECT id FROM buddy_session_members WHERE session=?", group).map(person => person.id));
      const added = recipients.filter(person => !existing.has(person));
      if (count + added.length > 50) return 400;
      for (const recipient of added) this.sql.exec("INSERT INTO buddy_session_members VALUES (?,?,0)", group, recipient);
      return 200;
    });
  }

  remove(id, {group, id: recipient}) {
    if (!validID(group) || !validID(recipient)) return 400;
    const room = this.active(group);
    if (!room || recipient === room.owner || (recipient !== id && room.owner !== id)) return 403;
    this.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM buddy_session_members WHERE session=? AND id=?", group, recipient);
      if (this.rows("SELECT 1 FROM active_groups WHERE host=? AND id=?", group, recipient).length) {
        this.sql.exec("DELETE FROM locations WHERE id=?", recipient);
        this.sql.exec("DELETE FROM location_metrics WHERE id=?", recipient);
        this.sql.exec("DELETE FROM active_groups WHERE host=? AND id=?", group, recipient);
      }
    });
    return 200;
  }

  join(id, {group, resort}) {
    if (!validID(group)) return 400;
    const session = this.active(group);
    if (!session || session.resort !== resort || !this.areFriends(id,session.owner)) return 403;
    const matched = this.rows("UPDATE buddy_session_members SET accepted=1 WHERE session=? AND id=? RETURNING id",group,id);
    return matched.length ? 200 : 403;
  }

  end(id, group) {
    if (!validID(group)) return 400;
    const room = this.active(group);
    if (room && room.owner !== id) return this.remove(id, {group, id});
    this.storage.transactionSync(() => {
      const ended = this.rows("UPDATE buddy_sessions SET ended=? WHERE id=? AND owner=? AND ended IS NULL RETURNING id",now(),group,id);
      if (!ended.length) return;
      this.sql.exec("DELETE FROM locations WHERE id IN (SELECT id FROM active_groups WHERE host=?)",group);
      this.sql.exec("DELETE FROM location_metrics WHERE id IN (SELECT id FROM active_groups WHERE host=?)",group);
      this.sql.exec("DELETE FROM active_groups WHERE host=?",group);
    });
    return 200;
  }

  allowedRecipients(id, recipients) {
    return Array.isArray(recipients) && recipients.length > 0 && recipients.length <= 50 &&
      new Set(recipients).size === recipients.length && recipients.every(person => validID(person) && this.areFriends(id,person));
  }

}
