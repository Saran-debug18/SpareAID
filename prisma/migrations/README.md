# SpareAid Prisma Migrations

## Deployment Procedure for Pre-Existing Databases

Earlier development created `20261216154743_telegram_update_crash_recovery` with a UTC timestamp earlier than `20261216180000_telegram_verification` (which created `"TelegramUpdate"`). On existing databases where that migration had already been applied under its original folder name, the migration folder has been moved to its true dependency order: `20261217103000_telegram_update_crash_recovery`.

For any **fresh** database:
- Run `npm run db:migrate:deploy` directly; all migrations apply cleanly in order.

For any **existing** database upgrading from before this reconciliation, run this idempotent SQL check before `npm run db:migrate:deploy` (leaves table schemas, row data, and SHA-256 checksums intact):

```sql
UPDATE "_prisma_migrations"
SET migration_name = '20261217103000_telegram_update_crash_recovery'
WHERE migration_name = '20261216154743_telegram_update_crash_recovery'
  AND NOT EXISTS (
    SELECT 1 FROM "_prisma_migrations"
    WHERE migration_name = '20261217103000_telegram_update_crash_recovery'
  );
```

Then run `npx prisma migrate deploy` and `npx prisma migrate status`.
