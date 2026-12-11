CREATE TABLE shares (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, snapshot TEXT NOT NULL, assets TEXT NOT NULL,
  password TEXT, expires INTEGER, revoked INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL
);
CREATE TABLE quota (
  day TEXT NOT NULL, subject TEXT NOT NULL, used INTEGER NOT NULL,
  PRIMARY KEY (day, subject)
);
