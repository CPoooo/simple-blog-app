// New accounts stay off the shared pages until the owner follows them; hidden posts are
// gone for everyone; sign-up, posting, and commenting limits hold even in parallel.
import { neon } from "@neondatabase/serverless";
import { readFileSync } from "node:fs";
import { SignJWT } from "jose";

const BASE = "http://localhost:3123";
const OWNER = "cpool";
const sql = neon(process.env.DATABASE_URL);
const stamp = Date.now().toString(36);
const TAG = `mod-${stamp}`;
const N = { username: `mn_${stamp}`, email: `mn_${stamp}@example.com`, password: "correct-horse-1" };
const TITLE = `Buy my vacuum ${stamp}`;

const manifest = JSON.parse(readFileSync("./.next/server/server-reference-manifest.json", "utf8"));
const actionId = (name) => Object.entries(manifest.node).find(([, v]) => JSON.stringify(v).includes(`"exportedName":"${name}"`))?.[0];

const flat = (s) => s.replaceAll("<!-- -->", "");
const decode = (s) => s.replaceAll("&amp;", "&").replaceAll("&quot;", '"').replaceAll("&#x27;", "'");
function fieldsOf(html, marker) {
  const form = html.split("<form").slice(1).map((f) => f.split("</form>")[0]).find((f) => f.includes(marker));
  if (!form) throw new Error(`no form containing ${marker}`);
  const fields = {};
  for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    const name = m[0].match(/name="([^"]*)"/)?.[1];
    if (name?.startsWith("$ACTION")) fields[decode(name)] = decode(m[0].match(/value="([^"]*)"/)?.[1] ?? "");
  }
  return fields;
}
const get = async (path, cookie = "") => flat(await (await fetch(BASE + path, { headers: { cookie } })).text());
async function post(path, fields, values, cookie = "", headers = {}) {
  const body = new FormData();
  for (const [k, v] of Object.entries({ ...fields, ...values })) body.append(k, v);
  const res = await fetch(BASE + path, { method: "POST", body, redirect: "manual", headers: { cookie, ...headers } });
  return { status: res.status, location: res.headers.get("location"), setCookie: res.headers.get("set-cookie") ?? "", html: flat(await res.text()) };
}
const submit = async (path, marker, values, cookie = "", headers = {}) => post(path, fieldsOf(await get(path, cookie), marker), values, cookie, headers);
async function action(name, args, cookie) {
  const res = await fetch(BASE + "/discover", {
    method: "POST", redirect: "manual",
    headers: { "Next-Action": actionId(name), "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component", cookie },
    body: JSON.stringify(args),
  });
  return res.text();
}
const doc = (...content) => JSON.stringify({ type: "doc", content });
const para = (text, marks) => ({ type: "paragraph", content: [{ type: "text", text, ...(marks ? { marks } : {}) }] });
const NOT_FOUND = /<meta name="robots" content="noindex"/;

let failed = 0;
const check = (label, ok, extra = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${label}${extra ? "  -> " + extra : ""}`); };
let madeOwner = false;
const fakeIp = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;

try {
  if (!(await sql.query("select id from users where username = $1", [OWNER])).length) {
    await sql.query("insert into users (email, username) values ($1, $2)", [`owner_${stamp}@example.com`, OWNER]);
    madeOwner = true;
  }
  const [owner] = await sql.query("select id, token_version from users where username = $1", [OWNER]);
  const token = await new SignJWT({ v: owner.token_version }).setProtectedHeader({ alg: "HS256" }).setSubject(String(owner.id))
    .setIssuedAt().setExpirationTime("5m").sign(new TextEncoder().encode(process.env.JWT_SECRET));
  const co = `session=${token}`;

  // ---------- a stranger signs up and posts ----------
  const reg = await submit("/register", 'name="username"', N);
  const cn = `session=${reg.setCookie.match(/session=([^;]*)/)?.[1]}`;
  const [{ id: nid }] = await sql.query("select id from users where email = $1", [N.email]);
  let r = await submit("/write", 'name="title"', { title: TITLE, content: doc(para("Best prices.")), tags: TAG, intent: "publish" }, cn);
  const path = r.location;
  check("a new account can still publish", r.status === 303 && path?.startsWith("/p/"), `${r.status} ${path}`);

  const shared = ["/", "/discover", `/discover?tag=${TAG}`, `/tag/${TAG}`, `/search?q=${stamp}`, "/rss.xml", "/sitemap.xml"];
  const slug = path.slice(3);
  for (const p of shared) {
    const html = await get(p);
    check(`held back from ${p.replaceAll(stamp, "…")}`, !html.includes(slug) && !html.includes(TITLE));
  }
  const rolls = await Promise.all(Array.from({ length: 60 }, () => fetch(BASE + "/surprise", { redirect: "manual" })));
  check("held back from Surprise me (60 rolls)", rolls.every((x) => !x.headers.get("location").includes(slug)));
  let html = await get(path);
  check("its own link works, but asks search engines to skip it", html.includes("Best prices.") && html.includes('content="noindex, nofollow"'));
  html = await get(`/u/${N.username}`);
  check("so does the profile", html.includes(TITLE) && html.includes('content="noindex, nofollow"'));
  check("the profile counts one post as one", />1<\/span> <span[^>]*>post</.test(html));
  check("the writer is told why", (await get("/me/posts", cn)).includes("check new writers by hand"));
  check("people search: not by part of the name", !(await get(`/search?q=n_${stamp}`)).includes(`href="/u/${N.username}"`));
  check("people search: yes by the exact name", (await get(`/search?q=${N.username}`)).includes(`href="/u/${N.username}"`));

  // ---------- comments ----------
  const [seed] = await sql.query("select id, slug from posts where title = 'Letting an agent drive: week one'");
  const seedPath = `/p/${seed.slug}`;
  const spam = `cheap vacuums ${stamp}`;
  await submit(seedPath, 'name="body"', { postId: seed.id, body: spam }, cn);
  check("a stranger's comment is stored", (await sql.query("select id from comments where body = $1", [spam])).length === 1);
  check("...guests don't see it", !(await get(seedPath)).includes(spam));
  html = await get(seedPath, cn);
  check("...the commenter does, marked as waiting", html.includes(spam) && html.includes("Waiting for approval"));
  html = await get(seedPath, co);
  check("...so does the owner, with a delete button", html.includes(spam) && html.includes(`Delete @${N.username}&#x27;s comment`));

  // ---------- owner-only page ----------
  check("guest is sent away from /review", !(await get("/review")).includes("Nobody&#x27;s waiting") && !(await get("/review")).includes(TITLE));
  check("/review doesn't exist for anyone else", NOT_FOUND.test(await get("/review", cn)) && !(await get("/review", cn)).includes("New writers</h1>"));
  check("the owner sees who's waiting", (await get("/review", co)).includes(TITLE));
  check("only the owner's menu links it", (await get("/feed", co)).includes('"owner":true') || (await get("/feed", co)).includes('\\"owner\\":true'));

  // ---------- approve, then take it back ----------
  for (const p of [...shared, path, seedPath]) await get(p); // warm every cache with the old answer
  await action("toggleFollow", [nid], co);
  // (Plain /discover ranks liked posts first, so a post nobody liked can be on page two.)
  for (const p of shared.filter((p) => p !== "/" && p !== "/discover")) check(`after the owner follows: on ${p.replaceAll(stamp, "…")}`, (await get(p)).includes(slug));
  check("...and on the front page", (await get("/")).includes(TITLE));
  check("...indexable", !(await get(path)).includes('content="noindex, nofollow"'));
  check("...and guests see the comment", (await get(seedPath)).includes(spam));
  await action("toggleFollow", [nid], co);
  check("unfollow takes it all back", !(await get("/")).includes(TITLE) && !(await get("/discover")).includes(slug) && !(await get(seedPath)).includes(spam));

  // someone else following the stranger changes nothing
  const [victor] = await sql.query("select id from users where username = 'vim_victor'");
  await sql.query("insert into follows (follower_id, following_id) values ($1, $2) on conflict do nothing", [victor.id, nid]);
  check("only the owner's follow counts", !(await get("/review", co)).includes("Nobody&#x27;s waiting") && !(await get(`/discover?tag=${TAG}`)).includes(slug));

  // the owner can delete anyone's comment
  const [cm] = await sql.query("select id from comments where body = $1", [spam]);
  await submit(seedPath, `value="${cm.id}"`, { id: cm.id }, co);
  check("the owner can delete a stranger's comment", (await sql.query("select id from comments where id = $1", [cm.id])).length === 0);

  // ---------- hiding a single post ----------
  const [{ id: pid }] = await sql.query("select id from posts where slug = $1", [slug]);
  const hiddenAt = async () => (await sql.query("select hidden_at from posts where id = $1", [pid]))[0].hidden_at;
  check("only the owner gets the Hide button", (await get(path, co)).includes("Hide post") && !(await get(path, cn)).includes("Hide post") && !(await get(path)).includes("Hide post"));
  const hideFields = fieldsOf(await get(path, co), "Hide post");
  await post(path, hideFields, { id: pid, hide: "1" }, cn);
  check("the writer can't use it either", (await hiddenAt()) === null);
  await sql.query("insert into follows (follower_id, following_id) values ($1, $2) on conflict do nothing", [owner.id, nid]); // trusted, so only hiding can remove it
  await get(path); await get(`/u/${N.username}`); // warm the caches
  r = await post(path, hideFields, { id: pid, hide: "1" }, co);
  check("the owner hides a post", r.status === 303 && (await hiddenAt()) !== null, `${r.status} ${r.location}`);
  check("...its link is not found, even for the writer", NOT_FOUND.test(await get(path)) && NOT_FOUND.test(await get(path, cn)));
  check("...it's off the profile, tag page, and front page", !(await get(`/u/${N.username}`)).includes(slug) && !(await get(`/tag/${TAG}`)).includes(slug) && !(await get("/")).includes(TITLE));
  check("...the writer still has it, marked Hidden", />Hidden</.test(await get("/me/posts", cn)));
  await submit(`/write/${pid}`, 'name="title"', { id: pid, title: TITLE, content: doc(para("Edited.")), tags: TAG, intent: "publish" }, cn);
  check("...and can't bring it back by publishing again", (await hiddenAt()) !== null && NOT_FOUND.test(await get(path)));
  html = await get("/review", co);
  check("...the owner sees it under Hidden posts", html.includes("Hidden posts") && html.includes("Show again"));
  await post("/review", fieldsOf(html, `value="${pid}"`), { id: pid, hide: "0" }, co);
  check("Show again brings it back", (await hiddenAt()) === null && (await get(path)).includes("Edited.") && (await get("/")).includes(TITLE));
  await sql.query("delete from follows where follower_id = $1 and following_id = $2", [owner.id, nid]);

  // ---------- link attributes ----------
  const overlay = { type: "link", attrs: { href: "https://example.com/x", class: "fixed inset-0 z-50", rel: "", target: "_self" } };
  r = await submit("/write", 'name="title"', { title: `Links ${stamp}`, content: doc(para("a link", [overlay])), tags: "", intent: "publish" }, cn);
  html = await get(r.location);
  const a = html.match(/<a [^>]*href="https:\/\/example\.com\/x"[^>]*>/)?.[0] ?? "";
  check("links keep only their address", a.includes("nofollow") && a.includes('target="_blank"') && !a.includes("inset-0"), a);

  // ---------- limits ----------
  const fields = fieldsOf(await get("/write", cn), 'name="title"');
  await Promise.all(Array.from({ length: 8 }, (_, i) => post("/write", fields, { title: `Flood ${i} ${stamp}`, content: doc(para("x")), tags: "", intent: "publish" }, cn)));
  const [{ n: posts }] = await sql.query("select count(*)::int n from posts where author_id = $1", [nid]);
  check("a new account gets 3 new posts an hour, even firing 8 at once", posts === 3, `${posts} posts`);
  r = await post("/write", fields, { title: "One more", content: doc(para("x")), tags: "", intent: "save" }, cn);
  check("...and is told so", r.html.includes("a lot of new posts"));
  const cf = fieldsOf(await get(seedPath, cn), 'name="body"');
  await Promise.all(Array.from({ length: 8 }, (_, i) => post(seedPath, cf, { postId: seed.id, body: `flood ${i} ${stamp}` }, cn)));
  const [{ n: said }] = await sql.query("select count(*)::int n from comments where author_id = $1", [nid]);
  check("...and 5 comments in 10 minutes", said === 4, `${said} left (1 of the 5 was deleted above)`);

  const rf = fieldsOf(await get("/register"), 'name="username"');
  await Promise.all(Array.from({ length: 9 }, (_, i) =>
    post("/register", rf, { username: `mr${i}_${stamp}`, email: `mr${i}_${stamp}@example.com`, password: "correct-horse-1" }, "", { "x-forwarded-for": fakeIp })));
  const [{ n: joined }] = await sql.query("select count(*)::int n from users where email like $1", [`mr%_${stamp}@example.com`]);
  check("one address gets 5 sign-ups an hour, even firing 9 at once", joined === 5, `${joined} accounts`);
} catch (err) {
  failed++;
  console.log(`FAIL  test aborted: ${err.message}`);
} finally {
  await sql.query("delete from auth_attempts where key like $1 or key in (select 'post:user:' || id from users where email = $2) or key in (select 'comment:user:' || id from users where email = $2)", [`%${fakeIp}%`, N.email]);
  await sql.query("delete from users where email = $1 or email like $2", [N.email, `mr%_${stamp}@example.com`]);
  if (madeOwner) await sql.query("delete from users where email = $1", [`owner_${stamp}@example.com`]);
  await sql.query("delete from tags where name = $1", [TAG]);
  console.log("\ncleanup: test users, their posts, comments, and attempts removed");
  console.log(failed ? `\n${failed} CHECK(S) FAILED` : "\nALL CHECKS PASSED");
}
