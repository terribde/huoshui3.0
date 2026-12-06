export function createSiteFuturePollStore(DatabaseSync, filename) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS site_future_votes (
      visitor_id TEXT PRIMARY KEY NOT NULL,
      choice INTEGER NOT NULL CHECK (typeof(choice) = 'integer' AND choice BETWEEN 1 AND 4),
      suggested_name TEXT CHECK (suggested_name IS NULL OR
        (choice = 2 AND length(suggested_name) BETWEEN 1 AND 60)),
      submitted_at TEXT NOT NULL
    );
  `);
  const find = db.prepare('SELECT choice FROM site_future_votes WHERE visitor_id = ?');
  const tally = db.prepare('SELECT choice, count(*) AS votes FROM site_future_votes GROUP BY choice');
  const insert = db.prepare(`
    INSERT INTO site_future_votes (visitor_id, choice, suggested_name, submitted_at)
    VALUES (?, ?, ?, ?) ON CONFLICT(visitor_id) DO NOTHING
  `);

  const read = visitorId => {
    const vote = find.get(visitorId);
    if (!vote) return { choice: null };
    const counts = Object.fromEntries(tally.all().map(row => [row.choice, row.votes]));
    return { choice: vote.choice, counts };
  };

  return {
    read,
    vote(visitorId, choice, suggestedName) {
      insert.run(visitorId, choice, suggestedName, new Date().toISOString());
      return read(visitorId);
    },
    close() { db.close(); },
  };
}
