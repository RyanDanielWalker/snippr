import type { Prisma } from "@prisma/client";
import { withUserLock } from "@/lib/create-lock";
import { prisma } from "@/lib/prisma";

/**
 * The database side of OAuth for MCP clients: connections, the codes that
 * start them, and the tokens they hold (docs/adr/0093, docs/adr/0094). The
 * rules about what a request must prove live with the consent page and the
 * token endpoint. This file only keeps the rows true. Tested against a real
 * Postgres in oauth-store.db.test.ts (`npm run test:db`).
 *
 * Codes and tokens come in as SHA-256 hashes, so nothing here ever holds one
 * that works.
 */

/** A connected app, as the Connect page lists it. */
export type ConnectionSummary = {
  id: string;
  clientName: string;
  /**
   * What it was allowed when you pressed Allow, like `snippets` or
   * `snippets:read`. `scopeMaySave` in oauth-server.ts says what that means.
   */
  scope: string;
  createdAt: Date;
  /** When an MCP request last signed in through it, or null if none has. */
  lastUsedAt: Date | null;
};

/** What pressing Allow stores. */
export type NewConnection = {
  userId: string;
  clientId: string;
  clientName: string;
  scope: string;
  code: {
    codeHash: string;
    codeChallenge: string;
    redirectUri: string;
    resource: string;
    expiresAt: Date;
  };
};

export type StoredCode = {
  id: string;
  codeChallenge: string;
  redirectUri: string;
  resource: string;
  expiresAt: Date;
  /** When it was traded for tokens, or null if it hasn't been. */
  usedAt: Date | null;
  connection: { id: string; userId: string; clientId: string; scope: string };
};

export type StoredToken = {
  id: string;
  kind: "ACCESS" | "REFRESH";
  resource: string;
  expiresAt: Date;
  /** When a refresh token was replaced. Always null on an access token. */
  usedAt: Date | null;
  connection: {
    id: string;
    userId: string;
    clientId: string;
    scope: string;
    lastUsedAt: Date | null;
    user: { guestExpiresAt: Date | null };
  };
};

type NewToken = { tokenHash: string; expiresAt: Date };

/** Which code or refresh token to use up, and the pair that replaces it. */
export type Trade = {
  /** The code's or refresh token's id, from findCode or findToken. */
  id: string;
  connectionId: string;
  userId: string;
  now: Date;
  access: NewToken;
  refresh: NewToken;
};

/** What pressing Allow reads and writes, both under one lock. */
export type ConnectStore = Pick<OAuthStore, "count"> & {
  /**
   * Makes a connection and its code together, and clears away the user's
   * connections that can never be used again.
   */
  connect(data: NewConnection, now: Date): Promise<{ id: string }>;
};

export type OAuthStore = {
  /**
   * How many connections the user has that work or still could, for the
   * limit. Includes one whose code is waiting to be traded, which `list`
   * leaves out.
   */
  count(userId: string, now: Date): Promise<number>;
  /**
   * Runs `work` with the user's other presses of Allow held until it
   * finishes (docs/adr/0025). The only way to reach `connect`, so nothing
   * can add a connection without the lock the limit needs.
   */
  withConnectLock<T>(
    userId: string,
    work: (store: ConnectStore) => Promise<T>,
  ): Promise<T>;
  /** The user's working connections, oldest first. */
  list(userId: string, now: Date): Promise<ConnectionSummary[]>;
  /**
   * Deletes a connection the user owns, with its code and tokens. False
   * means nothing matched.
   */
  disconnect(id: string, userId: string): Promise<boolean>;
  /** A code by its hash, even a used or expired one, or null. */
  findCode(codeHash: string): Promise<StoredCode | null>;
  /** A token by its hash, even a used or expired one, or null. */
  findToken(tokenHash: string): Promise<StoredToken | null>;
  /**
   * Uses up a code and stores the tokens it's traded for. False means the
   * code was already used, has expired, or is gone, and nothing was stored.
   */
  tradeCode(trade: Trade): Promise<boolean>;
  /** The same for a refresh token: the old one is used up, a pair stored. */
  rotateRefreshToken(trade: Trade): Promise<boolean>;
  /**
   * Sets a connection's last use. Only touches one the user owns, and does
   * nothing if it has been disconnected since.
   */
  recordUse(id: string, userId: string, at: Date): Promise<void>;
};

// A code or refresh token that still works.
const unspent = (now: Date) => ({ usedAt: null, expiresAt: { gt: now } });

const hasRefreshToken = (now: Date) => ({
  tokens: { some: { kind: "REFRESH" as const, ...unspent(now) } },
});

// With no code left to trade and no refresh token left to use, a connection
// can't come back to life.
const alive = (now: Date) => ({
  OR: [hasRefreshToken(now), { codes: { some: unspent(now) } }],
});

/**
 * Locks the connection's row until the transaction ends. False means it's
 * gone, or isn't the user's.
 *
 * Two requests with the same code or refresh token take turns here, so the
 * second sees that the first used it. Deleting a connection locks this row
 * first too, so a disconnect and a refresh that arrive together also take
 * turns, instead of each holding a row the other needs (a deadlock).
 */
async function lockConnection(
  tx: Prisma.TransactionClient,
  { connectionId, userId }: Trade,
): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "OAuthConnection"
    WHERE "id" = ${connectionId} AND "userId" = ${userId}
    FOR UPDATE
  `;
  return rows.length > 0;
}

/**
 * Stores a new pair, and deletes the connection's codes and tokens that have
 * expired. Used ones that haven't expired stay, so a second use is noticed.
 */
async function issueTokens(
  tx: Prisma.TransactionClient,
  { connectionId, now, access, refresh }: Trade,
  resource: string,
): Promise<void> {
  const expired = { connectionId, expiresAt: { lte: now } };
  await tx.oAuthCode.deleteMany({ where: expired });
  await tx.oAuthToken.deleteMany({ where: expired });
  await tx.oAuthToken.createMany({
    data: [
      { ...access, kind: "ACCESS", connectionId, resource },
      { ...refresh, kind: "REFRESH", connectionId, resource },
    ],
  });
}

function connectStore(db: Prisma.TransactionClient): ConnectStore {
  return {
    count: (userId, now) =>
      db.oAuthConnection.count({ where: { userId, ...alive(now) } }),

    async connect({ code, ...connection }, now) {
      await db.oAuthConnection.deleteMany({
        where: { userId: connection.userId, NOT: alive(now) },
      });
      return db.oAuthConnection.create({
        data: { ...connection, codes: { create: code } },
        select: { id: true },
      });
    },
  };
}

export const oauthStore: OAuthStore = {
  count: connectStore(prisma).count,

  withConnectLock: (userId, work) =>
    withUserLock("oauth-connect", userId, (tx) => work(connectStore(tx))),

  // One whose code was never traded has no tokens, so it isn't listed: the
  // app never finished connecting.
  list: (userId, now) =>
    prisma.oAuthConnection.findMany({
      where: { userId, ...hasRefreshToken(now) },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        clientName: true,
        scope: true,
        createdAt: true,
        lastUsedAt: true,
      },
    }),

  async disconnect(id, userId) {
    const { count } = await prisma.oAuthConnection.deleteMany({
      where: { id, userId },
    });
    return count > 0;
  },

  findCode: (codeHash) =>
    prisma.oAuthCode.findUnique({
      where: { codeHash },
      select: {
        id: true,
        codeChallenge: true,
        redirectUri: true,
        resource: true,
        expiresAt: true,
        usedAt: true,
        connection: {
          select: { id: true, userId: true, clientId: true, scope: true },
        },
      },
    }),

  findToken: (tokenHash) =>
    prisma.oAuthToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        kind: true,
        resource: true,
        expiresAt: true,
        usedAt: true,
        connection: {
          select: {
            id: true,
            userId: true,
            clientId: true,
            scope: true,
            lastUsedAt: true,
            user: { select: { guestExpiresAt: true } },
          },
        },
      },
    }),

  tradeCode: (trade) =>
    prisma.$transaction(async (tx) => {
      if (!(await lockConnection(tx, trade))) return false;
      const { id, connectionId, now } = trade;
      const code = await tx.oAuthCode.findFirst({
        where: { id, connectionId, ...unspent(now) },
        select: { resource: true },
      });
      if (!code) return false;
      await tx.oAuthCode.update({ where: { id }, data: { usedAt: now } });
      await issueTokens(tx, trade, code.resource);
      return true;
    }),

  rotateRefreshToken: (trade) =>
    prisma.$transaction(async (tx) => {
      if (!(await lockConnection(tx, trade))) return false;
      const { id, connectionId, now } = trade;
      const old = await tx.oAuthToken.findFirst({
        where: { id, connectionId, kind: "REFRESH", ...unspent(now) },
        select: { resource: true },
      });
      if (!old) return false;
      await tx.oAuthToken.update({ where: { id }, data: { usedAt: now } });
      await issueTokens(tx, trade, old.resource);
      return true;
    }),

  // updateMany for the same reason as tokenStore's: it matches on userId
  // too, and a connection deleted since matches nothing instead of throwing.
  async recordUse(id, userId, at) {
    await prisma.oAuthConnection.updateMany({
      where: { id, userId },
      data: { lastUsedAt: at },
    });
  },
};
