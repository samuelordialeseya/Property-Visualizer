# Going private: safe rollout order

The new rules only let someone in when `members/{uid}` says `status: "active"`. Nobody has
such a record yet, and the rules that are live today do not even let the owner write one.
Deploying everything at once would therefore lock out every existing client.

The order below avoids that. **Do not skip or swap steps.** Clients can keep working during
all of it. Run the commands from the project folder, signed in to the Firebase CLI as the owner.

In short: open the door for the member list (step 2), approve everybody (step 3), publish the
app (step 4), and only then lock the door (step 5).

## 1. Prepare

1. Check that `.env.local` has the real project's values, and that `NEXT_PUBLIC_USE_EMULATORS`
   is **not** set to `1`.
2. Check that the CLI is on the right project: `firebase use` must print `property-visualizer-b04f3`.
3. Make a backup: Firebase console > Firestore > Import/Export needs a paid plan. Without one,
   at least write down the number of buildings and clients shown in the admin account.
4. Note the time. Firebase console > Firestore > Rules keeps every earlier version, which is
   how to go back.
5. Run the tests. All of them must pass:

   ```
   npm run test:unit
   npm run test:rules
   npm run test:rules:transition
   ```

## 2. Deploy the rules with membership switched off

In `firestore.rules`, change this one line for now:

```
function membershipRequired() { return false; }
```

Then:

```
firebase deploy --only firestore
```

Existing clients notice nothing. The rules now also allow the owner to write the member list,
visitors to send inquiries, and clients to store files.

Leave `storage.rules` alone and do not deploy it: the project has no Storage bucket, so
`firebase deploy --only storage` fails. See "If Firebase Storage is switched on later".

## 3. Approve the existing clients, before the new app is public

The new app turns away anyone who is not approved, so approve them from a preview first.

```
npm run build
firebase hosting:channel:deploy approve --expires 1d
```

Open the link it prints, add `/app` to it, and sign in with the owner account. On the admin
screen, approve every existing client. The list shows everyone who has a profile or a building.

Check before going on:

- Every client in the list says **active**.
- Firebase console > Authentication > Users: compare it with the list. A login that never saved
  a profile or a building is not in the list. If it belongs to a real client, add it by hand:
  Firestore > `members` > new document, with the User UID as document ID and the text fields
  `status` = `active`, `name` and `email`.
- Sign in to the preview with one real or test client account: their buildings must be there.

Anyone who can't be recognised stays unapproved. They can be approved at any time later.

## 4. Publish the new app

```
firebase deploy --only hosting
```

Check on the live site: `/` shows the landing page, `/demo` works without a login, `/app` asks
to sign in, and an approved client sees their buildings. Send one inquiry through the contact
form and find it on the admin screen.

A client who still has the old version open keeps working. They get the new one on the next reload.

## 5. Lock it

1. Look at the client list once more for anyone who signed up between step 3 and now.
   Approve the ones you know.
2. Change the line in `firestore.rules` back:

   ```
   function membershipRequired() { return true; }
   ```

3. Test and deploy:

   ```
   npm run test:rules
   firebase deploy --only firestore
   ```

   `test:rules` refuses to run while the line still says `false`.

Now check: an approved client can still open their buildings, and a login that was never
approved sees no data.

## Things to know

- **Do not switch off sign-up in the Firebase console** (Authentication > Settings > User actions).
  Creating a client from the admin screen uses the same function, so it would stop working too.
  It is not needed: a login without approval cannot read or write anything.
- Suspending a client takes effect immediately, also on devices that are already signed in.
- Password emails: Firebase console > Authentication > Templates > Password reset decides the
  sender name and text a new client sees. It is worth rewriting it in plain words.
- After step 5, delete the preview: `firebase hosting:channel:delete approve`.

## If something goes wrong

- **Clients can't see their data after step 5:** set `membershipRequired()` back to `false` and
  run `firebase deploy --only firestore`. It works within a minute. Then finish approving.
- **The new app misbehaves after step 4:** Firebase console > Hosting > release history > Roll back.
  The old app works with the rules of step 2. It also works with the rules of step 5 for approved clients.

## If Firebase Storage is switched on later

Files are kept in Firestore for now: photos and PDFs up to 5 MB each. The free plan holds 1 GB in
total. After Storage is set up on the paid plan (Blaze), new files go there by themselves and
the old ones keep working.

1. Run `npm run test:rules`, then `firebase deploy --only storage` **before** telling anyone. The
   default rules of a new bucket may be open to everybody.
2. The first deploy asks to let Storage rules read Firestore. Answer yes: without it every upload
   is refused.
3. Run `firebase deploy --only storage` only after step 5, because these rules need the member list too.
