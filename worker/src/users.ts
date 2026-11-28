// The users table: a row is made on a user's first visit with a verified email, and its email
// is refreshed on later visits.

import { isoSeconds } from "./helper";
import type { Identity } from "./token";

export type User = {
  id: string;
  email: string;
  createdAt: string;
};

type UserRow = { id: string; email: string; created_at: string };

function findBySubject(
  db: D1Database,
  subject: string,
): Promise<UserRow | null> {
  return db
    .prepare("SELECT id, email, created_at FROM users WHERE auth_subject = ?1")
    .bind(subject)
    .first<UserRow>();
}

function toUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    createdAt: row.created_at,
  };
}

export type SyncResult =
  | {
      user: User;
    }
  | { error: "email_in_use" };

export async function syncUser(
  db: D1Database,
  identity: Identity,
  now = new Date(),
): Promise<SyncResult> {
  let row = await findBySubject(db, identity.subject);

  if (!row) {
    // DO NOTHING covers two first visits racing each other: the second reads the first's row.
    await db
      .prepare(
        "INSERT INTO users (id, auth_subject, email, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT DO NOTHING",
      )
      .bind(
        crypto.randomUUID(),
        identity.subject,
        identity.email,
        isoSeconds(now),
      )
      .run();
    row = await findBySubject(db, identity.subject);
    // Still none: another user has this email. A Firebase account deleted and made again with
    // the same email gets a new uid, for one.
    if (!row) return { error: "email_in_use" };
    return { user: toUser(row) };
  }

  if (row.email !== identity.email) {
    try {
      await db
        .prepare("UPDATE users SET email = ?1 WHERE id = ?2")
        .bind(identity.email, row.id)
        .run();
      row = { ...row, email: identity.email };
    } catch (err) {
      // The new email belongs to another user. Keep the old one rather than fail the visit.
      if (!String(err).includes("UNIQUE")) throw err;
    }
  }
  return { user: toUser(row) };
}
