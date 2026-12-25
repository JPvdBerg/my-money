// Where your data lives. There are two places, and the rest of the app can't tell which one
// it is talking to, because they all have the same three functions:
//
//     listen(callback)   calls back with all documents, now and whenever they change
//     save(changes)      saves a list of changes, see changes.js
//     leave()            signs out and removes the data from this device
//
// localStore keeps everything in this browser only. cloud.js is the one that syncs. That one first has
// to ask Google who you are, and until it has an answer the copy at the bottom of this file stands in.

import {applied} from './changes.js';

const KEY = 'my-money:docs';

export function localStore() {
    const read = () => JSON.parse(localStorage.getItem(KEY) ?? '{}');
    let tell = () => {};
    // Another tab saved something.
    window.addEventListener('storage', event => event.key === KEY && tell(read()));
    return {
        name: null,
        listen(callback) {
            tell = callback;
            tell(read());
        },
        async save(changes) {
            localStorage.setItem(KEY, JSON.stringify(applied(read(), changes)));
            tell(read());
        },
        async leave() {
            localStorage.removeItem(KEY);
            tell({});
        },
    };
}

// ---------- The copy that the app opens with ----------
//
// Asking Google who you are takes a second or more on a phone, every time. You don't have to wait for
// that: what the app showed last is kept on this device, and it opens with that. When the database
// answers, whatever is different comes in by itself.

const COPY = 'my-money:copy';       // {uid, name, docs}
const WAITING = 'my-money:waiting'; // {uid, changes}: what you saved before the database was there

function read(key) {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch { // damaged: as if it is not there
        return null;
    }
}

export const keptCopy = () => read(COPY);

export function keepCopy({uid, name}, docs) {
    try {
        localStorage.setItem(COPY, JSON.stringify({uid, name, docs}));
    } catch { // no room for it: then the next time opens slower, but never with something old
        localStorage.removeItem(COPY);
    }
}

export const forgetCopy = () => localStorage.removeItem(COPY);

const SHARED = 'vasbyt-shared'; // sw.js puts a file in here that you share with the app

/** That file, once: after this it is gone from here. Null if there is none. */
export async function sharedFile() {
    const kept = await (await caches.open(SHARED)).match('file');
    await caches.delete(SHARED);
    return kept ? new File([await kept.blob()], decodeURIComponent(kept.headers.get('name'))) : null;
}

/** What still has to go to the database of this person. */
export function waitingFor(uid) {
    const waiting = read(WAITING);
    return waiting && waiting.uid === uid ? waiting.changes : [];
}

/** The first so many are in the database now. Another tab may have added more in the meantime. */
export function arrived(uid, count) {
    const changes = waitingFor(uid).slice(count);
    if (changes.length) localStorage.setItem(WAITING, JSON.stringify({uid, changes}));
    else localStorage.removeItem(WAITING);
}

/**
 * Stands in for the database until that is there. What you save goes in a queue on this device, so it
 * is safe if you close the app right away. Every change has its own id, so sending it twice does no harm.
 * @param real a promise of the store of cloud.js
 */
export function standIn({uid, name, docs}, real) {
    let tell = () => {};
    return {
        name, uid,
        listen(callback) {
            tell = callback;
            tell(docs, {waiting: waitingFor(uid).length > 0});
        },
        async save(changes) {
            localStorage.setItem(WAITING, JSON.stringify({uid, changes: [...waitingFor(uid), ...changes]}));
            docs = applied(docs, changes);
            tell(docs, {waiting: true});
        },
        leave: async () => (await real).leave(),
    };
}
