# This instance

Notes about one server, for agents without session memory: what is specific to it and not true
for every clone of the app. Copy this file to `INSTANCE.md` and fill it in; the real file is
git-ignored because it describes one family's server (its port, its dates, its accounts, its
open points). The general guide for every instance is `docs/operations.md`.

## What this checkout is

<Real server, test instance or a clone for development? Which things an agent must never do here
(`make up`, `make down`, imports, writing to `./data`)? Where the data comes from.>

- Port: <port from `.env`>, on 127.0.0.1: <address>
- Container: <name from `docker compose ps`>; after PHP edits `docker exec <container> apache2ctl graceful`
- Data: <where `./data` is, what is in it>
- Source of the data: <the repo that builds the GEDCOM and media and calls `make tree-import`>

## What was set here, and when

<The rows of "Settings made by `make configure`" in `docs/operations.md` as they came about on
this instance: what was done by hand, on which day, and why it differs from the general table.>

| What | Where | What was done |
|---|---|---|
| <setting> | <where it lives> | <what was done, on <date>> |

## Accounts

- `<admin login>`: <role, the person it is linked to (`gedcomid`), its e-mail address>
- Family accounts: <number of members, their role (`canedit …`), what is common to them>. <Who
  sets the passwords.>

## Corrections

<One dated entry per correction: what was wrong, what was changed, the backup made before
(`backups/data-<timestamp>`), what `make configure CHECK=1` reports now.>

## Backups

<Routine, place (on this machine, off this machine), who looks after it.>

## Hosting

<How the server is reached by the family, what is decided and what is not yet set up.>

## Open points

- <Open point about this server: hosting, backups, cron, mail settings.>

## Records to fix in the research repo

- <Single records of this family's data that need a fix, by record id, and where the fix is made.>
