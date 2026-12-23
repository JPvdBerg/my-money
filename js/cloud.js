// Keeps your data in Firestore, a database from Google, so your phone and your computer show
// the same. Firestore also keeps a copy on the device. The app opens without a signal, and
// what you add then is sent as soon as there is one.
//
// Everyone who signs in has a folder of their own. firestore.rules keeps others out of it. Only
// whoever owns the Firebase project can see everything, in the Firebase console.

import {firebaseConfig} from './firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/';

/** True once firebase-config.js is filled in. Until then the app uses store.js. */
export const isCloudReady = Boolean(firebaseConfig.projectId);

export async function connect() {
    const [{initializeApp}, auth, db] = await Promise.all(
        ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map(file => import(SDK + file)));
    const app = initializeApp(firebaseConfig);
    const session = auth.getAuth(app);
    const database = db.initializeFirestore(app, {
        localCache: db.persistentLocalCache({tabManager: db.persistentMultipleTabManager()}),
    });

    return {
        /** Calls back with the store of whoever is signed in, or with null. */
        whoIsThere: callback => auth.onAuthStateChanged(session, user => callback(user && storeFor(user))),
        // A pop-up and not a redirect: phones block redirects to another address on sign-in.
        signIn: () => auth.signInWithPopup(session, new auth.GoogleAuthProvider()),
    };

    function storeFor(user) {
        const documents = db.collection(database, 'users', user.uid, 'data');
        let stop = () => {};
        return {
            name: user.displayName ?? 'You',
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
                stop();
                await auth.signOut(session);
                await db.terminate(database);
                await db.clearIndexedDbPersistence(database); // nothing stays behind on this device
                location.reload();
            },
        };
    }
}
