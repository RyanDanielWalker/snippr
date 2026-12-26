-- What each personal token may do, in the same words as OAuthConnection's
-- scope. See docs/adr/0102. The default fills in every token that already
-- exists, so each one goes on saving. It also covers a token made by the code
-- already live, which doesn't know the column, so this is safe to run before
-- the new build is ready.

-- AlterTable
ALTER TABLE "ApiToken" ADD COLUMN     "scope" TEXT NOT NULL DEFAULT 'snippets';
