# Utah Film Center Oscar Ballots

Angular 22 POC with Bootstrap and a small Node.js server. Ballots, event configuration and pickup records are persisted to a private JSON file; no database is required.

## Run locally

Use Node 22.22.3+ or 24.15+ (Node 26+ is also supported). The server imports the shared TypeScript nominee data directly using Node's built-in type stripping.

```powershell
Set-Location site
npm ci
npm start
```

Open http://localhost:3000/. `npm start` builds the frontend and starts the server; after building, `npm run serve` starts it without rebuilding. A staff session lasts up to eight hours or until sign-out or server restart. Guest ballots are associated with an HttpOnly browser cookie: users must return in the same browser to see or replace their ballot; staff can find a ballot using its pickup code.

**Temporary testing only:** Open http://localhost:3000/?ufc=mrb to sign in as staff. The parameter is removed from the address after use. There is no password login. This publicly known link is not secure: anyone who knows it can access all staff features and ballot data. Do not expose this server publicly, including through a reverse proxy, or use real personal data. Replace this test login with proper authentication before deployment.

## Storage and deployment

- The default file is `site/data/event.json`, outside the public build directory and ignored by Git. Set `DATA_DIR` to an absolute, private persistent directory outside the static asset directory. Avoid symbolic links into the public directory. Event data includes names, email addresses, votes and donation records: restrict file and directory permissions, retain only as needed and make encrypted, access-controlled backups.
- On first startup with the previous single-ceremony format, the server writes `event.legacy.json` as a backup before migrating to versioned ceremony storage. An existing mismatched backup blocks migration; restore or move it deliberately before retrying. Unknown storage versions are rejected.
- The server writes a temporary file then atomically renames it; it serializes writes within a single process. Use **one server process on one machine with a local persistent disk**. Do not use multiple processes, containers sharing the file, network filesystems, or ephemeral serverless storage. The server must stay running and the machine must have enough disk space. JSON is intended for this small POC, not a horizontally scaled service.
- The temporary staff test link is not secure; this app is not ready for public deployment. `HOST` (default `127.0.0.1`) and `PORT` (default `3000`) configure the listener. Staff sessions are stored in server memory and reset on restart.
- The server serves `dist/ufc-oscar/browser` and `/api` from the same origin. Static-only hosting will not save data. The old `/main.html` URL redirects to the app. Deploy at the root of the host; subdirectory hosting is not configured.
- Existing data in the former hosted database is **not automatically migrated**. Do not overwrite or delete it; plan a separate validated migration if needed.

## Photo recognition

`src/app/photo-reader.ts` is an AI integration stub. For now it temporarily returns either the hard-coded sample ballot or a randomly generated one (reported as `implemented: true`), so the review form can be exercised; replace `PhotoReader.read` with a real reader before the event. The image is not saved or sent anywhere. Once connected to an authorized AI provider, return a `PhotoReadData` object (parsed by `parsePhoto` in `ballot.ts`); users must still review every pick and bet.

The reader output looks like this (`ballotNumber`, `voterName` and `voterEmail` may be `null`; `markStatus` is `single | multiple | none | unclear`, `amountStatus` is `circled | none | multiple | unclear`, `confidence` is `high | medium | low`, and `amountChoice` is a dollar amount or `"other"` with `otherAmount`):

```json
{
  "ballotNumber": null,
  "voterName": null,
  "voterEmail": null,
  "pageWarnings": [],
  "categories": [
    {
      "categoryId": "documentary-short",
      "markStatus": "single",
      "selectedNomineeId": "doc-short-children-no-more",
      "candidateNomineeIds": ["doc-short-children-no-more"],
      "amountStatus": "circled",
      "amountChoice": "other",
      "otherAmount": 25,
      "confidence": "medium",
      "notes": "Handwritten $25 next to OTHER"
    }
  ]
}
```

Category and nominee IDs are defined in `src/app/ballot-ids.ts`. Unknown categories become page warnings, and unknown or wrong-category nominee IDs, multiple marks and unreadable amounts are left blank with a note for the user to resolve. Protect credentials server-side and obtain appropriate permission before sending photos or personal data to any external service. Live winner lookup is also not configured; staff can enter winners manually.

Select a ceremony in the header. Staff can create, rename, and remove ceremonies in Results; only ceremonies with no ballots or pickup records can be removed, and at least one must remain. Each ceremony has separate ballots, winners, locks, and pickup records. The included nominee list and test winners use the 2026 sample ballot for every ceremony. Changing the ceremony label does not load another year's nominees. In Results, choose a winner from each category's dropdown or select no winner. Use the additional dropdown to add tied winners; previously saved values remain visible until replaced.

## Validation

```powershell
npm test -- --watch=false
npm run test:server
npm run build
npm run format:check
```

Tests cover photo review and nominee matching, ballot scoring, staff-only access, validation, concurrent JSON writes, ticket/donation updates and persistence across restarts. The local workload test saves 500 distinct ballots with up to 50 simultaneous submissions. A burst of 500 simultaneous connection attempts encountered local operating-system connection limits; load-test the actual server and proxy before the event rather than assuming it supports that burst. A physical phone camera and real AI integration require separate acceptance testing.
