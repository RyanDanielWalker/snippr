import { PrismaClient } from "@prisma/client";
import { e2eDatabase } from "../scripts/e2e-guard.mjs";

// Starting a demo is limited to 5 an hour per address (DEMO_START_LIMIT in
// src/lib/demo.ts, ADR 0012), and every test here comes from one address.
// Four tests start a demo, and CI retries a failed test once, so two
// failures in one run would push the count past 5. The second retry would
// then land on "/?demo=busy" instead of the dashboard, and fail for a
// reason that has nothing to do with the first failure.
//
// So each test that starts a demo first deletes the count. The limit itself
// is unit-tested in src/lib/demo.test.ts; here it's only in the way
// (ADR 0090, decision 2).
//
// Not a spec (the name doesn't end in .spec.ts), so Playwright doesn't run
// it as one.

/** Deletes every DemoStart row in the end-to-end database. */
export async function clearDemoStarts(): Promise<void> {
  const database = e2eDatabase(process.env);
  if (!database.ok) throw new Error(database.message);
  const prisma = new PrismaClient({
    datasources: { db: { url: database.url } },
  });
  try {
    await prisma.demoStart.deleteMany();
  } finally {
    await prisma.$disconnect();
  }
}
