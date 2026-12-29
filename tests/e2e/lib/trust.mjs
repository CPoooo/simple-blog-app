// New accounts are kept off the shared pages until the site's owner follows them
// (src/lib/moderation.ts). Suites that check those pages approve their throwaway users here.
const OWNER = "cpool";

export async function trust(sql, ...emails) {
  const rows = await sql.query(
    `insert into follows (follower_id, following_id)
     select o.id, u.id from users o, users u where o.username = $1 and u.email = any($2)
     on conflict do nothing returning following_id`,
    [OWNER, emails],
  );
  if (rows.length !== emails.length) throw new Error(`could not approve ${emails.join(", ")}: does @${OWNER} exist in this database?`);
}
