-- Drop a person's e-mail: nothing ever read it, and the screens stopped
-- asking for it on 2026-12-31.
--
-- To deploy after the server that no longer selects the column is live: the
-- one before it lists every column of a person, and would fail in between.
-- Checked on the production dump taken the same day: no row held an e-mail.

ALTER TABLE "app"."persons" DROP COLUMN "email";
