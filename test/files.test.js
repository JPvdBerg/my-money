// Checks on the files themselves: things that go wrong only once the app is on your phone.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import {html} from '../js/html.js';
import {ahead, home, budget, bills, category, flow, income, others, goal, payments, planning, rules, settings, sort, spending, totals, unplanned} from '../js/pages.js';
import {DRAWERS} from '../js/drawers.js';
import {forecast} from '../js/engine.js';
import {makeBook} from '../js/book.js';
import {keptFiles, stamped} from '../stamp.mjs';
import {example, fromBank, PAID, row} from './made-up.js';

const read = name => readFile(new URL('../' + name, import.meta.url), 'utf8');

test('sw.js keeps every file the app needs', async () => {
    const real = ['index.html', 'manifest.webmanifest'];
    for (const folder of ['js', 'css', 'icons']) real.push(...(await readdir(new URL('../' + folder, import.meta.url))).map(name => folder + '/' + name));
    assert.deepEqual((await keptFiles()).sort(), real.sort());
});

test('sw.js has a new version (if this fails: npm run stamp)', async () => {
    const plain = text => text.replaceAll('\r', '');
    assert.equal(plain(await read('sw.js')), plain(await stamped()));
});

test('the security rules in the page fit the Firebase we use, and the addresses are relative', async () => {
    const page = await read('index.html');
    assert.match(page, /Content-Security-Policy/);
    assert.doesNotMatch(page, /(src|href)="\//); // the app lives in a folder on GitHub Pages
    assert.match(await read('js/cloud.js'), /https:\/\/www\.gstatic\.com\/firebasejs\/\d+\.\d+\.\d+\//);
});

test('names from the bank can never become code', () => {
    assert.equal(String(html`<b title="${'"'}">${'<script>'}</b>`), '<b title="&quot;">&lt;script&gt;</b>');
});

test('every page and drawer can be drawn, with and without data', () => {
    const nasty = row('2030-06-03', '<img src=x onerror=alert(1)>', -10);
    const full = example({rows: [...fromBank(1000, PAID, ['2030-06-01', 'WHO KNOWS', -250]), nasty]});
    for (const {docs, today} of [full, {docs: {}, today: '2030-06-03'}, {...full, today: '2030-06-25'}]) {
        const book = makeBook(docs, today);
        const c = {docs, book, now: forecast(book), params: {}, view: 0, search: {text: '', all: false, sort: 'new'}, store: {name: null}, fresh: null};
        const drawn = [home, spending, budget, goal, bills, flow, income, others, unplanned, payments, ahead, planning, sort, settings, rules, totals].map(page => String(page(c)));
        for (const view of [1, 2, 3]) drawn.push(String(home({...c, view})));
        for (const pay of book.pays) for (const page of [spending, budget, bills, flow, income, others, unplanned]) drawn.push(String(page({...c, params: {pay: pay.start}})));
        const names = ['Nothing at all', ...book.rows.map(r => r.category), ...book.budgets.map(b => b.category)];
        for (const name of names) for (const pay of book.pays) drawn.push(String(category({...c, params: {name, pay: pay.start}})));
        for (const data of [{}, {kind: 'payday'}, {kind: 'save'}]) drawn.push(String(DRAWERS.entry(c, data)));
        for (const pay of book.coming) {
            drawn.push(String(planning({...c, params: {pay: pay.start}})), String(DRAWERS.working(c, {pay: pay.start})));
            for (const [type, records] of [['budget', book.budgets], ['income', book.incomes], ['saving', [book.saving]]]) {
                for (const id of [undefined, ...records.map(record => record.id)]) for (const scope of ['once', 'on']) drawn.push(String(DRAWERS.budget(c, {type, id, scope, pay: pay.start})));
            }
        }
        for (const name of ['have', 'pick-budget', 'incomes', 'working', 'budget', 'paydays', 'goal', 'finish', 'import', 'backup']) drawn.push(String(DRAWERS[name](c, {})));
        for (const category of ['', 'Food']) for (const kind of ['everyday', 'bill']) drawn.push(String(DRAWERS.budget(c, {category, kind})));
        for (const pay of book.pays) drawn.push(String(DRAWERS.working(c, {pay: pay.start})));
        for (const date of [today, '2030-06-01', '2030-06-05', '2030-06-25']) drawn.push(String(DRAWERS.day(c, {date})));
        for (const other of book.rows) drawn.push(String(DRAWERS[other.typed ? 'entry' : 'payment'](c, {id: other.id})));
        for (const b of book.budgets) drawn.push(String(DRAWERS.budget(c, {id: b.id})), String(DRAWERS.entry(c, {bill: b.id, due: ''})));
        for (const text of drawn) {
            assert.doesNotMatch(text, /undefined|NaN|\[object|<img/);
        }
    }
});

test('on payday, before the salary is in, nothing says that you are over', () => {
    const {docs} = example();
    const page = today => { const book = makeBook(docs, today); return String(budget({docs, book, now: forecast(book), params: {}, view: 0, store: {name: null}})); };
    assert.match(page('2030-06-25'), /not in yet[^]*I was paid/);
    assert.doesNotMatch(page('2030-06-25'), /more than came in/);
    assert.doesNotMatch(page('2030-06-03'), /not in yet/);
});
