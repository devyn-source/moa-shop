# MOA Catalog storage recovery

October 6, 2026. Owner: Devyn. Backup operator acceptance remains deferred.

## Verified archive

The owner-only [MOA Catalog Recovery folder](https://drive.google.com/drive/folders/1IGbP1f78FSkJXOY6GopJPNJHwm3e2YA2) contains [the October 6 encrypted archive](https://drive.google.com/file/d/1UIA3keysnVpEK1L5DYo-ETNNZRblwRNf/view). Folder and file permissions were independently checked: Devyn is the sole principal. No sharing notifications were sent.

The archive contains 197 objects, 113,573,205 plaintext bytes. Scope is shop `artwork`, `sku-patterns`, `sku-models`, `sku-plates`, and backend `express-artwork`. Other MoaOS buckets, external proof URLs and provider configuration are outside this capture. It is not evidence that every historical linked proof is recoverable.

Files and their path manifest use AES-256-GCM with random per-file nonces. The archive contains a dependency-free Node recovery tool. No database credentials or decryption key are packaged. Each source listing was compared before and after capture; every decrypted file was checked against its SHA-256 and byte count. The uploaded archive was downloaded, its SHA-256 matched, and all 197 objects were extracted successfully offline. Temporary plaintext test files were then removed. An initial extraction hit local disk exhaustion; removing only generated test copies allowed the complete retry to pass.

Archive SHA-256: `98f2eec2bc9d563277b78e3de8cfd950e1c08ee3f1bfffae887881959c6395b3`.

Key identifier: `7712e232fb57642a`, not the secret itself. After Devyn's separate explicit approval, the key was uploaded to the owner-only [MOA Catalog Recovery Keys folder](https://drive.google.com/drive/folders/1DRzkHzNFCxrQ1yB6K0BNZMnZRE_n-MVY), file ID `1r_0vZIV6auVYzJL1UgfIcRAGYXYbg_Kv`. Its 32-byte size and uploaded checksum match the local key; permissions independently show Devyn as the sole principal. The local copy remains at `/Users/moabot/.config/moa-backup-keys/storage-20261006.key`, owner-only permissions. Keep the two folders separate and restricted. Both rely on the same Drive account; separate folders do not provide account-compromise isolation.

## Offline recovery

1. Obtain the archive and its matching key through approved access. Check the archive checksum before unpacking. Allow at least three times the archive size in free disk space for download, unpacking and recovered files.
2. Unpack the verified tar into a new private directory. The archive contains `shop/`, `backend/`, `storage-archive.mjs` and `RECOVERY.txt`.
3. Run the included tool for each profile. Replace the example paths with local paths; never put the key into a command argument as a literal value.

```sh
node storage-archive.mjs verify ./shop /private/path/recovery.key
node storage-archive.mjs extract ./shop /private/path/recovery.key /private/path/new-shop-recovery
node storage-archive.mjs verify ./backend /private/path/recovery.key
node storage-archive.mjs extract ./backend /private/path/recovery.key /private/path/new-backend-recovery
```

Extraction refuses an existing destination and unsafe or duplicate paths. Recovered directories contain original bucket/path names and `recovery-manifest.json`, including bucket settings and content hashes. Keep these files private. The tool does not upload, overwrite or delete provider objects.

4. Reconcile the database backup timestamp with both storage capture timestamps. They are separate snapshots. Identify order/proof references created or changed between them before returning service.
5. Restore files into an isolated target with matching bucket policies and MIME/size settings. Verify actual order and proof references, private-object access restrictions, original content hashes and public catalog assets before switching production. Uploading into a provider is a separate recovery operation, not performed by this offline tool.

## Creating a new capture

Run from the repository with dependencies installed. Use private env files with the appropriate project URL and service-role key. The CLI requires the exact known project and fixed bucket allowlist; its transport permits reads and storage-list requests only. Archives and keys must be outside the repository and separate from each other. Use a new output directory and an owner-only 32-byte random key.

```sh
node --env-file=/private/path/shop.env scripts/operations/storage-backup.mjs backup shop /private/path/new-shop-archive /private/path/recovery.key
node --env-file=/private/path/backend.env scripts/operations/storage-backup.mjs backup backend /private/path/new-backend-archive /private/path/recovery.key
node --test scripts/operations/storage-backup.test.mjs
```

A listing/download failure, changed source, safety limit or integrity failure leaves the capture incomplete. Do not upload it as a completed backup. The complete encrypted manifest and passing verification are required. Publish encrypted archives only into the restricted recovery folder and verify file permissions and uploaded checksums. Key exports require their own approval.

## Database coverage and open gates

Both production projects returned eight completed physical backups spanning September 29 through October 6. Latest timestamps: shop `2026-10-06T11:04:05.656Z`, backend `2026-10-06T09:30:47.226Z`. PITR is disabled on both. This is backup availability evidence, not a hosted database restore drill. Database backups exclude Storage API file bytes; see [Supabase backup documentation](https://supabase.com/docs/guides/platform/backups).

The original archive is a verified manual file snapshot. Off-device key custody is verified under Devyn's approved access. No new subscription or paid recovery feature was enabled. Provider configuration and database/file reconciliation must also be included in a complete disaster-recovery rehearsal. Stage 4 remains open.

## Recurring capture on the MOA Mac

`scripts/operations/recurring-backup.py` orchestrates a daily capture using the existing read-only source transport and approved recovery key. The installed LaunchAgent is `com.moa.catalog-storage-backup`. It runs at login and checks at minute 36 of each hour; a completed capture suppresses another for 24 hours. A missed calendar invocation resumes after wake. It cannot run while this Mac is shut down or the user session is unavailable. It is not independent cloud recovery infrastructure. [Apple scheduling behavior](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/ScheduledJobs.html).

Private installation configuration is `/Users/moabot/.config/moa-backup-scheduler/config.json`. Its two minimum-scope env files contain only each source project's URL and service-role credential. No provider credentials were exported to a new service. The runner pins reviewed script and dependency-lock hashes; changes require reviewing and updating that local installation. This intentionally prevents a later source change from silently changing the scheduled job.

Each capture verifies the signed-in Drive identity, owner-only permissions on both folders and the key file, off-device key checksum, and available local/Drive capacity. Successful uploads require matching size/MD5, owner-only file permissions and a downloaded SHA-256 match. A pending encrypted archive and run ID survive uncertain uploads; a retry looks for the same run before creating another file. Concurrent invocations are locked. Failed attempts retain the previous success timestamp and do not become healthy.

Status, the last successful manifest summary, pending archive and bounded working files live at `/Users/moabot/.local/share/moa-backups/scheduled`. Completed temporary local archives are removed only after Drive verification. Cloud archives are retained; no automatic deletion policy is enabled. Review retention before accumulated storage becomes material. Free capacity was checked under the existing Drive plan; no upgrade was made.

The installed runner's first completed capture is [the October 6 recurring archive](https://drive.google.com/file/d/1wyaZopIZaEtrre2L6_KwNO3fiDFAnZkz/view), with 197 objects, owner-only access and downloaded SHA-256 `567d9f9ebcd93d86eed3c7fb73a96166df52df92c5a47c08d2e1e5a0cade5efd`. Initial failures remained visible in status. The successful launchd-managed retry resumed the pending verified capture after the Drive working-directory correction; no second archive was created for that run. This verifies the runner and Drive delivery, while long-term daily reliability still requires observation. [Evidence](stage-4-recurring-backup.json).

```sh
python3 scripts/operations/recurring-backup.py status /Users/moabot/.config/moa-backup-scheduler/config.json
python3 scripts/operations/recurring-backup.py run /Users/moabot/.config/moa-backup-scheduler/config.json
python3 scripts/operations/recurring-backup-test.py
```

Status exits nonzero when no verified capture exists, the oldest source capture exceeds 30 hours, time is inconsistent or the last attempt failed. Age is measured from capture time, not a later upload or verification. It reports stages and identifiers without content or credentials. The independent cloud watchdog below also checks capture age when the Mac is unavailable.

To pause the local job, unload only this LaunchAgent with `launchctl bootout gui/501 /Users/moabot/Library/LaunchAgents/com.moa.catalog-storage-backup.plist`. To resume, use `launchctl bootstrap` with the same domain and file. Do not remove archived backups or keys when pausing. After credential rotation or script updates, review and refresh the minimum-scope env files or pinned hashes before reloading.

## Independent cloud backup watchdog

> **Moved on December 4, 2026.** This watchdog no longer runs in n8n. It runs in MoaOS on a Vercel cron at the same time (minute 42 of each hour, UTC): `GET os.magnumopus.agency/api/shop-observers/backup`. The rules are unchanged (copied from `scripts/operations/n8n-backup-watchdog.mjs` into MoaOS `src/lib/shop-observers.ts` and tested there against the n8n code): correct Drive identity, owner-only recovery folder, and a checksum-matched verified archive whose oldest source capture is under 30 hours old. It uses the MoaOS Google login for the same account and reads identity, folder access and archive receipts only, never archive contents or the recovery-key folder. Each result is a row in the MoaOS table `shop_observations` (kind `backup`). Read the newest one at `GET os.magnumopus.agency/api/shop-observers/latest`. It still sends no message. The first MoaOS run on December 4 reported `verified-backup-current` with 222 objects. The text below describes the n8n workflow `d6V1hF9JBDmXZzC1` as it ran from October 6 and is kept as the record.

The existing [MOA n8n cloud workflow](https://magnumopus.app.n8n.cloud/workflow/d6V1hF9JBDmXZzC1) runs at minute 42 each hour in UTC. Its first scheduled execution `21038`, mode `trigger`, ran October 6 at `18:42:00.094Z`. It confirmed the correct Drive identity, owner-only recovery folder and current 197-object archive. The oldest source capture was 1.04 hours old. [Evidence](stage-4-backup-watchdog.json).

The workflow reuses MOA's existing Google Drive OAuth connection. It only reads account identity, recovery-folder permissions and verified archive metadata. It does not read archive contents, the recovery-key folder, Supabase credentials or customer records. The capture runner writes a verification receipt after checking upload size/checksum, permissions and downloaded SHA-256. The receipt uses Drive file `properties` so the independently authorized OAuth application can read it, still subject to the owner-only file permissions. `appProperties` are private to the originating OAuth application. [Google Drive custom properties](https://developers.google.com/workspace/drive/api/guides/properties).

Read **Backup result** in the workflow's Executions view. `healthy: false` records an overdue or missing verified archive, inaccessible Drive account, changed folder access, incomplete inventory or invalid receipt. The threshold is 30 hours from the oldest source capture. Six tests cover those failure paths. Workflow success alone does not establish backup health.

This consumes 24 executions per day, about 720 per 30 days, in addition to the availability observer. Neither workflow sends messages. If either result is unhealthy or its own scheduled run is missing, record the incident and next action in the operations console and prepare any Slack notification for exact-message approval. Remaining n8n plan quota has not been independently verified.

## Hosted synthetic recovery drill, October 6

The drill provisioned two disposable schema-only Supabase branches under the existing approved rehearsal scope. They started without production application data. The shop restored 14 tables; the backend restored the versioned 87-table bootstrap. Network-request extensions were removed from both disposable databases. No payment, mail or factory credentials were configured.

Synthetic fixtures included an approved proof and immutable handoff, a cancelled order with an exact 10,025-cent successful refund, and one private proof/artwork object in each storage service. The drill captured logical SQL snapshots and encrypted file archives, confirmed database stability across file capture, deliberately removed the test records and files, and restored from those captures. Every table's row count and content fingerprint matched. Both restored objects matched their original SHA-256. Shop/backend proof references agreed; private buckets stayed private and anonymous/customer table access remained denied. Replayed handoff IDs remained idempotent and a late pending refund update could not regress a succeeded refund. [Evidence](stage-4-hosted-recovery.json).

The rehearsal exposed two test-runner issues before passing: a cached file response initially concealed deletion, and pre-creating the public schema conflicted with the SQL dump's schema creation. The corrected runner checks storage metadata and bypasses file cache, leaves schema creation to the dump, and can resume from verified capture checkpoints. The final restore resumed from those checkpoints. Its reported elapsed time covers that recovery phase, not provisioning or a production recovery-time commitment.

`scripts/operations/hosted-recovery-rehearsal.mjs` records this drill and is deliberately pinned to its two disposable project references. It requires private branch configuration and schema input outside the repository. It is not a command for production recovery. A future drill requires newly approved isolated targets, reviewed reference pins and fresh private configuration. Notify PostgREST to reload its schema after restoration, then verify service-role reads and anonymous denial through the actual REST API.

This is evidence for hosted logical restoration of synthetic order state and file reconciliation. It does not restore a Supabase production physical backup, auth users, provider configuration or historical production records. A live recovery must reconcile transactions and files created after the separate capture times before reopening checkout. Both temporary branches are removed after evidence collection; exact cleanup confirmation is recorded in the evidence file.
