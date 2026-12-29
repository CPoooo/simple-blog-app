ALTER TABLE "posts" ADD COLUMN IF NOT EXISTS "hidden_at" timestamp;--> statement-breakpoint
-- These two were hidden by a list in the code before this column existed.
UPDATE "posts" SET "hidden_at" = now() WHERE "slug" IN ('testing-images-1652b3', 'testing-title-69ab2a') AND "hidden_at" IS NULL;
