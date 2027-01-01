# L Cafe production operations

This is the canonical production runbook. Mutable live state, release SHAs,
revision numbers, rollback state, and blockers are authoritative only in
`PROJECT_STATE.md`.

Liara/VPS is the active production environment. ParsPack is retained unchanged
as rollback only and must not be used for normal edits or deployments.

## Production architecture

```text
Nginx
  +-- /, /menu, /admin/*, hashed assets
  |      -> /srv/lcafe-site/current/dist
  +-- /managed-menu/* -> /var/lib/lcafe-site/managed-menu
  +-- /managed-media/* -> /var/lib/lcafe-site/managed-media
  `-- /api/* -> 127.0.0.1:3100
                   -> lcafe-site-api.service
                   -> SQLite + private persistent state
```

Main Site owns only its isolated VPS paths/service. L Cafe Operations remains a
separate application and must not be restarted, reconfigured, or written during
Main Site deployment.

Persistent production state lives outside immutable releases:

- `/var/lib/lcafe-site` — SQLite, managed menu/media, revisions, originals,
  backups, and runtime state;
- `/etc/lcafe-site` — private configuration;
- `/srv/lcafe-site/releases/<sha>` — immutable code releases;
- `/srv/lcafe-site/current` — active release symlink.

Never copy persistent data into a release or replace persistent directories
during code deployment.

## Edit authority

The VPS Admin at `/admin/` and, through the same API, L Cafe Operations
`/online-menu` (see «Service access for the Operations platform») are the
production menu edit authorities. Both write through the Node/Fastify API.

Production menu changes flow:

```text
/admin/
  -> Node/Fastify API
  -> SQLite
  -> managed-menu/current.json
  -> public /menu
```

Do not edit production menu content on ParsPack, in JSX, in local fixtures, or
by changing generated snapshots manually.

## Manual code deployment workflow

Production deployment is intentionally manual:

```text
edit source
  -> validate/build locally
  -> commit + push
  -> package the intended exact release
  -> back up production
  -> deploy new immutable release
  -> switch /srv/lcafe-site/current
  -> verify production
```

A Git push does not deploy production automatically. GitHub Pages is only a
frontend preview.

Before deployment:

1. confirm the exact intended commit;
2. run the repository validation/build commands;
3. create the exact VPS release artifact from that source;
4. take a current production backup;
5. confirm Operations is healthy and untouched;
6. record the current active release so rollback is deterministic.

Do not build on the VPS and do not edit files inside the active release in
place.

## Backup contract

A production backup must cover the coordinated persistent generation needed to
restore service, including SQLite and managed content. Use the release-owned
Node backup tooling where applicable and keep at least one verified copy
off-host.

A backup is not accepted only because files exist. Restoration evidence should
include SQLite integrity/FK checks and the expected edit/published revision.

## Deployment verification

After switching the active release, verify at minimum:

- `/` — HTTP 200 over HTTPS;
- `/menu` — HTTP 200;
- `/admin/` — HTTP 200 and current assets load;
- `GET /api/session` — HTTP 200 with valid JSON;
- `/readyz` — healthy with expected edit/published revision;
- `managed-menu/current.json` — expected revision;
- referenced managed media — HTTP 200;
- HTTP redirects to HTTPS;
- `www` redirects to apex as configured;
- `lcafe-site-api.service` is active;
- L Cafe Operations remains active and unchanged.

For a production Admin/auth change, also verify a real login/logout cycle when
the change affects authentication or session behavior.

## Rollback

ParsPack is retained as a DNS-level rollback destination and must remain
unchanged until explicitly retired.

Normal VPS code rollback should prefer the previous verified immutable VPS
release and preserved persistent state. A DNS rollback to ParsPack is a separate
explicit recovery action, not part of routine deploys.

Do not retire ParsPack or perform destructive historical cleanup as a side
effect of an unrelated release.

## TLS and Nginx

Nginx terminates TLS and serves public static content. Production certificate
state and current DNS values belong in `PROJECT_STATE.md`, not this durable
runbook.

Changes to Nginx or TLS must be syntax-checked and isolated to the Main Site
configuration. Never modify the existing L Cafe Operations Nginx configuration
as part of Main Site work.

## Admin and credentials

Admin sessions are server-side. Passwords, private environment values, database
contents, and account secrets never belong in Git, logs, tracked docs, or shell
history.

The browser sign-in form posts to `/api/session/login/form`. Successful sign-in
sets the normal session cookie and redirects to `/admin/`. An invalid sign-in
returns the login page with an HTTP error. JSON clients still use
`POST /api/session/login`.

Use only the current release's supported account/session tooling. Do not mutate
credential/session fields with ad-hoc SQLite statements.

To create a cashier, open a private interactive terminal as `lcafe-site` with
the site's runtime environment. From `/srv/lcafe-site/current/server-node`,
run `node scripts/create-cashier.mjs USERNAME`. The command refuses existing
names regardless of case, creates only an active cashier and displays the
generated password once. Keep terminal recording disabled. Verify login,
the cashier role, denial of the owner activity report and logout.

## Service access for the Operations platform

L Cafe Operations edits the menu through this API, not through its own copy:
its `/online-menu` screen is a second client of the same endpoints, and this
SQLite database, the publish pipeline, and managed media stay the only
authority. The site Admin at `/admin/` is unchanged and keeps working.

Service access exists only when `LCAFE_SITE_SERVICE_TOKEN` is set in
`/etc/lcafe-site/site.env` (32 to 512 URL-safe characters; generate with
`openssl rand -hex 32`). The same value is configured on the Operations side;
it is a secret and follows the credential rules above. Unset, every bearer
request is refused and the API behaves exactly as before.

A service request sends `Authorization: Bearer <token>` directly to
`127.0.0.1:3100`, plus `X-Lcafe-Actor` (the Operations user, percent-encoded)
and `X-Lcafe-Actor-Role` (`owner` or `cashier`). It is refused when it carries
`X-Forwarded-For` or `X-Real-IP`, which Nginx adds to everything it proxies, so
the token cannot be used through the public vhost. Origin and CSRF checks do
not apply to it; role limits, the revision guard, explicit deletions,
publication, and the activity log apply unchanged. Activity rows record the
actor as `ops:<user>` with no `actor_user_id`.

Rotating the token means changing it in both environment files and restarting
both services. Removing it disables service access without affecting `/admin/`.

## Activity report and admin modes

Before activating the API version that supports activity reports, run the existing
`server-node` migration runner against the persistent Main Site database to apply
`002_admin_activity`. This is a release preparation step; local builds do not
apply production migrations. `/readyz` requires its recorded migration marker.

Every successful menu save and media upload writes an append-only activity row
in the same SQLite transaction as its database mutation. A logging failure rolls
back the mutation. The owner-only `/api/admin/activity` endpoint reports every
user's actions in pages of 50, including identity, role, UTC timestamp, revision, and field
before/after values. The UI displays timestamps in Asia/Tehran. Reports cover
persisted changes and uploaded media, not unsaved browser drafts or historical
actions before the migration. Include `admin_activity` in the existing full
SQLite backup; no separate logging service or cleanup is required.

Migration `003_category_codes` gives every category a permanent short code (`G01`,
`G02`, …) for the Excel workbook and adds the counter that keeps a deleted code from
being reused. Apply it with the release migration runner while the API is stopped,
before activating a release that needs it; `/readyz` requires its marker. The columns
are additive, so an earlier release keeps working against the migrated database.

Owners select one global Simple or Advanced mode. Advanced shows all item settings
and the activity report; Simple omits advanced fields and operational details.
Special Offer and full price-option management are basic controls available in both modes, including cashier Simple. The API preserves existing external codes and permits new options with no external code; metadata, external code changes, category introduction/layout, and recovery remain owner-only. Special Offer uses the existing `002_featured_items` schema and `is_featured` storage. Apply any missing migrations with the release runner; existing production markers are preserved. Legacy metadata offer flags are accepted and normalized on save. Deletions must
declare the exact category/item UUIDs alongside a revision-checked menu save.
Omitting a record without declaring its deletion remains an error. Menu row
deletion retains media files and historical revision snapshots.

## Repository and documentation protocol

For every production deployment record:

- exact release SHA;
- backup generation used;
- release switched from/to;
- health-check result;
- menu edit/published revision before and after;
- rollback action if any.

Keep secrets and absolute private credential details outside Git.

After mutable live state changes, update `PROJECT_STATE.md`. Update this file
only when the durable production procedure or ownership model changes.

Migration-era instructions under `deploy/vps/` are historical execution
records unless a document explicitly says it is the active production runbook.
