ALTER TABLE players ADD COLUMN username TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE players ADD COLUMN email TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE players ADD COLUMN password_reset_code_hash TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE players ADD COLUMN password_reset_expires_at INTEGER;
--> statement-breakpoint
ALTER TABLE players ADD COLUMN password_reset_requested_at INTEGER;
--> statement-breakpoint
ALTER TABLE players ADD COLUMN password_reset_attempts INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE UNIQUE INDEX players_username_unique ON players (username) WHERE username <> '';
--> statement-breakpoint
CREATE UNIQUE INDEX players_email_unique ON players (email) WHERE email <> '';
