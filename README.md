# Utah Film Center Oscar Ballots

Angular 22 browser-local demo with Bootstrap. Ballots, event configuration and pickup records are stored in the browser; no server or database is required. This is not a shared event system.

## Run locally

Use Node 22.22.3+ or 24.15+ (Node 26+ is also supported).

```powershell
npm ci
npm run ng -- serve
```

Open http://localhost:4200/. The staff demo button enables management features in the current tab; it is not authentication. The old `?ufc=mrb` test link also enables demo mode and is removed from the address. Sign-out disables demo mode in that tab only.

## Storage and deployment

- Local storage is specific to the browser and origin. Each browser has its own ceremonies, one ballot per ceremony, winners, and pickup records. Other users and devices cannot see or contribute to them; totals and pickup searches cover only this browser's ballot. Clearing browser data, private browsing, or browser eviction can erase everything.
- Data is readable and editable by the browser user and scripts on the same origin. Staff demo mode provides no security. Do not use real personal data. A real shared event requires a separately hosted backend, access controls, and an appropriate privacy and backup plan.
- Tabs refresh when local storage changes. Browsers supporting Web Locks serialize app operations; avoid simultaneous edits in multiple tabs, particularly where Web Locks are unavailable.
- Existing data in the server's JSON file or the former hosted database is **not automatically migrated**. The Node server is retained for its existing tests, but the frontend no longer calls its API. Do not overwrite or delete existing data.
- For this repository's GitHub Pages project site, build with `npm run build:pages` and publish `dist/ufc-oscar/browser` to Pages. If the repository name differs, use `npm run build -- --base-href=/YOUR-REPOSITORY/`; use `/` for a user or organization root site.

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

Frontend tests cover local persistence, ceremony isolation, storage errors, photo review, scoring, and pickup. Server tests exercise the separately retained Node server, not GitHub Pages storage. A physical phone camera and real AI integration require separate acceptance testing.
