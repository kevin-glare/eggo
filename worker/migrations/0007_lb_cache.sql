-- Кэш лидерборда: снимок топа одной игры одной строкой JSON. Пересчитывается,
-- только когда побит чей-то рекорд (repo.upsertScores) или кэша ещё нет —
-- GET /leaderboard при живом кэше читает одну строку вместо всего топа.
CREATE TABLE IF NOT EXISTS lb_cache (
  game TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
