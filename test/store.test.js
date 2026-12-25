// The copy that the app opens with, and what you save before the database is there.
import {beforeEach, test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {arrived, forgetCopy, keepCopy, keptCopy, standIn, waitingFor} from '../js/store.js';

const ME = {uid: 'me', name: 'Me'};
const DOCS = {'2030-06': {a: {text: 'Bread', amount: -2000}}};
const change = (id, value) => ({doc: '2030-06', id, value});
const MILK = change('b', {text: 'Milk', amount: -1500});

let room; // how much fits in the browser
beforeEach(() => {
    const kept = new Map();
    room = Infinity;
    globalThis.localStorage = {
        getItem: key => kept.get(key) ?? null,
        removeItem: key => kept.delete(key),
        setItem(key, value) {
            if (value.length > room) throw new Error('full');
            kept.set(key, value);
        },
    };
});

/** The stand-in, and everything it told the app. */
function opened(copy = {...ME, docs: DOCS}, real = new Promise(() => {})) {
    const store = standIn(copy, real), told = [];
    store.listen((docs, status) => told.push({docs, ...status}));
    return {store, told};
}

test('the app opens with the copy at once', () => {
    assert.equal(keptCopy(), null);
    keepCopy(ME, DOCS);
    assert.deepEqual(keptCopy(), {...ME, docs: DOCS});
    assert.deepEqual(opened(keptCopy()).told, [{docs: DOCS, waiting: false}]);
    forgetCopy();
    assert.equal(keptCopy(), null);
});

test('what you save before the database is there shows at once, and waits on this device', async () => {
    const {store, told} = opened();
    await store.save([MILK]);
    await store.save([change('a', null)]);
    assert.deepEqual(told.at(-1), {docs: {'2030-06': {b: MILK.value}}, waiting: true});
    assert.deepEqual(DOCS['2030-06'].a, {text: 'Bread', amount: -2000}); // the copy it began with stays as it was
    assert.deepEqual(waitingFor('me'), [MILK, change('a', null)]);
    assert.equal(opened().told[0].waiting, true); // also when you closed the app and open it again
    arrived('me', 1);
    assert.deepEqual(waitingFor('me'), [change('a', null)]); // added while the first was on its way
    arrived('me', 1);
    assert.deepEqual(waitingFor('me'), []);
});

test('it never goes to somebody else', async () => {
    assert.deepEqual(waitingFor(undefined), []); // without an account there is never a queue
    await opened().store.save([MILK]);
    assert.deepEqual(waitingFor('you'), []);
    assert.deepEqual(waitingFor(undefined), []);
});

test('without room for a copy there is none, and what could not be saved is not on the screen', async () => {
    keepCopy(ME, DOCS);
    room = 10;
    keepCopy(ME, {...DOCS, more: {}});
    assert.equal(keptCopy(), null); // never something old
    const {store, told} = opened();
    await assert.rejects(store.save([MILK]));
    assert.equal(told.length, 1);
});

test('a damaged copy is the same as none', () => {
    localStorage.setItem('my-money:copy', '{"uid": "me", "do');
    assert.equal(keptCopy(), null);
});

test('signing out waits for the real one, because only that can clear everything', async () => {
    let left = 0;
    await opened(undefined, Promise.resolve({leave: async () => left++})).store.leave();
    assert.equal(left, 1);
});

test('sw.js keeps the version of Firebase that cloud.js asks for', async () => {
    const version = async name => (await readFile(new URL('../' + name, import.meta.url), 'utf8')).match(/firebasejs\/([\d.]+)\//)[1];
    assert.equal(await version('sw.js'), await version('js/cloud.js'));
    assert.match(await readFile(new URL('../sw.js', import.meta.url), 'utf8'), new RegExp(`'my-money-firebase-${await version('js/cloud.js')}'`));
});
