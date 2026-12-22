import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { and, desc, exists, ilike, or, eq } from "drizzle-orm";
import { getDb, postTags, posts, tags, users } from "@/db";
import { isListed, TRUST_TAG, trustedAuthor } from "@/lib/moderation";

/** Treat the query as literal text: %, _ and \ are wildcards/escapes in LIKE patterns. */
const pattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export async function searchPosts(q: string) {
  "use cache";
  cacheTag("discover");
  cacheLife("minutes");

  const db = getDb();
  const p = pattern(q);
  const tagMatch = db
    .select({ one: postTags.postId })
    .from(postTags)
    .innerJoin(tags, eq(tags.id, postTags.tagId))
    .where(and(eq(postTags.postId, posts.id), ilike(tags.name, p)));

  const rows = await db.query.posts.findMany({
    where: and(isListed(), or(ilike(posts.title, p), ilike(posts.excerpt, p), exists(tagMatch))),
    orderBy: desc(posts.publishedAt),
    limit: 20,
    columns: { id: true, slug: true, title: true, excerpt: true, readingMinutes: true, publishedAt: true },
    with: { author: { columns: { username: true } }, postTags: { with: { tag: { columns: { name: true } } } } },
  });
  return rows.map(({ postTags: links, ...r }) => ({ ...r, tags: links.map((l) => l.tag.name).sort() }));
}

/** Trusted people by name or bio. Anyone else has to be looked up by their exact username. */
export async function searchPeople(q: string) {
  "use cache";
  cacheTag(TRUST_TAG);
  cacheLife("minutes");

  const p = pattern(q);
  const people = await getDb()
    .select({ id: users.id, username: users.username, bio: users.bio, avatarUrl: users.avatarUrl })
    .from(users)
    .where(or(eq(users.username, q.toLowerCase().replace(/^@/, "")), and(trustedAuthor(users.id), or(ilike(users.username, p), ilike(users.bio, p)))))
    .orderBy(users.username)
    .limit(8);
  // New name, bio, or photo should show up here too.
  if (people.length) cacheTag(...people.map((u) => `user:${u.id}`));
  return people;
}
