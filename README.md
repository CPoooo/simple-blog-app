# Rabbit Holes

A blogging platform for going deep on things nobody asked you to. Write a post, follow people, comment, like, save things for later, or roll the dice and land somewhere random.

**[Open it live](https://simple-blog-app-flax.vercel.app)** (you can read everything without an account)

![The home page, with a drawing of a rabbit hole that starts at "closures?" and ends at a blog post](docs/images/home.jpg)

![Three phone screens: a feed, a post, and the panel that changes how the post looks](docs/images/phone.jpg)

I built this to get properly good at working with an AI agent in the terminal. Claude Code wrote a lot of the code, and I said "no, not like that" a lot. A blog is the perfect guinea pig: boring enough that I can tell when the agent is wrong, and big enough (auth, database, a rich text editor) that it can't fake its way through.

The people in the pictures (vim_victor and friends) are sample users that ship with the project. They are suspiciously into the same things I am.

## Things to try

- **Surprise me**, the dice in the header, drops you into a random post.
- **The "Aa" button** on any post changes the width, text size, spacing, font and paper colour, and it has a focus mode.
- **Discover** ranks posts by likes and age, so a good new post can beat an old favorite.

With an account you also get a feed, bookmarks, notifications, image uploads, and "Show me something I'll like", which tells you why it picked what it picked.

## Under the hood

Next.js (App Router, Server Actions), TypeScript, Postgres on Neon, Drizzle, Tailwind, Tiptap and Zod. It runs on Vercel.

The parts I'd want to talk about:

- **Signing out everywhere actually works.** Sessions are JWTs in an httpOnly cookie, and each one carries a version number. Changing your password bumps the number in the database, so every older token stops working. No Redis. ([`src/lib/dal.ts`](src/lib/dal.ts))
- **HTML from a browser is never trusted.** The editor saves a JSON document. The server checks it against the blocks I allow and renders the page from that. ([`src/lib/post-content.ts`](src/lib/post-content.ts))
- **Infinite scroll doesn't repeat or skip posts.** The cursor holds the exact sort key (score, time, id) instead of a page number. ([`src/lib/discover.ts`](src/lib/discover.ts))
- **Social sign-in can't be used to steal an account.** It only links to an existing account when the provider says the email is verified. ([`src/lib/oauth-accounts.ts`](src/lib/oauth-accounts.ts))

## Run it yourself

You need Node 22+ and a free [Neon](https://neon.com) database.

```bash
git clone https://github.com/CPoooo/simple-blog-app.git
cd simple-blog-app
npm install
```

Make a `.env.local` file with these two lines:

```bash
DATABASE_URL=postgresql://...   # your Neon connection string
JWT_SECRET=...                  # any long random string
```

Then create the tables, add the sample people and posts, and start it:

```bash
npm run db:migrate
npm run db:seed
npm run dev
```

It opens at http://localhost:3000. The seed script writes a random password for each sample user to `seed-credentials.local.json`, which git ignores.

<details>
<summary>Optional settings: image uploads and social sign-in</summary>

```bash
# A public Vercel Blob store, for profile pictures and images in posts
BLOB_READ_WRITE_TOKEN=

# Set a pair and that sign-in button lights up.
# Callback URL: http://localhost:3000/auth/{google|github|facebook}/callback
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
FACEBOOK_CLIENT_ID=
FACEBOOK_CLIENT_SECRET=
```

</details>

## Tests

`npm run test:e2e` runs 15 suites against a real server and a real database: signing up, writing, following, the feed, search and so on. They make their own users and clean up after themselves. How they work is in [`tests/e2e/README.md`](tests/e2e/README.md).

## Not done yet

- The Google, GitHub and Facebook buttons say "coming soon". The code is there, the keys aren't.
- Moderation is half done. A new writer's posts stay off the shared pages until I approve them, but readers can't report a post yet.
- The tests run by hand, not on every pull request.

The longer wishlist is in [`docs/ideas.md`](docs/ideas.md).
