import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DeletePostButton } from "@/components/editor/delete-post-button";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/dal";
import { isHidden, isTrusted } from "@/lib/moderation";
import { listOwnPosts } from "@/lib/posts";

export const metadata: Metadata = { title: "My posts" };

export default function MyPostsPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">
      <div className="mb-8 flex flex-col items-center gap-4 sm:flex-row sm:justify-between">
        <h1 className="text-3xl font-semibold">My posts</h1>
        <Link href="/write" className={buttonVariants()}>
          New post
        </Link>
      </div>
      <Suspense fallback={<Skeleton className="h-40 w-full" />}>
        <PostList />
      </Suspense>
    </main>
  );
}

async function PostList() {
  const user = await requireUser();
  const [mine, trusted] = await Promise.all([listOwnPosts(user.id), isTrusted(user.id)]);

  if (mine.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
        Nothing here yet. Your first post is one click away.
      </p>
    );
  }

  return (
    <>
      {!trusted && <WaitingNote />}
      <ul className="divide-y rounded-lg border">
        {mine.map((post) => (
          <li key={post.id} className="flex flex-col items-center gap-3 p-4 text-center sm:flex-row sm:items-start sm:justify-between sm:gap-4 sm:text-left">
            <div className="max-w-full min-w-0">
              <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <Link
                  href={post.publishedAt && !isHidden(post.slug) ? `/p/${post.slug}` : `/write/${post.id}`}
                  className="max-w-full truncate font-medium hover:underline"
                >
                  {post.title}
                </Link>
                <Badge variant={post.publishedAt && !isHidden(post.slug) ? "default" : "secondary"}>
                  {!post.publishedAt ? "Draft" : isHidden(post.slug) ? "Hidden" : "Published"}
                </Badge>
              </div>
              {post.excerpt && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{post.excerpt}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Link href={`/write/${post.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                Edit
              </Link>
              <DeletePostButton id={post.id} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Shown until the owner approves this writer, so nobody wonders where their post went. */
function WaitingNote() {
  return (
    <p className="mb-6 rounded-lg bg-primary/10 px-4 py-3 text-center text-sm leading-6 sm:text-left">
      I check new writers by hand (robots, sorry). Until I get to you, your posts work from their own link and your profile, but
      they won&apos;t show up on Discover, tags, or search.
    </p>
  );
}
