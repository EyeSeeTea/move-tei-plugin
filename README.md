# OCBA Move TEI

A DHIS2 Capture plugin that moves a whole TEI from one organisation unit to another. It adds a **Move** action to the _Enrollment actions_ menu of the enrollment dashboard. It moves the TEI's registration, the enrollment, its events and the owner org unit.

### Requirements

- Node 24
- Yarn 4
- Tested on DHIS 2.42.7.1, but it should work without major problems on v42/v43

### Installation

1. Build the plugin

```shell
yarn install
yarn build
```

The package is written to `build/bundle/OCBA Move TEI-[VERSION].zip`.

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

6. Check the new action in the "Enrollment actions" dropdown

<img width="397" height="549" alt="image" src="https://github.com/user-attachments/assets/5aef96d7-38b0-4472-9f3a-caf9a564c1b2" />
