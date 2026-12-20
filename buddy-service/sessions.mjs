const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const validID = value => typeof value === "string" && uuid.test(value);
const now = () => Date.now() / 1000;
const liveDuration = 16 * 3600;
const locationAge = 90;
const resortPresenceAge = 90;
const inviteCooldown = 60;
const inviteLifetime = 60 * 60;

export class BuddySessions {
  constructor(storage) {
    this.storage = storage;
    this.sql = storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS buddy_sessions(id TEXT PRIMARY KEY, owner TEXT NOT NULL, resort TEXT NOT NULL, name TEXT NOT NULL, started REAL NOT NULL, ended REAL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS buddy_session_members(session TEXT, id TEXT, accepted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(session,id))");
    if (!this.rows("PRAGMA table_info(buddy_sessions)").some(column => column.name === "direction_aware")) {
      this.sql.exec("ALTER TABLE buddy_sessions ADD COLUMN direction_aware INTEGER NOT NULL DEFAULT 0");
    }
    this.sql.exec("CREATE TABLE IF NOT EXISTS resort_presence(id TEXT PRIMARY KEY, resort TEXT NOT NULL, time REAL NOT NULL)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS buddy_session_members_id ON buddy_session_members(id)");
    if (!this.rows("PRAGMA table_info(buddy_session_members)").some(column => column.name === "inviter")) {
      this.storage.transactionSync(() => {
        this.sql.exec("ALTER TABLE buddy_session_members ADD COLUMN inviter TEXT");
        this.sql.exec(`INSERT OR IGNORE INTO buddy_session_members (session,id,accepted)
          SELECT id,owner,1 FROM buddy_sessions WHERE ended IS NULL`);
        this.sql.exec(`UPDATE buddy_session_members SET inviter=(
          SELECT owner FROM buddy_sessions WHERE id=buddy_session_members.session
        ) WHERE accepted=0`);
      });
    }
    if (!this.rows("PRAGMA table_info(buddy_session_members)").some(column => column.name === "invited_at")) {
      this.storage.transactionSync(() => {
        this.sql.exec("ALTER TABLE buddy_session_members ADD COLUMN invited_at REAL");
        this.sql.exec(`UPDATE buddy_session_members SET invited_at=(
          SELECT started FROM buddy_sessions WHERE id=buddy_session_members.session
        ) WHERE accepted=0`);
      });
    }
    this.sql.exec("CREATE INDEX IF NOT EXISTS buddy_session_pending_expiry ON buddy_session_members(invited_at) WHERE accepted=0");
  }

  rows(query, ...args) { return this.sql.exec(query, ...args).toArray(); }

  // Pending session memberships are invitations, not permanent friendships.
  // Accepted session members and the friends table must never be touched here.
  expireInvites(timestamp = now()) {
    this.sql.exec("DELETE FROM buddy_session_members WHERE accepted=0 AND (invited_at IS NULL OR invited_at<=?)",
      timestamp - inviteLifetime);
  }

  areFriends(a, b) {
    return this.rows("SELECT 1 FROM friends WHERE a=? AND b=?", ...[a, b].sort()).length > 0;
  }

  active(room) {
    return this.rows("SELECT * FROM buddy_sessions WHERE id=? AND started>? AND ended IS NULL", room, now()-liveDuration)[0];
  }

  canJoin(id, room) {
    return Boolean(this.active(room) && this.rows(
      "SELECT 1 FROM buddy_session_members WHERE session=? AND id=? AND accepted=1", room, id
    ).length);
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
    this.expireInvites();
    return this.rows(`SELECT s.id,s.resort,s.name,m.accepted,m.inviter,m.invited_at AS invitedAt,s.owner,
        COALESCE(i.name,p.name) AS inviterName
      FROM buddy_sessions s
      JOIN buddy_session_members m ON m.session=s.id AND m.id=?
      JOIN profiles p ON p.id=s.owner
      LEFT JOIN profiles i ON i.id=m.inviter
      WHERE s.ended IS NULL AND s.started>? ORDER BY s.started DESC`, id, now()-liveDuration)
      .filter(room => room.accepted || this.areFriends(id, room.inviter))
      .map(({id: room,resort,name,inviter,inviterName,invitedAt,accepted,owner}) => ({
        id: room, resort, name, inviter: inviterName, inviterID: inviter, host: inviterName, invitedAt, owner, mine: owner === id,
        participants: this.rows(`SELECT m.id,p.name,m.accepted,m.invited_at AS invitedAt,
            s.status AS safety,s.incident,s.found_by AS foundBy,a.image AS avatar,
            EXISTS(SELECT 1 FROM resort_presence r WHERE r.id=m.id AND r.resort=? AND r.time>?) AS atResort
          FROM buddy_session_members m JOIN profiles p ON p.id=m.id
          LEFT JOIN ski_safety s ON s.id=m.id AND s.host=m.session
          LEFT JOIN profile_avatars a ON a.id=m.id AND m.accepted=1
          WHERE m.session=? AND (? OR m.id=?) ORDER BY p.name`, resort, now()-resortPresenceAge, room, accepted, id)
          .map(person => ({id: person.id, name: person.name, joined: Boolean(person.accepted), invitedAt: person.invitedAt,
            atResort: Boolean(person.atResort), safety: person.safety||"ok", incident: person.incident,
            foundBy: person.foundBy, avatar: person.avatar})),
        joined: Boolean(accepted),
        sharing: this.rows(`SELECT p.id,p.name FROM active_groups a JOIN locations l ON l.id=a.id
          JOIN profiles p ON p.id=a.id WHERE a.host=? AND l.time>? ORDER BY p.name`,room,now()-locationAge)
          .filter(person => this.canJoin(person.id,room)).map(person => person.name),
      }));
  }

  // A new session or explicit acceptance replaces the caller's other live
  // memberships. Resolve on the server, including stale legacy memberships.
  joinedRooms(id, except) {
    return this.rows(`SELECT s.id FROM buddy_sessions s
      JOIN buddy_session_members m ON m.session=s.id
      WHERE m.id=? AND m.accepted=1 AND s.id<>? AND s.ended IS NULL AND s.started>?`,
      id,except,now()-liveDuration).map(room=>room.id);
  }

  leaveOtherRooms(id, room) {
    for (const other of this.joinedRooms(id,room)) this.leave(id,other);
  }

  start(id, {group, resort, name, recipients, directionAware}) {
    if (!validID(group) || typeof resort !== "string" || !resort || resort.length > 150 ||
        typeof name !== "string" || !name || name.length > 150 || !this.allowedRecipients(id, recipients)) return 400;
    return this.storage.transactionSync(() => {
      const current = this.rows("SELECT owner FROM buddy_sessions WHERE id=?",group)[0];
      if (current) return current.owner === id && this.canJoin(id, group) ? 200 : 409;
      this.sql.exec("INSERT INTO buddy_sessions (id,owner,resort,name,started,ended,direction_aware) VALUES (?,?,?,?,?,NULL,?)",
        group,id,resort,name,now(),directionAware === true ? 1 : 0);
      this.sql.exec("INSERT INTO buddy_session_members (session,id,accepted) VALUES (?,?,1)",group,id);
      for (const recipient of recipients) this.addInvite(group, recipient, id);
      // Starting a new room is an explicit request; leave other rooms without
      // ending their remaining members' sessions or carrying an old GPS fix.
      this.leaveOtherRooms(id,group);
      return 200;
    });
  }

  addInvite(group, recipient, inviter, timestamp=now()) {
    this.sql.exec(`INSERT INTO buddy_session_members (session,id,inviter,invited_at) VALUES (?,?,?,?)
      ON CONFLICT(session,id) DO UPDATE SET inviter=excluded.inviter,invited_at=excluded.invited_at
      WHERE accepted=0 AND (invited_at IS NULL OR invited_at<=?)`,
      group,recipient,inviter,timestamp,timestamp-inviteCooldown);
  }

  invite(id, {group, recipients}) {
    if (!validID(group) || !this.allowedRecipients(id, recipients)) return 400;
    if (!this.canJoin(id, group)) return 403;
    return this.storage.transactionSync(() => {
      this.expireInvites();
      const existing = new Set(this.rows("SELECT id FROM buddy_session_members WHERE session=?", group).map(person => person.id));
      const added = recipients.filter(person => !existing.has(person));
      if (existing.size + added.length > 51) return 400;
      const timestamp = now();
      for (const recipient of recipients) this.addInvite(group, recipient, id, timestamp);
      return 200;
    });
  }

  remove(id, {group, id: recipient}) {
    if (!validID(group) || !validID(recipient)) return 400;
    if (recipient !== id) return 403;
    return this.end(id, group);
  }

  join(id, {group, resort, previousGroup, directionAware}) {
    if (!validID(group) || (previousGroup != null && !validID(previousGroup))) return 400;
    return this.storage.transactionSync(() => {
      this.expireInvites();
      const session = this.active(group);
      const member = this.rows("SELECT accepted,inviter FROM buddy_session_members WHERE session=? AND id=?",group,id)[0];
      if (!session || session.resort !== resort || !member ||
          (!member.accepted && !this.areFriends(id,member.inviter))) return 403;
      // Resolve the recipient's current membership on the server, not just from
      // the device's cached previousGroup. All membership changes are atomic.
      const prior = this.rows(`SELECT s.* FROM buddy_sessions s
        JOIN buddy_session_members m ON m.session=s.id
        WHERE m.id=? AND m.accepted=1 AND s.id<>? AND s.ended IS NULL AND s.started>?
        ORDER BY (s.id=?) DESC, s.started DESC LIMIT 1`, id,group,now()-liveDuration,previousGroup ?? "")[0];
      const accepted = this.rows("SELECT id FROM buddy_session_members WHERE session=? AND accepted=1",group);

      // A solo inviter creates a temporary room when sending their first invite.
      // If the recipient already has a session at the same resort, accepting
      // brings that inviter into the existing room rather than moving the recipient.
      // Never merge two populated groups, nor move anyone across resort areas.
      // Only redirect if both installed clients understand the resolved room;
      // older TestFlight versions cannot follow a server-side room replacement.
      if (directionAware === true && session.direction_aware === 1 &&
          !member.accepted && prior?.resort === session.resort &&
          accepted.length === 1 && accepted[0].id === member.inviter &&
          !this.canJoin(member.inviter,prior.id)) {
        const inviter = member.inviter;
        const pending = this.rows(`SELECT id,inviter,invited_at FROM buddy_session_members
          WHERE session=? AND accepted=0 AND id<>? AND inviter=?`,group,id,inviter)
          .filter(person => this.areFriends(inviter,person.id));
        const existing = new Set(this.rows("SELECT id FROM buddy_session_members WHERE session=?",prior.id).map(person=>person.id));
        for (const person of [inviter,...pending.map(person=>person.id)]) existing.add(person);
        if (existing.size > 51) return 409;
        this.sql.exec(`INSERT INTO buddy_session_members (session,id,accepted) VALUES (?,?,1)
          ON CONFLICT(session,id) DO UPDATE SET accepted=1`,prior.id,inviter);
        // Keep the sender's other unanswered invitations, but do not accept
        // them on anyone's behalf or expose the sender's old GPS fix.
        for (const person of pending) this.addInvite(prior.id,person.id,inviter,person.invited_at ?? now());
        this.leaveOtherRooms(inviter,prior.id);
        this.leaveOtherRooms(id,prior.id);
        return 200;
      }

      this.sql.exec("UPDATE buddy_session_members SET accepted=1 WHERE session=? AND id=?",group,id);
      this.leaveOtherRooms(id,group);
      return 200;
    });
  }

  // Removing a friendship also removes that buddy from only the shared rooms.
  // The caller and unrelated members remain, and personal ski recordings are unaffected.
  removeFriend(id, recipient) {
    const shared = this.rows(`SELECT s.id FROM buddy_sessions s
      JOIN buddy_session_members a ON a.session=s.id AND a.id=? AND a.accepted=1
      JOIN buddy_session_members b ON b.session=s.id AND b.id=?
      WHERE s.ended IS NULL AND s.started>?`,id,recipient,now()-liveDuration);
    for (const room of shared) this.leave(recipient,room.id);
    // Cancel pending invitations in either direction, without touching other buddies.
    this.sql.exec(`DELETE FROM buddy_session_members WHERE accepted=0 AND
      ((id=? AND inviter=?) OR (id=? AND inviter=?))`,id,recipient,recipient,id);
  }

  end(id, group) {
    if (!validID(group)) return 400;
    this.storage.transactionSync(() => this.leave(id, group));
    return 200;
  }

  leave(id, group) {
    if (!this.active(group)) return;
    this.sql.exec("DELETE FROM buddy_session_members WHERE session=? AND id=?", group, id);
    if (this.rows("SELECT 1 FROM active_groups WHERE host=? AND id=?", group, id).length) {
      this.sql.exec("DELETE FROM locations WHERE id=?", id);
      this.sql.exec("DELETE FROM location_metrics WHERE id=?", id);
      this.sql.exec("DELETE FROM active_groups WHERE host=? AND id=?", group, id);
    }
    this.sql.exec("UPDATE ski_safety SET host=NULL WHERE host=? AND id=?",group,id);
    if (!this.rows("SELECT 1 FROM buddy_session_members WHERE session=? AND accepted=1 LIMIT 1",group).length) {
      this.sql.exec("UPDATE buddy_sessions SET ended=? WHERE id=?",now(),group);
    }
  }

  allowedRecipients(id, recipients) {
    return Array.isArray(recipients) && recipients.length > 0 && recipients.length <= 50 &&
      new Set(recipients).size === recipients.length && recipients.every(person => validID(person) && this.areFriends(id,person));
  }

}
