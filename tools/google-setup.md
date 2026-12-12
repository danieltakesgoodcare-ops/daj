# Turning on Google sign-in (Drive, Calendar, Tasks)

DAJ's Google code is finished and tested against pretend Google servers. The buttons stay hidden until
`google-client.json` holds the ID of a Google Cloud "Desktop app" client. Anyone building their own copy of DAJ
can make their own client the same way.

## 1. The Google Cloud project (about 20 minutes)

Sign in to https://console.cloud.google.com with the Google account that already owns DAJ's Google app. Use that existing account; DAJ does not need a separate Gmail or Google account. Use the same account as the support and developer contact.

1. Make a project called **DAJ**.
2. **APIs and services → Library**: turn on **Google Drive API**, **Google Calendar API** and **Google Tasks API**.
3. **Google Auth platform → Branding**:
   - App name: DAJ. Support email and developer contact: the owner account.
   - Logo: `icon.ico` saved as a 120x120 PNG.
   - Home page: https://danieltakesgoodcare-ops.github.io/daj/
   - Privacy policy: https://danieltakesgoodcare-ops.github.io/daj/privacy.html
   - Authorized domain: `danieltakesgoodcare-ops.github.io`
4. **Data access → Add or remove scopes**, add these scopes:
   - `.../auth/drive.file` (only files DAJ made)
   - `.../auth/calendar.app.created` (only calendars DAJ made)
   - `.../auth/tasks` (task lists)
   - `.../auth/calendar.events.readonly` (only if DAJ will offer the optional Google Calendar and Tasks read switch)
   - `openid`, `email`
5. **Audience**: External, then **Publish app** (In production). Leave it in Testing and every sign-in expires after 7 days.
6. **Clients → Create client → Desktop app**, named DAJ. Put the client ID and secret in your local
   `google-client.json`, which must never be committed or shared. Its JSON shape is
   `{"id":"YOUR_CLIENT_ID.apps.googleusercontent.com","secret":"YOUR_CLIENT_SECRET"}`.
   The repository tracks an empty placeholder with these two fields; it is not git-ignored. Before
   filling the local copy, mark it skip-worktree with `git update-index --skip-worktree google-client.json`
   so ordinary status and commits leave your local credentials alone. Never stage the populated file.
   Protect refresh tokens and all other credentials as secrets.

## 2. Google's check (verification)

The Calendar and Tasks scopes are "sensitive". Until Google checks the app, people see a "Google hasn't verified this app"
page (Advanced → Go to DAJ) and at most 100 people can connect, ever. To remove both, submit **Verification Center →
Prepare for verification**. It asks for:

- **Domain ownership.** Verify https://danieltakesgoodcare-ops.github.io/daj/ in Google Search Console (an HTML file or a meta tag in `docs/`),
  with the same Google account. If Google wants the whole `github.io` address verified instead, make the repo
  `danieltakesgoodcare-ops.github.io` and put the Search Console file at its top.
- **Why each scope** (paste these):
  - drive.file: "Uploads the class folders DAJ organizes on the user's computer to a DAJ School Folders folder in their Drive, so they can use them in Google's own tools. DAJ only sees files it created."
  - calendar.app.created: "Creates one DAJ due dates calendar and keeps the user's assignment due dates in it, with alerts 1 week and 1 day before. DAJ cannot see the user's other calendars."
  - tasks: "Creates one DAJ assignments task list and adds each assignment as a task with its due date. There is no narrower Tasks scope."
  - calendar.events.readonly: "When the user turns on the optional Google Calendar and Tasks source, reads events from the user's primary calendar and dated open tasks for the next six weeks so they can see them in DAJ. The scope is read-only; DAJ never changes the user's events or tasks."
- **A demo video** (unlisted YouTube) showing: DAJ → Connect Google → Google's consent page with the app name and the
  scopes, then the DAJ due dates calendar, the DAJ assignments list and the DAJ School Folders folder appearing.
- The privacy policy already has the Limited Use sentence Google requires.

Google usually answers in a few days to a few weeks, sometimes with questions by email to the owner account.

## 3. Ship it

Add a repository secret named
`GOOGLE_CLIENT_JSON` (Settings → Secrets and variables → Actions) holding the whole client JSON.
The release workflow writes it into `google-client.json` before each build. The built app still contains it, as every desktop app's does. The Google buttons appear in Organize files
(Drive) and in Add due dates (Calendar and Tasks).
