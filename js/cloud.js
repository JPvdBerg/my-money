// Keeps your data in Firestore, a database from Google, so your phone and your computer show
// the same. Firestore also keeps a copy on the device. The app opens without a signal, and
// what you add then is sent as soon as there is one.
//
// Everyone who signs in has a folder of their own. firestore.rules keeps others out of it. Only
// whoever owns the Firebase project can see everything, in the Firebase console.

import {firebaseConfig} from './firebase-config.js';
import {arrived, forgetCopy, sharedFile} from './store.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/'; // sw.js keeps a copy of this version

/** True once firebase-config.js is filled in. Until then the app uses store.js. */
export const isCloudReady = Boolean(firebaseConfig.projectId);

/**
 * @param isKnown you were signed in the last time. On a phone, getAuth() fetches everything for the
 *     sign-in window before it says who you are. If you don't need that window, this leaves it out.
 */
export async function connect(isKnown) {
    const [{initializeApp}, auth, db] = await Promise.all(
        ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map(file => import(SDK + file)));
    const app = initializeApp(firebaseConfig);
    const session = !isKnown ? auth.getAuth(app)
        : auth.initializeAuth(app, {persistence: [auth.indexedDBLocalPersistence, auth.browserLocalPersistence, auth.browserSessionPersistence]}); // where getAuth() looks too
    const database = db.initializeFirestore(app, {
        localCache: db.persistentLocalCache({tabManager: db.persistentMultipleTabManager()}),
    });

    let isLeaving = false;

    return {
        /** Calls back with the store of whoever is signed in, or with null. */
        whoIsThere: callback => auth.onAuthStateChanged(session, user => isLeaving || callback(user && storeFor(user))),
        // A pop-up and not a redirect: phones block redirects to another address on sign-in.
        signIn: () => auth.signInWithPopup(session, new auth.GoogleAuthProvider()),
    };

    function storeFor(user) {
        const documents = db.collection(database, 'users', user.uid, 'data');
        let stop = () => {};
        return {
            name: user.displayName ?? 'You',
            uid: user.uid,
            listen(callback, onError) {
                stop = db.onSnapshot(documents, {includeMetadataChanges: true}, snapshot => {
                    const docs = Object.fromEntries(snapshot.docs.map(doc => [doc.id, doc.data()]));
                    callback(docs, {waiting: snapshot.metadata.hasPendingWrites, offline: snapshot.metadata.fromCache});
                }, onError);
            },
            /** All or nothing. The screen changes at once, the promise ends when it is safe. */
            save(changes) {
                const batch = db.writeBatch(database);
                for (const [name, own] of Map.groupBy(changes, change => change.doc)) {
                    const records = Object.fromEntries(own.map(({id, value}) => [id, value ?? db.deleteField()]));
                    // mergeFields: replace these records and leave the others in the document alone.
                    batch.set(db.doc(documents, name), records,
                        {mergeFields: Object.keys(records).map(id => new db.FieldPath(id))});
                }
                return batch.commit();
            },
            async leave() {
                isLeaving = true;
                stop();
                forgetCopy();
                arrived(user.uid, Infinity); // nothing stays in the queue either
                await sharedFile(); // nor a statement that you shared
                await auth.signOut(session);
                await db.terminate(database);
                await db.clearIndexedDbPersistence(database); // nothing stays behind on this device
                location.reload();
            },
        };
    }
}
