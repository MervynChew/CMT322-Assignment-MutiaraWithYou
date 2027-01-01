/** Hosting ends a request after 5 minutes. We start no new group after 4, so nothing is cut off halfway. */
const MAX_MS = 4 * 60_000;

/**
 * Sends everything on the waiting list, group by group, and reports back to the database after each
 * group. The database and the mail server come in as functions, so the tests can use pretend ones.
 *
 * What failed is given back only at the very end. Otherwise the next group would hold the same
 * emails again, and one short problem would use up all their tries.
 */
export async function emptyWaitingList<Item extends { id: string }>({
  take,
  send,
  finish,
  now = Date.now,
}: {
  take: () => Promise<Item[]>;
  /** Sends one email. false = it failed; it must not throw. */
  send: (item: Item) => Promise<boolean>;
  finish: (sent: string[], failed: string[]) => Promise<void>;
  now?: () => number;
}): Promise<{ sent: number; failed: number }> {
  const started = now();
  const failed: string[] = [];
  let sent = 0;
  try {
    while (now() - started < MAX_MS) {
      const group = await take();
      if (group.length === 0) break;
      const results = await Promise.all(group.map(send));
      const done = group.filter((_, i) => results[i]).map((item) => item.id);
      failed.push(...group.filter((_, i) => !results[i]).map((item) => item.id));
      // Nobody in this group got it: the mail server is down, so the next group would fail too.
      if (done.length === 0) break;
      await finish(done, []);
      sent += done.length;
    }
  } finally {
    if (failed.length > 0) await finish([], failed);
  }
  return { sent, failed: failed.length };
}
