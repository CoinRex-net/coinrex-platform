# Production restoration plan — prepared, not executed

The identified source is `C:\Users\Laptop Land\Downloads\realer02_coinrex.sql`.
It is 33,481,680 bytes, SHA-256 `be3996b7ed42748ffef081e567e3ba02b42426cad74739f8ca7137f74542efe0`.
Its header identifies MariaDB **10.11.20-MariaDB-log**, despite the earlier MySQL 8.0 assumption. The target is MariaDB **10.11.14**. This is a same-family restore to an older patch release, so compatibility still requires rehearsal.

The read-only scan identified 71 CREATE TABLE names, InnoDB, and collations `utf8mb3_general_ci`, `utf8mb4_bin`, `utf8mb4_unicode_ci`. It detected no CREATE DATABASE/USE, DROP statements, GTID_PURGED, global settings, definers, MySQL 0900 collations, encryption, tablespace declarations, JSON columns or generated columns. Three CREATE/VIEW candidate lines require inspection during rehearsal; the scanner is not a SQL parser. It counted 706 INSERT lines, which is not a row count.

The VPS inventory contains only system schemas and no production database. Managed administrative access was verified using CloudPanel credentials held in memory; credentials were not printed or saved.

1. Keep the original dump read-only. Transfer a copy to a mode-700 private directory under `/home/coinrex`, outside htdocs. Verify the SHA-256 at both ends. Do not place it in Git, workflow artifacts or the document root.
2. Use managed database authentication without secrets in shell arguments or logs. Reconfirm there is no pre-existing database with the intended target name. Back up any existing target before touching it; never import over an occupied target automatically.
3. Inspect schema-only statements for views, constraints, stored code, SQL modes, charset declarations, and AUTO_INCREMENT state. Confirm source/target patch differences through an isolated restore rather than global search/replace.
4. Create a uniquely named private rehearsal database with utf8mb4 and a temporary importer scoped to that database. Never use the application's runtime account for restoration. Do not execute `database/migrations/recreate_db.sql` or run all repository migrations.
5. Import without `--force` and retain protected error logs. Abort on any error; preserve the failed rehearsal for diagnosis. Do not automatically drop any database.
6. Compare table and view inventory, exact row counts against dump-derived counts, totals from reward/claim ledgers, key business identifiers, constraints, AUTO_INCREMENT values, Unicode values, and orphan relationships. Run table checks. Compare required application columns and indexes with the restored schema.
7. Review `rexlink-service/db.js`: startup currently attempts CREATE/ALTER operations. Prepare an explicit read-only schema-validation mode before starting Node against production; do not grant runtime DDL privileges to make startup succeed.
8. Once rehearsal passes, create the final database through CloudPanel and a dedicated loopback-only application account. Grant only required SELECT/INSERT/UPDATE/DELETE privileges on that schema. Review metadata-access needs separately. Generate the secret directly into a protected environment file; never include it in reports or command arguments. Keep the temporary importer separate and revoke it after verification.
9. Restore once into the empty final database, repeat integrity checks and test PHP/Node connectivity without exposing services. Inventory existing feature flags and presale controls; verify presale remains disabled before any release is eligible for traffic.
10. Restore uploads and runtime data separately, preserving permissions and ownership. Configure and test encrypted offsite backups and a restoration procedure. Do not treat the Windows SQL file or VPS config backup as an offsite production backup policy.

The rehearsal/import, source upload backup, production environment/SMTP credentials, presale-state verification, offsite destination and final integrity checks remain pending. No SQL was executed from the dump during this phase.
