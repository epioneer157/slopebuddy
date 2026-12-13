const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const validID = value => typeof value === "string" && uuid.test(value);
const now = () => Date.now() / 1000;
const liveDuration = 16 * 3600;
const locationAge = 90;

export class BuddySessions {
  constructor(storage) {
    this.storage = storage;
    this.sql = storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS buddy_sessions(id TEXT PRIMARY KEY, owner TEXT NOT NULL, resort TEXT NOT NULL, name TEXT NOT NULL, started REAL NOT NULL, ended REAL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS buddy_session_members(session TEXT, id TEXT, accepted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(session,id))");
    this.sql.exec("CREATE INDEX IF NOT EXISTS buddy_session_members_id ON buddy_session_members(id)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS shared_ski_days(owner TEXT, id TEXT, details TEXT NOT NULL, ended REAL NOT NULL, PRIMARY KEY(owner,id))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS shared_ski_day_readers(owner TEXT, session TEXT, reader TEXT, PRIMARY KEY(owner,session,reader))");
    this.sql.exec("CREATE INDEX IF NOT EXISTS shared_ski_day_readers_id ON shared_ski_day_readers(reader)");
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

  listFor(id) {
    return this.rows(`SELECT s.id,s.resort,s.name,p.name AS host,m.accepted,s.owner
      FROM buddy_sessions s JOIN profiles p ON p.id=s.owner
      LEFT JOIN buddy_session_members m ON m.session=s.id AND m.id=?
      WHERE s.ended IS NULL AND s.started>? AND (s.owner=? OR m.id=?)
      ORDER BY s.started DESC`, id, now()-liveDuration, id, id)
      .filter(room => room.owner === id || this.areFriends(id, room.owner))
      .map(({id: room,resort,name,host,accepted,owner}) => ({
        id: room, resort, name, host, joined: owner === id || Boolean(accepted),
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

  join(id, {group, resort}) {
    if (!validID(group)) return 400;
    const session = this.active(group);
    if (!session || session.resort !== resort || !this.areFriends(id,session.owner)) return 403;
    const matched = this.rows("UPDATE buddy_session_members SET accepted=1 WHERE session=? AND id=? RETURNING id",group,id);
    return matched.length ? 200 : 403;
  }

  end(id, group) {
    if (!validID(group)) return 400;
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

  share(id, {summary, recipients}) {
    if (!summary || !validID(summary.id) || !this.allowedRecipients(id, recipients) ||
        !Number.isFinite(summary.startedAt) || !Number.isFinite(summary.endedAt) ||
        summary.startedAt > summary.endedAt || summary.endedAt > now()+300 ||
        typeof summary.resort !== "string" || summary.resort.length > 150 ||
        ![summary.mi, summary.ft, summary.top, summary.sec, summary.runs].every(value =>
          Number.isFinite(value) && value >= 0 && value < 1e8)) return 400;
    const {startedAt,endedAt,resort,mi,ft,top,sec,runs} = summary;
    const proposedRoom = validID(summary.buddySession) ? summary.buddySession.toLowerCase() : null;
    const buddySession = proposedRoom && this.rows(`SELECT 1 FROM buddy_sessions s
      LEFT JOIN buddy_session_members m ON m.session=s.id AND m.id=? AND m.accepted=1
      WHERE s.id=? AND (s.owner=? OR m.id IS NOT NULL)`,id,proposedRoom,id).length ? proposedRoom : null;
    const details = JSON.stringify({id:summary.id,startedAt,endedAt,resort,mi,ft,top,sec,runs,buddySession});
    this.storage.transactionSync(() => {
      this.sql.exec("INSERT OR REPLACE INTO shared_ski_days VALUES (?,?,?,?)",id,summary.id,details,endedAt);
      for (const reader of recipients) this.sql.exec("INSERT OR IGNORE INTO shared_ski_day_readers VALUES (?,?,?)",id,summary.id,reader);
    });
    return 200;
  }

  sharedWith(id) {
    return this.rows(`SELECT p.name,s.details,s.owner FROM shared_ski_day_readers a
      JOIN shared_ski_days s ON s.id=a.session AND s.owner=a.owner JOIN profiles p ON p.id=s.owner
      WHERE a.reader=? AND EXISTS(SELECT 1 FROM friends f WHERE (f.a=s.owner AND f.b=?) OR (f.a=? AND f.b=s.owner))
      ORDER BY s.ended DESC`,id,id,id).map(row => ({...JSON.parse(row.details),buddy:row.name,sender:row.owner}));
  }
}
