// Where your data lives. There are two places, and the rest of the app can't tell which one
// it is talking to, because both have the same three functions:
//
//     listen(callback)   calls back with all documents, now and whenever they change
//     save(changes)      saves a list of changes, see changes.js
//     leave()            signs out and removes the data from this device
//
// This one keeps everything in this browser only. cloud.js is the one that syncs.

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
