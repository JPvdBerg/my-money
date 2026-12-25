// Checks on the files themselves: things that go wrong only once the app is on your phone.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import {html} from '../js/html.js';
import * as others from '../js/pages.js';
import * as savings from '../js/savings-screens.js';
import {allAhead} from '../js/together.js';
import {DRAWERS} from '../js/drawers.js';
import {regularIn} from '../js/regular.js';
import {BUTTONS} from '../js/forms.js';
import {forecast} from '../js/engine.js';
import {askedIn} from '../js/card.js';
import {makeBook} from '../js/book.js';
import {keptFiles, stamped} from '../stamp.mjs';
import {bill, daily, everyday, example, fromBank, PAID, R, row} from './made-up.js';

const {ahead, allTogether, card, compare, home, budget, bills, category, flow, income, others: besides, paidWith, payments, planning, regular, rules, settings, sort, spending, totals, unplanned} = others, {goal, pot, prospect} = savings;
const pages = {ahead, together: allTogether, card, compare, home, budget, bills, category, flow, income, others: besides, with: paidWith, payments, planning, regular, rules, settings, sort, spending, totals, unplanned, goal, pot};
const PAYDAYS = ['2030-05-24', '2030-06-25', '2030-07-25'];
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

test('you find a payment by its shop, or by what it cost', () => {
    const {book} = example({rows: [...fromBank(1000, PAID, ['2030-05-20', 'PURCH BIKE BELL 400345******0000', -99.5], ['2030-06-01', 'PURCH CORNER SPAR 400345******0000', -345.28]), row('2030-06-02', 'Lunch for 2', -60)]});
    const find = (text, all = false) => String(others.foundPayments({book, params: {}, search: {text, all, big: false}}));
    for (const text of ['345', '345.28', 'R345', 'spar']) assert.match(find(text), /1 payment<(?=[^]*Corner Spar)/, text); // and not every payment with that card
    assert.match(find('346'), /Nothing like that/);
    assert.match(find('345.2'), /Nothing like that/);
    assert.match(find('bell'), /1 payment at other paydays/); // it is there, only not in these days
    assert.match(find('99.50', true), /1 payment</);
});

test('the icon on your home screen: hold it to add a payment, or share a statement with it', async () => {
    const {shortcuts, share_target: share} = JSON.parse(await read('manifest.webmanifest')), app = await read('js/app.js');
    assert.equal(shortcuts[0].url, './#/home?add=out');
    assert.match(app, /get\('add'\)/);
    assert.equal(share.action, './share');
    assert.equal(share.params.files[0].name, 'file');
    for (const kind of ['.csv', '.zip', 'text/csv', 'application/zip']) assert.ok(share.params.files[0].accept.includes(kind));
    assert.match(await read('sw.js'), /get\('file'\)/);
});

test('names from the bank can never become code', () => {
    assert.equal(String(html`<b title="${'"'}">${'<script>'}</b>`), '<b title="&quot;">&lt;script&gt;</b>');
});

test('every page and drawer can be drawn, with and without data', () => {
    const nasty = row('2030-06-03', '<img src=x onerror=alert(1)>', -10);
    const full = example({rows: [...fromBank(1000, PAID, ['2030-06-01', 'WHO KNOWS', -250]), nasty]});
    const owed = {limit: 1500000, before: 1200000, from: '2030-06-01', rate: null, category: 'Card'};
    const days = {statementDay: 28, dueDay: 22}, last = {made: '2030-05-28', due: '2030-06-22', least: 60000};
    const withCard = [{}, {rate: 0}, {before: 1600000}, {before: 0}, {category: 'Fuel'}, {category: 'Rent'}, {...days, last}, {...days, last: null, category: 'Fuel'}, {...days, last: {...last, least: 0}}].map(other => example({card: {...owed, ...other}}));
    const fromFar = ['2030-03-09', '2030-04-08', '2030-05-08'].flatMap(date => [[date, '<img src=x> TUNES', -60], [date, '#INT PYMT FEE-<IMG', -2], [date, 'GYM', -300]]);
    const monthly = [{}, {budgets: [bill('Gym', 300, 9)]}, {budgets: [everyday('Fun', 500)]}].map(more => example({rows: fromBank(5000, ...fromFar, PAID), rules: [['GYM', 'Gym'], ['TUNES', 'Fun']], ...more}));
    const hair = [{}, {limits: [{category: 'Hair <img>', amount: R(20)}]}, {limits: [{category: 'Hair <img>', amount: R(200)}], inside: undefined}].map(more => example({rows: [...fromBank(1000, PAID), row('2030-06-01', 'Shampoo', -89, {chosen: 'Hair <img>'}), row('2030-06-01', 'Food', -300, {chosen: 'Groceries'})],
        budgets: [{...daily('Groceries', 100), shared: ['Hair <img>'], inside: true, ...more}, everyday('Fuel', 1500)]}));
    for (const {docs, today} of [full, ...hair, ...monthly, {docs: {}, today: '2030-06-03'}, {...full, today: '2030-06-25'}, ...withCard, ...['2030-06-08', '2030-06-25', '2031-07-01'].map(day => everything(day))]) {
        const book = makeBook(docs, today);
        const c = {docs, book, now: forecast(book), params: {}, view: 0, search: {text: '', all: false, big: false}, back: {href: '#/home', title: 'Home'}, store: {name: null}, fresh: null};
        const drawn = [home, spending, budget, goal, bills, flow, income, besides, unplanned, payments, ahead, planning, card, sort, settings, rules, totals, regular, compare].map(page => String(page(c)));
        for (const one of regularIn(book)) drawn.push(String(DRAWERS.regular(c, {words: one.words})));
        if (book.card) for (const [name, data] of [['paid-off', {}], ['interest', {}], ['kept-card', {}], ['entry', {kind: 'move', to: 'card'}], ['entry', {kind: 'out', from: 'card'}]]) drawn.push(String(DRAWERS[name](c, data)));
        for (const show of ['card', 'pots', 'repaid']) drawn.push(String(paidWith({...c, params: {show}})));
        for (const one of book.pots) {
            const {id} = one;
            drawn.push(String(pot({...c, params: {id}})), String(prospect(c, id, '2032-01-01')), '<p class="block">' + savings.finish(c, one, 50000) + '</p>');
            for (const name of ['pot', 'close-pot', 'prospect', 'finish', 'pot-interest', 'spend']) drawn.push(String(DRAWERS[name](c, {id, pot: id})));
            for (const {id: item, bought} of one.spends) drawn.push(String(DRAWERS.spend(c, {pot: id, id: item})), !bought ? String(DRAWERS.entry(c, {kind: 'out', from: id, plan: item})) : '');
            for (const data of [{kind: 'move', to: id}, {kind: 'move', from: id, amount: '5000'}, {kind: 'out', from: id}, {kind: 'in', into: id, source: 'Interest'}]) drawn.push(String(DRAWERS.entry(c, data)));
        }
        for (const pay of [...book.pays, ...book.coming]) for (const bill of askedIn(book, pay)) drawn.push(String(DRAWERS.minimum(c, {pay: pay.start, due: bill.due ?? ''})));
        for (const search of [{text: 'spar', all: true, big: true}, {text: 'not there', all: true, big: false}]) drawn.push(String(payments({...c, search})));
        for (const view of [1, 2, 3]) drawn.push(String(home({...c, view})));
        for (const pay of book.pays) for (const page of [spending, budget, bills, flow, income, besides, unplanned]) drawn.push(String(page({...c, params: {pay: pay.start}})));
        const names = ['Nothing at all', ...book.rows.map(r => r.category), ...book.budgets.map(b => b.category)];
        for (const name of names) for (const pay of book.pays) drawn.push(String(category({...c, params: {name, pay: pay.start}})));
        for (const data of [{}, {kind: 'payday'}, {kind: 'move'}]) drawn.push(String(DRAWERS.entry(c, data)));
        for (const pay of book.coming) {
            drawn.push(String(planning({...c, params: {pay: pay.start}})), String(DRAWERS.working(c, {pay: pay.start})));
        }
        for (const {pay} of allAhead(book, c.now)) drawn.push(String(DRAWERS.together(c, {pay: pay.start})));
        for (const pay of book.coming) {
            for (const [type, records] of [['budget', book.budgets], ['income', book.incomes], ['saving', book.pots.filter(one => !one.closed)]]) {
                for (const id of [undefined, ...records.map(record => record.id)]) for (const scope of ['once', 'on']) drawn.push(String(DRAWERS.budget(c, {type, id, scope, pay: pay.start})));
            }
        }
        for (const name of ['have', 'pick-budget', 'incomes', 'working', 'budget', 'paydays', 'pot', 'prospect', 'kept-savings', 'card', 'import', 'backup']) drawn.push(String(DRAWERS[name](c, {})));
        drawn.push(String(DRAWERS.rename(c, {category: '<img src=x>'})));
        for (const category of ['', 'Food']) for (const kind of ['everyday', 'bill']) drawn.push(String(DRAWERS.budget(c, {category, kind})));
        for (const pay of book.pays) drawn.push(String(DRAWERS.working(c, {pay: pay.start})));
        for (const date of [today, '2030-06-01', '2030-06-05', '2030-06-25']) drawn.push(String(DRAWERS.day(c, {date})));
        for (const other of book.rows) drawn.push(String(DRAWERS[other.typed ? 'entry' : 'payment'](c, {id: other.id})));
        for (const b of book.budgets.filter(b => !b.fixed)) for (const was of [undefined, ...b.shared ?? []]) drawn.push(String(DRAWERS.inside(c, {id: b.id, was})), String(category({...c, params: {name: was ?? b.category, together: was ? '' : 'yes'}})));
        for (const b of book.budgets) drawn.push(String(DRAWERS.budget(c, {id: b.id})), String(DRAWERS.entry(c, {bill: b.id, due: ''})));
        for (const text of drawn) {
            assert.doesNotMatch(text, /undefined|NaN|\[object|<img/);
            assert.deepEqual(outOfPlace(text), []);
        }
    }
});

/** Someone who uses all of it: a card you buy with, and one of every kind of savings. */
function everything(today, more = {}) {
    const by = (name, amount, account, date = '2030-06-05') => row(date, name, amount, {chosen: name, account});
    return example({
        rows: [...fromBank(1000, PAID, ['2030-05-25', 'FLAT RENT', -8000], ['2030-06-01', 'PURCH CORNER SPAR 400000******0000', -250]),
            by('Groceries', -320.5, 'card'), by('Clothes', -899, 'card'), by('Fuel', -400, 'saving'), {...by('Couch', -2500, 'potSofa'), plan: 'sCouch'}, by('Interest', 41.2, 'potRain'), by('Refund', 60, 'card'),
            {...by('To savings', -700), chosen: 'Savings', pot: 'potRain'}, {...by('Savings moved', -300), chosen: 'Savings', account: 'saving', pot: 'potSofa'}, {...by('From savings', 150), chosen: 'Savings', pot: 'potRain'},
            {...by('Card', -1000), chosen: 'Card', account: 'potRain'}, by('Card', -500)],
        card: {limit: R(15000), before: R(9000), from: '2030-06-03', rate: null, category: 'Card', statementDay: 28, dueDay: 22, last: {made: '2030-05-28', due: '2030-06-22', least: R(450)}},
        goal: {name: 'Bicycle', target: R(10000), monthly: R(1000), before: R(1500), from: '2030-05-01', by: '2030-12-01', spends: [{id: 's1', text: 'Helmet', amount: R(900), date: '2030-07-01', group: 'Safe'}, {id: 's2', text: 'Lights', amount: R(9000), date: '2030-06-20', group: 'Safe', note: 'Front and back'}, {id: 's3', text: 'Bell', amount: R(80), url: 'https://bikes.example/bell'}]},
        pots: {
            potSofa: {name: 'Sofa', target: R(20000), monthly: R(500), before: R(6000), from: '2030-06-01', order: 2, by: '2030-08-01', kind: 'notice', notice: 32, rates: {'2030-06-01': 7.5}, spends: [{id: 'sCouch', text: 'Couch', amount: R(2600), date: '2030-06-06'}, {id: 'sLamp', text: 'Lamp', amount: R(500), date: '2030-07-05'}]},
            potRain: {name: 'Rainy day', monthly: R(300), before: R(40000), from: '2030-06-01', order: 3, keep: true, kind: 'tax-free', rates: {'2030-06-01': 6}, putIn: {year: '2030-03-01', amount: R(45500)}},
            potFixed: {name: 'Locked', before: R(500000), from: '2030-06-01', order: 4, kind: 'fixed', until: '2030-12-31', rates: {'2030-06-01': 8}, spends: [{id: 'sEarly', text: 'Trip', amount: R(5000), date: '2030-09-01'}, ...Array.from({length: 8}, (_, i) => ({id: 'sNo' + i, text: 'Number ' + i, amount: R(10), note: '<b>'}))]},
            potOld: {name: 'Old', before: R(10), from: '2030-05-01', order: 5, closed: '2030-05-20'},
        }, ...more,
    }, today);
}

test('every button of a drawer does something', () => {
    const {docs, book} = everything('2030-06-08'), c = {docs, book, now: forecast(book)};
    for (const [action, data] of [['close-pot', {id: 'saving'}], ['empty-pot', {id: 'potSofa'}], ['reopen-pot', {id: 'potOld'}], ['remove-pot', {id: 'potOld'}], ['remove-spend', {pot: 'potSofa', id: 'sLamp'}],
        ['gave-notice', {pot: 'potSofa', id: 'rest'}], ['save-needed', {pot: 'saving'}]]) {
        const {changes, message} = BUTTONS[action](c, data);
        assert.ok(changes.length > 0 && !/undefined|NaN|null/.test(message + JSON.stringify(changes).replaceAll(':null', '')), action + message);
    }
});

/**
 * Words that lie loose on the background, and buttons that do not look like one. What a page is
 * made of is in blocks.js, and this finds what somebody wrote without it.
 */
function outOfPlace(drawn) {
    const found = [], open = [];
    const isIn = (...kinds) => open.some(({kind}) => kinds.some(one => kind.includes(one)));
    for (const [, end, tag, attributes, words] of drawn.matchAll(/<(\/?)([a-z][a-z0-9]*)([^>]*)>([^<]*)/g)) {
        const kind = (attributes.match(/class="([^"]*)"/)?.[1] ?? '').split(' ');
        if (end) open.pop();
        else if (!attributes.endsWith('/') && !['input', 'br'].includes(tag)) open.push({tag, kind: attributes.includes('id="sheet-title"') ? ['drawer-name'] : kind});
        if (end) continue;
        const looks = {
            button: () => !attributes.includes('class=') || ['quiet', 'danger', 'money', 'tick-box', 'readout', 'figure', 'small'].some(one => kind.includes(one)) || kind[0] === ''
                || (kind.includes('line') && (kind.includes('go') || /role="switch"|data-do=/.test(attributes))), // an arrow, a switch, or an icon
            a: () => kind.includes('line') || kind.includes('round') || isIn('bars', 'money'),
            summary: () => kind.includes('line') || ['rest', 'more-choices'].some(one => open.at(-2).kind.includes(one)),
        }[tag];
        if (looks && !looks()) found.push('does not look like a button: ' + attributes);
        if (words.trim() && !isIn('block', 'strip', 'heading', 'notice', 'actions', 'switcher', 'hidden', 'drawer-name')) found.push('lies loose: ' + words.trim());
    }
    return found;
}

test('on payday, before the salary is in, nothing says that you are over', () => {
    const {docs} = example();
    const page = today => { const book = makeBook(docs, today); return String(budget({docs, book, now: forecast(book), params: {}, view: 0, store: {name: null}})); };
    assert.match(page('2030-06-25'), /not in yet[^]*I was paid/);
    assert.doesNotMatch(page('2030-06-25'), /more than came in/);
    assert.doesNotMatch(page('2030-06-03'), /not in yet/);
});

test('on payday a little money back does not make Spending turn red', () => {
    const rows = fromBank(1000, PAID, ['2030-05-26', 'ENGEN', -300], ['2030-06-25', 'SHOP REFUND', 50], ['2030-06-25', 'ENGEN', -400]);
    const page = (today, more) => { const {docs, book} = example({rows, ...more}, today); return String(spending({docs, book, now: forecast(book), params: {}, view: 0, store: {name: null}})); };
    assert.match(page('2030-06-25'), /R400[^]*not in yet/);
    assert.doesNotMatch(page('2030-06-25'), /is-over|class="gauge"/);
    assert.match(page('2030-06-03'), /class="gauge"/);
});

/** Every row on a page that goes to another page, with the amount in it: [page, params, amount]. */
const taps = drawn => [...drawn.matchAll(/<a class="line[^"]*" href="#\/([^"]*)">(.*?)<\/a>/gs)].map(([, address, inside]) => {
    const [page, query] = address.replaceAll('&amp;', '&').split('?');
    return [page, Object.fromEntries(new URLSearchParams(query)), inside.match(/class="line-amount[^>]*>.*?(R[\d,]+)/s)?.[1]];
}).filter(([, , amount]) => amount);

for (const [says, groceries] of [['', {}], [', with something inside a budget', {shared: ['Clothes'], inside: true}], [', and too much of it', {shared: ['Clothes'], inside: true, limits: [{category: 'Clothes', amount: R(60)}]}]]) test('the number you tap is the big number on the page it opens' + says, () => {
    const {docs} = example({
        rows: fromBank(1000, ['2030-04-20', 'KIOSK', -40.4], ['2030-04-25', 'ACME SALARY', 20000], ['2030-04-26', 'FLAT RENT', -8100], ['2030-05-02', 'ENGEN', -1700.6], ['2030-05-04', 'TOY', -80], PAID,
            ['2030-05-25', 'FLAT RENT', -8000.45], ['2030-05-26', 'ENGEN', -1600.55], ['2030-05-27', 'PURCH CORNER SPAR', -250.49], ['2030-05-28', 'TOY', -300.6], ['2030-05-29', 'KIOSK', -120.7],
            ['2030-05-29', 'CARDPAY', -700.4], ['2030-05-30', 'AUNT', 900.4], ['2030-05-31', 'AUNT', -500.6], ['2030-06-01', 'POT', -750.5], ['2030-06-02', 'HAT', -99.99]),
        rules: [['FLAT RENT', 'Rent'], ['ENGEN', 'Fuel'], ['KIOSK', 'Snacks'], ['TOY', 'Games'], ['AUNT', 'Aunt'], ['POT', 'Savings'], ['HAT', 'Clothes'], ['CARDPAY', 'Card']],
        budgets: [everyday('Card', 3000), bill('Rent', 8000), bill('Wifi', 700.5, 5), everyday('Fuel', 1500), {...daily('Groceries', 100), ...groceries}, {...everyday('Games', 1000), shared: ['Snacks']}],
        leftOut: ['Aunt'], paydays: ['2030-04-25', ...PAYDAYS],
        card: {limit: 1500000, before: 1200050, from: '2030-05-20', rate: null, category: 'Card', statementDay: 12, dueDay: 7, last: {made: '2030-05-12', due: '2030-06-07', least: 60000}},
    });
    let followed = 0, minimums = 0;
    for (const today of ['2030-06-03', '2030-06-25']) { // halfway, and on payday before the salary is in
        const book = makeBook(docs, today);
        const c = {docs, book, now: forecast(book), view: 0, search: {text: '', all: false, big: false}, store: {name: null}, fresh: null};
        const drawn = [home, goal, card, ahead, planning, settings, totals, regular, compare].map(page => String(page({...c, params: {}})));
        for (const pay of book.pays) for (const page of [spending, budget, bills, flow, income, besides, unplanned]) drawn.push(String(page({...c, params: {pay: pay.start}})));
        for (const name of ['Games', 'Groceries']) drawn.push(String(category({...c, params: {name, together: 'yes'}})));
        for (const pay of book.pays) drawn.push(String(category({...c, params: {name: 'Card', pay: pay.start}})));
        for (const [page, params, amount] of drawn.flatMap(taps)) {
            if (page === 'flow') continue; // Last time on Home is about what was left of it
            assert.equal(String(pages[page]({...c, params})).match(/class="figure"[^>]*><span>([^<]*)/)?.[1], amount, today + ' ' + page + ' ' + JSON.stringify(params));
            followed++;
        }
        // The minimum of your card opens a drawer, and that is about the same number.
        for (const [, pay, due, inside] of drawn.join('').matchAll(/data-open="minimum" data-pay="([^"]*)" data-due="([^"]*)">(.*?)<\/button>/gs)) {
            assert.equal(String(DRAWERS.minimum(c, {pay, due})).match(/class="figure"[^>]*><span>([^<]*)/)[1], inside.match(/class="line-amount[^>]*>.*?(R[\d,]+)/s)[1]);
            minimums++;
        }
    }
    assert.ok(followed > 100 && minimums > 4);
});

test('a stretch that is only half on the statement is not in the charts, unless you look at it', () => {
    const {docs, book} = example({rules: [['KIOSK', 'Snacks']], paydays: ['2030-04-25', ...PAYDAYS],
        rows: fromBank(1000, ['2030-04-20', 'KIOSK', -40], ['2030-04-25', 'ACME SALARY', 20000], ['2030-05-02', 'KIOSK', -90], PAID, ['2030-06-01', 'KIOSK', -70])});
    assert.equal(book.pays[0].start, '2030-04-20'); // the statement starts five days before a payday
    const columns = pay => [...String(category({docs, book, now: forecast(book), params: {name: 'Snacks', pay}})).matchAll(/aria-label="([^":]*): R/g)].map(found => found[1]);
    assert.deepEqual(columns('2030-05-24'), ['25 Apr', '24 May']);
    assert.deepEqual(columns('2030-04-20'), ['20 Apr', '25 Apr', '24 May']);
});
