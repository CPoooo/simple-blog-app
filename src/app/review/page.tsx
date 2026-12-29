import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { FollowButton } from "@/components/follow-button";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/dal";
import { isOwner, listWaiting } from "@/lib/moderation";

export const metadata: Metadata = { title: "New writers" };

const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Owner only: posts by people who aren't on the shared pages yet. Following one lets them in. */
export default function ReviewPage() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-12">
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <Waiting />
      </Suspense>
    </main>
  );
}

async function Waiting() {
  // Not the owner? Then this page doesn't exist.
  if (!isOwner(await requireUser())) notFound();
  const waiting = await listWaiting();

  return (
    <>
      <h1 className="text-center text-4xl font-semibold sm:text-left">New writers</h1>
      <p className="mt-2 text-center text-muted-foreground sm:text-left">
        Follow someone to let their posts and comments onto the site. Ignore them and nobody sees a thing.
      </p>
      {waiting.length === 0 ? (
        <p className="mt-8 rounded-xl border border-dashed p-8 text-center text-muted-foreground">Nobody&apos;s waiting.</p>
      ) : (
        <ul className="mt-8 divide-y border-y">
          {waiting.map((p) => (
            <li key={p.slug} className="flex items-start gap-4 py-5">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-muted-foreground">
                  <Link href={`/u/${p.username}`} className="font-medium text-foreground hover:underline">
                    @{p.username}
                  </Link>{" "}
                  · {when.format(new Date(p.publishedMs))}
                </p>
                <h2 className="mt-1 text-xl leading-snug font-semibold break-words">
                  <Link href={`/p/${p.slug}`} className="hover:underline">
                    {p.title}
                  </Link>
                </h2>
                {p.excerpt && <p className="mt-1 line-clamp-2 text-sm break-words text-muted-foreground">{p.excerpt}</p>}
              </div>
              <FollowButton userId={p.authorId} username={p.username} initial={{ following: false, followers: 0 }} signedIn size="sm" />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
