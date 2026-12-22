# OCBA Move TEI

A DHIS2 Capture plugin that moves a whole TEI from one organisation unit to another. It adds a **Move** action to the _Enrollment actions_ menu of the enrollment dashboard. It moves the TEI's registration, the enrollment, its events and the owner org unit.

### Requirements

- Node 24
- Yarn 4
- Tested on DHIS2 2.42.7.1 and 2.43.3

### Installation

1. Build the plugin

```shell
yarn install
yarn build
```

The package is written to `build/bundle/OCBA Move TEI-[VERSION].zip`.

The build takes the datastore namespace, `ocba-move-tei`, from `DHIS2_APP_DATASTORE_NAMESPACE` in `.env`. A plugin built without it refuses to start, with that variable named in the browser console.

2. Install the app by opening _App Management_ → _Manual install_ and upload the zip.

3. Configure the plugin

https://github.com/user-attachments/assets/772de3a7-9545-4a9c-95fb-fbe9fb6158db

4. Create the role "OCBA Move TEI". Check the file at metadata/move_tei_role.json

These role include the following authorities:

| Name in _Users_            | Block                           | Code                      | What for                                                                                |
| -------------------------- | ------------------------------- | ------------------------- | --------------------------------------------------------------------------------------- |
| OCBA Move TEI app          | _Available app authorities_     | `M_OCBA_Move_TEI`         | Open the plugin's app.                                                                  |
| Capture app                | _Available app authorities_     | `M_dhis-web-capture`      | Use Capture.                                                                            |
| Update Tracked Entity Type | _Available tracker authorities_ | `F_TRACKED_ENTITY_UPDATE` | Change the tei's registration                                                           |
| Uncomplete events          | _Available tracker authorities_ | `F_UNCOMPLETE_EVENT`      | Reopen and complete again the events of stages with _Block entry form after completed_. |
| Edit expired data          | _Available system authorities_  | `F_EDIT_EXPIRED`          | Move events in closed periods.                                                          |

Assign the role to the users who will move the tei's.

5. Configure who sees the new action "Move" in the enrollment dashboard

In _Datastore Management_, click _New namespace_, type `ocba-move-tei` under _Namespace_ and `settings` under _Key_, and click _Add_. In the editor that opens, put the UID of the "Move" role, and of any other role that should see it, and click _Save changes_:

```json
{
    "allowedMoveRoles": ["IzRwb7Br124"]
}
```

#### Datastore permissions

The app's manifest reserves the `ocba-move-tei` namespace. Only users with the authority `M_OCBA_Move_TEI` (the role of step 4 has it) and superusers can read or write it. The others get a 403, so there is no namespace sharing to set up. During a move the plugin writes a `pending-<tei id>` key in this namespace as a lock. It is created with public access `rw------`, so that another coordinator can take over or delete an abandoned move. Do not restrict the sharing of these keys.

6. Check the new action in the "Enrollment actions" dropdown

<img width="397" height="549" alt="image" src="https://github.com/user-attachments/assets/5aef96d7-38b0-4472-9f3a-caf9a564c1b2" />

### Checks

| Command               | What it checks                                          |
| --------------------- | ------------------------------------------------------- |
| `yarn typecheck`      | Types, with `tsc --noEmit`.                             |
| `yarn prettify:check` | Formatting. `yarn prettify` fixes it.                   |
| `yarn test`           | Unit tests, and the integration test when it is set up. |

`yarn install` installs a git pre-push hook with husky (`.husky/pre-push`). It runs `yarn typecheck` and the unit tests, and stops the push if either fails. It skips the integration test, so a push does not depend on a DHIS2 instance. To push without the checks, use `git push --no-verify`.

The CI workflow (`.github/workflows/ci.yml`) runs on every pull request, and on pushes to `main` and `development`. It reuses EyeSeeTea's shared workflow, which runs `yarn test`, `tsc`, CodeQL on public repositories, a bundle size check and Dependency-Track. It also runs `yarn prettify:check`.

### Tests

```shell
yarn test
```

This runs the unit tests with Vitest. It first runs `yarn localize`, which regenerates `i18n/en.pot`.

#### Integration test

`src/data/repositories/__tests__/MoveD2Repository.integration.spec.ts` moves real TEIs on a DHIS2 instance with the Sierra Leone demo database, version 2.42 or 2.43. `yarn test` runs it only when its variables are set. Otherwise Vitest reports its two tests as skipped, and `yarn test` still passes. So a broken integration only shows when someone runs it against an instance.

Put the variables in `.env.local` at the root of the repository. Vitest loads that file, and git ignores it. Do not put them in `.env`: that file is committed and holds the build settings. Do not rename them with a `DHIS2_` prefix either: `yarn build` and `yarn start` also load `.env.local` and pass every `DHIS2_*` variable to the app, and a `DHIS2_BASE_URL` there becomes the built plugin's server URL.

```shell
# .env.local
TEST_DHIS2_URL=http://localhost:8080
# A superuser. The test creates its data and its users with it.
TEST_DHIS2_ADMIN_USER=admin
TEST_DHIS2_ADMIN_PASSWORD=district
```

Then run `yarn test`. To run only this test:

```shell
yarn vitest run src/data/repositories/__tests__/MoveD2Repository.integration.spec.ts
```

Each run creates its own data at Ngelehun CHC and moves it to Njandama MCHP:

- A TEI enrolled in the Child Programme and in the TB program, with 62 events, moved by a user without `F_UNCOMPLETE_EVENT`.
- A TEI with a completed event in the stage "First antenatal care visit" of the WHO RMNCH Tracker, which blocks its entry form once completed. A user with `F_UNCOMPLETE_EVENT` moves it.

The two users get the authorities of `metadata/move_tei_role.json`, and join the user group `_PROGRAM_TB program` to write the data of those programs. At the end the test deletes the TEIs, their pending records, the users and their roles. The ids are in `src/data/repositories/__tests__/sierraLeoneSeed.ts`.
