/* Firestore security-rule checks against the local emulator with synthetic users.
   Covers the profile document and the settings, course and code subcollections
   used by src/store/repo.ts. Start the emulator first:
     npx firebase emulators:start --only firestore --project dsa-forge-rules-test */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';

export const PROJECT_ID = 'dsa-forge-rules-test';
const OWNER = 'synthetic-owner-uid';
const OTHER = 'synthetic-other-uid';

const paths = {
  profile: (uid: string) => `users/${uid}`,
  settings: (uid: string) => `users/${uid}/meta/settings`,
  course: (uid: string) => `users/${uid}/courses/python`,
  code: (uid: string) => `users/${uid}/code/python__two-sum`,
};

let testEnv: Awaited<ReturnType<typeof initializeTestEnvironment>>;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: readFileSync('firestore.rules', 'utf8'),
    },
  });
});

after(async () => {
  await testEnv.cleanup();
});

function firestoreAs(uid: string | null) {
  return (uid ? testEnv.authenticatedContext(uid) : testEnv.unauthenticatedContext()).firestore();
}

async function assertFails(promise: Promise<unknown>) {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  assert.ok(err, 'expected the operation to be denied');
  assert.match(String(err), /PERMISSION_DENIED|permission/i, `unexpected error: ${String(err)}`);
}

async function assertSucceeds(promise: Promise<unknown>) {
  await assert.doesNotReject(promise);
}

describe('firestore rules: owner access under users/{uid}', () => {
  for (const area of ['profile', 'settings', 'course', 'code'] as const) {
    it(`owner can write and read their own ${area} document`, async () => {
      const db = firestoreAs(OWNER);
      const ref = doc(db, paths[area](OWNER));
      await assertSucceeds(setDoc(ref, { json: '{}', probe: area }));
      await assertSucceeds(updateDoc(ref, { probe: `${area}-updated` }));
      const snap = await getDoc(ref);
      assert.ok(snap.exists());
      await assertSucceeds(deleteDoc(ref));
    });
  }
});

describe('firestore rules: anonymous access is denied', () => {
  for (const area of ['profile', 'settings', 'course', 'code'] as const) {
    it(`anonymous cannot read or write the ${area} document`, async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), paths[area](OWNER)), { json: '{}' });
      });
      const db = firestoreAs(null);
      const ref = doc(db, paths[area](OWNER));
      await assertFails(getDoc(ref));
      await assertFails(setDoc(ref, { json: '{}' }));
      await assertFails(updateDoc(ref, { probe: 1 }));
      await assertFails(deleteDoc(ref));
    });
  }
});

describe('firestore rules: cross-account access is denied', () => {
  for (const area of ['profile', 'settings', 'course', 'code'] as const) {
    it(`another signed-in user cannot read or write the owner's ${area} document`, async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), paths[area](OWNER)), { json: '{}' });
      });
      const db = firestoreAs(OTHER);
      const ref = doc(db, paths[area](OWNER));
      await assertFails(getDoc(ref));
      await assertFails(setDoc(ref, { json: '{}' }));
      await assertFails(updateDoc(ref, { probe: 1 }));
      await assertFails(deleteDoc(ref));
    });

    it(`the owner's data does not leak through the other account's mirrored ${area} path`, async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), paths[area](OWNER)), { json: '{"secret": true}' });
      });
      const snap = await getDoc(doc(firestoreAs(OTHER), paths[area](OTHER)));
      assert.equal(snap.exists(), false);
    });
  }
});
