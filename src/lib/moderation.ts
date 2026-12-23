// No "server-only": plain constants and SQL fragments, like oauth-accounts.ts.
import { desc, isNotNull, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { getDb, posts } from "@/db";

/**
 * Who gets seen. One rule for the whole site:
 *
 *   Anyone can join and write. Their posts and comments reach the shared pages (front
 *   page, Discover, tags, search, RSS, sitemap, Surprise me) only once they're trusted.
 *
 * Trusted = named below, or followed by the owner. So approving a new writer is pressing
 * Follow while signed in as the owner, and unfollowing takes it back. /review lists who's waiting.
 *
 * Separately, the owner can hide any single post (posts.hidden_at) from its page or /review.
 */
export const OWNER = "cpool";

/** The owner plus the sample writers from scripts/seed.ts. */
const CHOSEN = [OWNER, "rustacean_rae", "vim_victor", "ultra_ula", "dugout_dan", "mindful_mo"];

export const isOwner = (user: { username: string } | null) => user?.username === OWNER;

/**
 * Trust hangs on these usernames, so a stranger must never be able to pick one up. The
 * unique index covers names in use; this covers one whose account was deleted. Only on
 * Vercel, so a fresh local database can still register the owner.
 */
export const isReservedName = (username: string) => Boolean(process.env.VERCEL) && CHOSEN.includes(username);

/** Cached pages that depend on who is trusted carry this tag. */
export const TRUST_TAG = "trust";

const list = (values: string[]) => sql.join(values.map((v) => sql`${v}`), sql`, `);

/** SQL: is this user id trusted? */
export const trustedAuthor = (userId: SQLWrapper): SQL<boolean> => sql<boolean>`${userId} in (
  select id from users where username in (${list(CHOSEN)})
  union
  select f.following_id from follows f join users o on o.id = f.follower_id where o.username = ${OWNER}
)`;

type PostColumns = { authorId: SQLWrapper; publishedAt: SQLWrapper; hiddenAt: SQLWrapper };

/** For hand-written queries that alias posts as p. */
export const P: PostColumns = { authorId: sql`p.author_id`, publishedAt: sql`p.published_at`, hiddenAt: sql`p.hidden_at` };

/** SQL: published and not hidden, so its own URL works. */
export const isLive = (p: PostColumns = posts): SQL<boolean> =>
  sql<boolean>`(${p.publishedAt} is not null and ${p.hiddenAt} is null)`;

/** SQL: live and by a trusted author, so it may appear on shared pages. */
export const isListed = (p: PostColumns = posts): SQL<boolean> => sql<boolean>`(${isLive(p)} and ${trustedAuthor(p.authorId)})`;

/** Per-viewer, never cached: has this account been approved yet? */
export async function isTrusted(userId: number): Promise<boolean> {
  const result = await getDb().execute(sql`select ${trustedAuthor(sql`${userId}::int`)} as ok`);
  return Boolean((result.rows[0] as { ok: boolean } | undefined)?.ok);
}

export type WaitingPost = { id: number; slug: string; title: string; excerpt: string; publishedMs: number; authorId: number; username: string };

/** Newest posts by people who aren't trusted yet, for the owner's review page. */
export async function listWaiting(limit = 50): Promise<WaitingPost[]> {
  const result = await getDb().execute(sql`
    select p.id, p.slug, p.title, p.excerpt, p.author_id as "authorId", u.username,
           (extract(epoch from p.published_at) * 1000)::float8 as "publishedMs"
      from posts p
      join users u on u.id = p.author_id
     where ${isLive(P)} and not ${trustedAuthor(P.authorId)}
     order by p.published_at desc
     limit ${limit}
  `);
  return result.rows as unknown as WaitingPost[];
}

/** Everything the owner has hidden, newest first, so it can be brought back. */
export async function listHidden(limit = 50) {
  return getDb().query.posts.findMany({
    where: isNotNull(posts.hiddenAt),
    orderBy: desc(posts.hiddenAt),
    limit,
    columns: { id: true, title: true },
    with: { author: { columns: { username: true } } },
  });
}
