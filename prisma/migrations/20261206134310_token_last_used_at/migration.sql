-- When an MCP request last signed in with each token, or null if none has.
-- See docs/adr/0092. Additive only: a nullable column the code already live
-- never reads, so it is safe to run before the new build is ready.

-- AlterTable
ALTER TABLE "ApiToken" ADD COLUMN     "lastUsedAt" TIMESTAMP(3);
