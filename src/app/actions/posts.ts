"use server";

import { and, eq, sql } from "drizzle-orm";
import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import type { JSONContent } from "@tiptap/core";
import { getDb, postTags, posts, tags } from "@/db";
import { requireUser } from "@/lib/dal";
import { isOwnPostImageUrl } from "@/lib/blob";
import { docToText, imagesOf, makeExcerpt, makeSlug, parseDoc, readingMinutes } from "@/lib/post-content";
import { cleanUpPostImages } from "@/lib/post-images";
import { isOwner, isTrusted } from "@/lib/moderation";
import { claim, LIMITS } from "@/lib/rate-limit";
import { parseTags } from "@/lib/tags";

export type PostFormState =
  | {
      errors?: Partial<Record<"title" | "content" | "tags", string[]>>;
      message?: string;
      saved?: boolean;
    }
  | undefined;

const postSchema = z.object({
  title: z.string({ error: "Give your post a title" }).trim().min(1, "Give your post a title").max(120, "Keep the title under 120 characters"),
  content: z.string().max(200_000, "This post is too long"),
  tags: z.string().max(300, "That's a lot of tags"),
  intent: z.enum(["save", "publish", "unpublish"]),
});

const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v : "");

/** Only same-site paths: "/feed" yes; "//evil.com", "https://...", "\evil" no (open-redirect guard). */
function safeNext(raw: string): string | null {
  if (!raw || raw.length > 300 || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return null;
  return raw;
}

function parseId(raw: string): number | undefined | "invalid" {
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : "invalid";
}

type Db = ReturnType<typeof getDb>;

/** Tag rows are shared and idempotent, so creating them outside the post's transaction is safe. */
async function upsertTags(db: Db, names: string[]): Promise<number[]> {
  if (names.length === 0) return [];
  const rows = await db
    .insert(tags)
    .values(names.map((name) => ({ name })))
    // DO NOTHING wouldn't return the rows that already exist; a no-op update does.
    .onConflictDoUpdate({ target: tags.name, set: { name: sql`excluded.name` } })
    .returning({ id: tags.id });
  return rows.map((r) => r.id);
}

/** Tag pages are cached per tag, so a change to a post must refresh every tag it had or has. */
function refreshCaches(slug: string, tagNames: string[], authorId: number) {
  updateTag(`post:${slug}`);
  // The author's profile lists their published posts.
  updateTag(`user:${authorId}`);
  for (const name of new Set(tagNames)) updateTag(`tag:${name}`);
  // Discover's first page and the popular-tag chips both depend on what's published.
  updateTag("discover");
  updateTag("tags");
}

export async function savePost(_prev: PostFormState, formData: FormData): Promise<PostFormState> {
  // Authorization starts here, never trusted from the client.
  const user = await requireUser();

  const id = parseId(str(formData.get("id")));
  if (id === "invalid") return { message: "That post doesn't exist." };

  const parsed = postSchema.safeParse({
    title: formData.get("title"),
    content: formData.get("content"),
    tags: str(formData.get("tags")),
    intent: formData.get("intent"),
  });
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors };
  const { title, content, intent } = parsed.data;
  // "Save draft, then take me where I was going" (from the unsaved-changes toast).
  const next = safeNext(str(formData.get("next")));

  const { tags: tagNames, error: tagError } = parseTags(parsed.data.tags);
  if (tagError) return { errors: { tags: [tagError] } };

  const doc = parseDoc(content);
  if (!doc) return { errors: { content: ["Something is off with the post body. Try reloading the editor."] } };
  // Images must be files this author uploaded here: no hotlinks, no tracking pixels.
  if (!imagesOf(doc).every((img) => isOwnPostImageUrl(img.src, user.id) && img.alt.length <= 300)) {
    return { errors: { content: ["Images have to be uploaded with the image button."] } };
  }

  const text = docToText(doc);
  if (intent === "publish" && !text) return { errors: { content: ["Write something before publishing."] } };

  const fields = { title, content: doc, excerpt: makeExcerpt(text), readingMinutes: readingMinutes(text) };
  const db = getDb();

  if (id === undefined) {
    const limits = (await isTrusted(user.id)) ? LIMITS.newPost.trusted : LIMITS.newPost.waiting;
    if (!(await claim(`post:user:${user.id}`, limits))) {
      return { message: "That's a lot of new posts. Take a breather and try again later (you can still edit the ones you have)." };
    }
    const tagIds = await upsertTags(db, tagNames);
    const slug = makeSlug(title);
    // One transaction: the post and its tag links land together or not at all.
    // The link rows find the new post by its (unique) slug, since its id doesn't exist yet.
    const newPostId = sql<number>`(select id from posts where slug = ${slug})`;
    let created: { id: number }[];
    try {
      [created] = await db.batch([
        db
          .insert(posts)
          .values({ ...fields, authorId: user.id, slug, publishedAt: intent === "publish" ? new Date() : null })
          .returning({ id: posts.id }),
        ...(tagIds.length ? [db.insert(postTags).values(tagIds.map((tagId) => ({ postId: newPostId, tagId })))] : []),
      ]);
    } catch {
      // A slug collision (same title + same 24-bit suffix) lands here and rolls everything back.
      return { message: "Couldn't save the post. Please try again." };
    }
    if (intent === "publish") refreshCaches(slug, tagNames, user.id);
    after(() => cleanUpPostImages(user.id, []));
    redirect(intent === "publish" ? `/p/${slug}` : (next ?? `/write/${created[0].id}`));
  }

  // Ownership check first: the tag statements below are keyed by post id only.
  const existing = await db.query.posts.findFirst({
    where: and(eq(posts.id, id), eq(posts.authorId, user.id)),
    columns: { id: true, slug: true, content: true },
    with: { postTags: { with: { tag: { columns: { name: true } } } } },
  });
  if (!existing) return { message: "That post doesn't exist." };
  const tagIds = await upsertTags(db, tagNames);

  try {
    await db.batch([
      db
        .update(posts)
        .set({
          ...fields,
          updatedAt: new Date(),
          // coalesce keeps the original publish date when re-publishing an already published post.
          ...(intent === "publish" ? { publishedAt: sql`coalesce(${posts.publishedAt}, now())` } : {}),
          ...(intent === "unpublish" ? { publishedAt: null } : {}),
        })
        .where(and(eq(posts.id, id), eq(posts.authorId, user.id))),
      db.delete(postTags).where(eq(postTags.postId, id)),
      ...(tagIds.length ? [db.insert(postTags).values(tagIds.map((tagId) => ({ postId: id, tagId })))] : []),
    ]);
  } catch {
    return { message: "Couldn't save the post. Please try again." };
  }

  refreshCaches(existing.slug, [...existing.postTags.map((l) => l.tag.name), ...tagNames], user.id);
  // Images that were in the old version but not the new one: delete the files (after the
  // response, so saving stays fast). deleteUnusedPostImages keeps any still used elsewhere.
  const kept = new Set(imagesOf(doc).map((i) => i.src));
  const removed = imagesOf(existing.content as JSONContent).map((i) => i.src).filter((src) => !kept.has(src));
  after(() => cleanUpPostImages(user.id, removed));
  if (intent === "publish") redirect(`/p/${existing.slug}`);
  if (next) redirect(next);
  return { saved: true, message: intent === "unpublish" ? "Moved back to drafts." : "Saved." };
}

export async function deletePost(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = parseId(str(formData.get("id")));
  if (typeof id !== "number") return;

  const db = getDb();
  const existing = await db.query.posts.findFirst({
    where: and(eq(posts.id, id), eq(posts.authorId, user.id)),
    columns: { slug: true, content: true },
    with: { postTags: { with: { tag: { columns: { name: true } } } } },
  });

  if (existing) {
    await db.delete(posts).where(and(eq(posts.id, id), eq(posts.authorId, user.id)));
    refreshCaches(existing.slug, existing.postTags.map((l) => l.tag.name), user.id);
    const images = imagesOf(existing.content as JSONContent).map((i) => i.src);
    after(() => cleanUpPostImages(user.id, images));
  }
  redirect("/me/posts");
}

/** Owner only: take any post off the site, or bring it back. Nothing is deleted. */
export async function setPostHidden(formData: FormData): Promise<void> {
  if (!isOwner(await requireUser())) return;
  const id = parseId(str(formData.get("id")));
  if (typeof id !== "number") return;
  const hide = formData.get("hide") === "1";

  const db = getDb();
  const [changed] = await db
    .update(posts)
    .set({ hiddenAt: hide ? new Date() : null })
    .where(eq(posts.id, id))
    .returning({ slug: posts.slug, authorId: posts.authorId });
  if (!changed) return;
  const links = await db.query.postTags.findMany({ where: eq(postTags.postId, id), with: { tag: { columns: { name: true } } } });
  refreshCaches(changed.slug, links.map((l) => l.tag.name), changed.authorId);
  redirect("/review");
}
