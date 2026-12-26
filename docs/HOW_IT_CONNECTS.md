# How VIGILIA's frontend and backend connect

**They are already connected, and there is no server to start.** The website talks straight to
Firebase, which is the backend. This page shows how, where each part is, and what to do when
something does not work.

## The parts

```mermaid
flowchart LR
  V["Vercel<br>gives out the web pages"] --> P["Person's phone or computer<br>web/ (frontend)<br>web/src/backend.js (backend API)"]
  P -- "sign up, log in" --> A["Firebase Authentication"]
  P -- "contacts, sessions, help requests" --> R{"Rules<br>firebase/firestore.rules"}
  R -- "allowed" --> D[("Cloud Firestore<br>database in Mumbai")]
  D -- "live updates" --> P
  P -. "Ask VIGILIA, local copy only" .-> G["Voice service<br>on this computer"]
  P -- "map pictures" --> O["OpenStreetMap"]
```

| Part | What it does | Where |
| --- | --- | --- |
| Frontend | The pages people see | `web/`, live at https://vigilia-skit.vercel.app |
| Connection | The project's address, and the only file that talks to Firebase | `web/src/firebase-config.js`, `web/src/firebase.js` |
| Backend API | Everything the app can do: invite, ask for help, save a session | `web/src/backend.js` |
| Rules | The lock on the database: they check everything that is read or written | `firebase/firestore.rules` |
| Sign-in and database | The Firebase project `vigilia-skit-2026`, on the free plan | [Firebase console](https://console.firebase.google.com/project/vigilia-skit-2026) |

Why no server? Firebase's free plan cannot run one. So the backend code runs in the person's
browser, and the rules stop anyone who changes that code from doing more than the app allows.

## Which backend a page uses

The address decides it (`backend()` in `web/src/firebase-config.js`).

| Address | Backend |
| --- | --- |
| http://127.0.0.1:5050 | **Practice** copy on this computer. Nothing reaches real people. |
| http://localhost:5050 | The **real** project, with real accounts and real emails. |
| https://vigilia-skit.vercel.app | The real project. |

## Run it on this computer

1. Double-click `START_VIGILIA.cmd` in the VIGILIA folder. (Or in a terminal: `cd web`, then `npm start`.)
2. If something is missing, the window says what and how to get it. Otherwise your browser opens
   http://127.0.0.1:5050.
3. Create an account with any made-up email. No email is sent; "Check your inbox" has a button
   that verifies the practice account.
4. To stop, press Ctrl+C in the window. Practice accounts are gone after that.

It also starts the local voice assistant when it is set up ([voice/README.md](../voice/README.md)). The live site does
not have it. `STOP_VIGILIA.cmd` stops everything.

## Check the connection

In the app, open **Settings → Connection** and press **Check now**. Sign-in, Database and Live
updates each say "Working" with the time they took, or "Not reachable".

## What happens when someone presses "I need help"

1. The page runs `recordAlert` in `web/src/backend.js`.
2. It asks the database who has accepted to be a contact, never an old copy on the phone.
3. It writes the alert, then one entry in each contact's inbox. The rules check each one.
4. Each contact's open VIGILIA page is listening to that inbox and shows the request at once.
5. The page tells the person how many contacts it went to. If it could not be sent, it says so and
   shows **Call 112** and a button to try again. Nothing is sent later by itself.

It is not an SMS or a phone call: a contact sees it while VIGILIA is open on their device.

## The backend API

A page runs an action with `call(name, data)` from `web/src/firebase.js`, for example
`await call("createInvite", { name: "Meera" })`.

| The person… | Action | Stored in |
| --- | --- | --- |
| invites someone | `createInvite` | `invites`, `users/{me}/contacts` |
| opens, accepts or declines an invitation | `peekInvite`, `acceptInvite`, `declineInvite` | `invites`, `users/{owner}/contacts`, `users/{me}/guarding` |
| ends a link | `removeContact` | both people's lists |
| asks for help | `recordAlert` | `alerts`, `users/{contact}/inbox` |
| shares their location, or stops | `shareLocation`, `stopSharingLocation` | the same alert and inbox entries |
| marks a help request as seen | `dismissAlert`, `dismissAllAlerts` | removed from their own `inbox`; the sender sees "seen" |
| takes a help request back | `withdrawAlert` | removed from every contact's `inbox` |
| finishes a session | `saveSession` | `users/{me}/sessions` |
| changes name or language | `saveProfile` | `users/{me}` |
| downloads or deletes everything | `exportMyData`, `deleteMyData` | every place above |

## Publish a change

```sh
cd web
npm test                  # must pass
npm run build
vercel deploy --prod      # the pages
```

If `firebase/firestore.rules` changed, publish it at the same time, from the VIGILIA folder:

```sh
firebase deploy --only firestore:rules,firestore:indexes --project live
```

## Settings only the project's owner can change

In the [Firebase console](https://console.firebase.google.com/project/vigilia-skit-2026), once:

1. **Authentication → Settings → Authorized domains → Add domain:** `vigilia-skit.vercel.app`.
   Until then the emails arrive, but their links cannot bring people back to this site.
2. **Authentication → Templates → pencil → Customize action URL:**
   `https://vigilia-skit.vercel.app/action`, so the links open VIGILIA's own page.
3. The limits on the web key and App Check: see "Security settings kept in the consoles" in the
   [README](../README.md).

## When something does not work

| You see | It means | Do this |
| --- | --- | --- |
| "No connection to VIGILIA" | The page cannot reach Firebase | Check the internet, then Settings → Connection |
| The same, on the practice copy only, with many VIGILIA tabs open | A browser makes only six connections to the practice database, and every open tab keeps one or two | Close some VIGILIA tabs |
| "VIGILIA cannot start yet" | A program is missing, or a port is busy | Follow the lines under it |
| No verification email | It is in spam, or this is the practice copy, which sends none | Press **Resend email**, or use the practice button |
| "Nobody was told. You have no accepted contact yet." | Nobody has accepted an invitation | Contacts → invite someone; they must open the link and accept |
| "That isn't allowed, or you have reached today's limit" | The rules refused it: a daily limit, or published rules that are older than the pages | Try later, or publish the rules (above) |
| An old page after publishing | The browser still shows the page it had open | Reload with Ctrl+F5 |
