import { setPostHidden } from "@/app/actions/posts";
import { Button } from "@/components/ui/button";

/** Owner only (the action checks again). Hiding is reversible from /review, so it doesn't ask twice. */
export function HidePostButton({ id, hide }: { id: number; hide: boolean }) {
  return (
    <form action={setPostHidden}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="hide" value={hide ? "1" : "0"} />
      <Button type="submit" variant="outline" size="sm" className="w-full">
        {hide ? "Hide post" : "Show again"}
      </Button>
    </form>
  );
}
