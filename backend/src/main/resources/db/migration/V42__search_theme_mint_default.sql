-- The soft mint search panel becomes the default look (docs/ui-polish.md): the dark ledger panel is
-- kept for the one place each screen gives it, like the order path on Today.
ALTER TABLE business_settings ALTER COLUMN search_theme SET DEFAULT 'MINT';

-- Businesses that never touched the setting move to mint; those whose owner picked the ledger look
-- keep it. A pick is in the audit log: changeSearchTheme writes an entry only when the look really
-- changed, so a business on LEDGER with any searchTheme entry chose LEDGER on purpose.
--
-- Both tables FORCE row level security, which binds their owner (this migration) too, and no
-- business is selected here. Letting go of FORCE for this transaction lets the owner see every
-- row; it is put back before the transaction ends, so no other session ever sees it off.
ALTER TABLE business_settings NO FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_logs NO FORCE ROW LEVEL SECURITY;

UPDATE business_settings s
SET search_theme = 'MINT'
WHERE s.search_theme = 'LEDGER'
  AND NOT EXISTS (
      SELECT 1
      FROM audit_logs a
      WHERE a.business_id = s.business_id
        AND a.action = 'business.settings_changed'
        AND a.details -> 'changes' ? 'searchTheme'
  );

ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE business_settings FORCE ROW LEVEL SECURITY;
