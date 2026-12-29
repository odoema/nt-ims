# Set-up and deployment

The live project is `nile-tropical-ims`. The database is in Johannesburg (`africa-south1`).

## Publish a change

Open [Google Cloud Shell](https://shell.cloud.google.com) with the owner's Google account:

```bash
git clone https://github.com/odoema/nt-ims && cd nt-ims   # first time only
git pull && npm ci && npm run build
npx firebase deploy --only hosting,firestore --project nile-tropical-ims
```

## Start a new copy

1. Create a Firebase project. Add a web app, so Hosting can serve its settings.
2. Create a Firestore database in production mode.
3. In Authentication, switch on Google and Email/Password.
4. Put the project id in `.firebaserc`, then deploy as above.
5. Make the first administrator. In the Firestore console, add a document to the `invites` collection. Its id is the person's email in lower case. Fields: `email` (string), `name` (string), `role` (string, `admin`), `perms` (array holding every name in `src/core/perms.ts`).
6. That person signs in, opens Settings and loads the product list. Everyone else is added from the People page.

## Google Drive

"Save to Google Drive" asks each person for access only to files the app itself creates. The Google Drive API must be switched on in the same Google Cloud project.

## Backups

- **By hand:** Settings, then Download backup or Save backup to Google Drive.
- **Every night:** create a project at [script.google.com](https://script.google.com) with the owner's account, paste in `apps-script/Code.gs` and `appsscript.json`, then run `install` once and approve the request. `restoreFromBackup` puts records back from these nightly files.

## Limits of the free plan

Firestore allows 50,000 reads and 20,000 writes a day at no cost. When a limit is reached the app stops until the next day. Moving to the pay-as-you-go plan removes the stop and adds Google's own scheduled backups.
