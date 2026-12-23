import "server-only";
import { headers } from "next/headers";
import { and, count, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { authAttempts, getDb } from "@/db";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
/** Rows older than this are swept, so no window can be longer. */
const DAY = 24 * HOUR;

type Limit = { max: number; windowMs: number };

/** What one account may do. People who aren't trusted yet (see moderation.ts) get less room. */
export const LIMITS = {
  register: [{ max: 5, windowMs: HOUR }, { max: 10, windowMs: DAY }],
  newPost: {
    trusted: [{ max: 20, windowMs: HOUR }, { max: 50, windowMs: DAY }],
    waiting: [{ max: 3, windowMs: HOUR }, { max: 5, windowMs: DAY }],
  },
  comment: {
    trusted: [{ max: 20, windowMs: 10 * MINUTE }, { max: 200, windowMs: DAY }],
    waiting: [{ max: 5, windowMs: 10 * MINUTE }, { max: 20, windowMs: DAY }],
  },
  upload: [{ max: 40, windowMs: HOUR }, { max: 100, windowMs: DAY }],
} satisfies Record<string, Limit[] | Record<"trusted" | "waiting", Limit[]>>;

/** Best-effort client IP. Behind Vercel, x-forwarded-for's first entry is the real client. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

/** True if `key` has `max` or more attempts inside the window. */
export async function isLimited(key: string, max: number, windowMs: number): Promise<boolean> {
  const since = new Date(Date.now() - windowMs);
  const [row] = await getDb()
    .select({ n: count() })
    .from(authAttempts)
    .where(and(eq(authAttempts.key, key), gt(authAttempts.createdAt, since)));
  return (row?.n ?? 0) >= max;
}

/** Opportunistic cleanup keeps the table tiny without a cron job. */
const sweep = () => getDb().delete(authAttempts).where(lt(authAttempts.createdAt, new Date(Date.now() - DAY)));

export async function recordAttempt(...keys: string[]) {
  await getDb().insert(authAttempts).values(keys.map((key) => ({ key })));
  await sweep();
}

/**
 * Count and record in one step: true if this attempt fits under every limit, and it's
 * now used up. The lock makes parallel requests for the same key queue, so firing fifty
 * at once can't slip past a limit of five.
 */
export async function claim(key: string, limits: Limit[]): Promise<boolean> {
  const db = getDb();
  const room = limits.map(
    ({ max, windowMs }) =>
      sql`(select count(*) from ${authAttempts} where key = ${key} and created_at > now() - ${windowMs / 1000} * interval '1 second') < ${max}`,
  );
  const [, claimed] = await db.batch([
    db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`),
    db.execute(sql`insert into ${authAttempts} (key) select ${key} where ${sql.join(room, sql` and `)} returning id`),
  ]);
  if (claimed.rows.length === 0) return false;
  await sweep();
  return true;
}

export async function clearAttempts(...keys: string[]) {
  await getDb().delete(authAttempts).where(inArray(authAttempts.key, keys));
}
