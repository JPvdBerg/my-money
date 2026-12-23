// Someone new, who starts without a statement from the bank.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeBook, isWaitingForPay} from '../js/book.js';
import {applied} from '../js/changes.js';
import {forecast} from '../js/engine.js';
import {BUTTONS, FORMS} from '../js/forms.js';
import {DRAWERS} from '../js/drawers.js';
import * as pages from '../js/pages.js';
import {bill, fromBank, makeDocs, R} from './made-up.js';

const TODAY = '2030-06-03';

/** The app as someone uses it: fill in a form, go to another day, look at a page. */
function newcomer(docs = {}, day = TODAY) {
    const app = {docs, day,
        book: () => makeBook(app.docs, app.day),
        now: () => forecast(app.book()),
        fill(name, values) {
            const form = new FormData();
            Object.entries(values).forEach(([key, value]) => form.append(key, value));
            const result = FORMS[name]({docs: app.docs, book: app.book(), now: app.now()}, form);
            if (result.changes) app.docs = applied(app.docs, result.changes);
            return result;
        },
        page: (name, params = {}) => String(pages[name]({docs: app.docs, book: app.book(), now: app.now(), params, view: 0, search: {text: ''}, back: {href: '#/home', title: 'Home'}, store: {name: null}, fresh: null})),
    };
    return app;
}
const begin = {amount: '5000', payday: '2030-06-25', salary: '20000'};
const spend = (amount, category, more = {}) => ({kind: 'out', amount, text: category, category, newCategory: '', when: 'other', date: TODAY, ...more});

test('three answers are enough to begin', () => {
    const app = newcomer();
    assert.match(app.page('home'), /What do you have until payday/);
    app.fill('start', begin);
    assert.equal(app.now().free, R(5000));
    assert.deepEqual([app.book().pay.start, app.book().pay.end], [TODAY, '2030-06-25']);
    assert.match(app.page('home'), /R5,000.*to spend.*Add your bills.*Add a budget/s);
    assert.equal(isWaitingForPay(app.book()), false);
});

test('a wrong answer is explained, and an overdrawn account is allowed', () => {
    const app = newcomer();
    for (const wrong of [{amount: 'lots'}, {payday: TODAY}, {payday: ''}, {salary: 'much'}]) assert.ok(app.fill('start', {...begin, ...wrong}).mistake);
    app.fill('start', {...begin, amount: '-250', salary: ''});
    assert.equal(app.now().balance, R(-250));
});

test('what you add comes off, and saying again what you have starts the count again', () => {
    const app = newcomer();
    app.fill('start', begin);
    app.fill('entry', spend('300', 'Groceries'));
    app.fill('entry', spend('40', 'Food', {date: '2030-06-01'})); // from before: was already off
    assert.equal(app.now().free, R(4700));
    app.day = '2030-06-05';
    app.fill('start', {amount: '4500'});
    assert.equal(app.now().free, R(4500));
    app.fill('entry', spend('100', 'Fuel', {date: '2030-06-05'}));
    assert.equal(app.now().free, R(4400));
    assert.match(app.page('spending'), /R440<.*spent/s); // the spending all stays
    assert.equal(app.book().pay.start, '2030-06-01');
});

test('money from a friend is not taken for a payday', () => {
    const app = newcomer();
    app.fill('start', begin);
    app.fill('entry', {kind: 'in', amount: '200', source: '', incomeText: 'Friend', when: TODAY});
    assert.equal(app.book().pay.start, TODAY);
    assert.equal(app.now().free, R(5200));
    assert.doesNotMatch(app.page('spending'), /than came in/); // the salary was before the start
});

test('on the next payday the app asks for the salary, and then starts over', () => {
    const app = newcomer();
    app.fill('start', begin);
    app.day = '2030-06-25';
    assert.match(app.page('home'), /I was paid/);
    app.fill('entry', {kind: 'in', amount: '20000', source: 'payday', incomeText: '', when: '2030-06-25'});
    assert.equal(isWaitingForPay(app.book()), false);
    assert.equal(app.now().free, R(25000));
    assert.equal(app.book().pay.start, '2030-06-25');
});

test('the first statement takes over, and brings the paydays from before', async () => {
    const app = newcomer({}, '2030-05-20');
    app.fill('start', {...begin, payday: '2030-06-25'});
    app.day = '2030-06-26';
    const lines = [['2030/04/24', 20000, 21000], ['2030/05/24', 20000, 31000], ['2030/06/25', 20000, 41000], ['2030/06/26', -1000, 40000]];
    const csv = ['Date, Amount, Balance, Description', ...lines.map(([date, amount, balance]) => `${date}, ${amount}.00, ${balance}.00, ${amount > 0 ? 'ACME SALARY' : 'CORNER SHOP'}`)].join('\n');
    const form = new FormData();
    form.append('file', new File([csv], 'made-up.csv'));
    const result = await FORMS.import({docs: app.docs, book: app.book()}, form);
    assert.equal(result.mistake, undefined);
    app.docs = applied(app.docs, result.changes);
    assert.deepEqual(app.book().paydays, ['2030-04-24', '2030-05-24', '2030-06-25']);
    assert.equal(app.now().balance, R(40000));
    assert.equal(app.book().start, null);
});

test('there is something to choose from, but not for someone who has a statement', () => {
    const app = newcomer();
    app.fill('start', begin);
    const c = {docs: app.docs, book: app.book(), now: app.now()};
    assert.match(String(DRAWERS.entry(c, {})), /value="Groceries".*value="Fuel"/s);
    assert.match(String(DRAWERS.budget(c, {kind: 'bill'})), /Medical aid/);
    const docs = makeDocs({rows: fromBank(1000, ['2030-05-24', 'ACME SALARY', 20000]), budgets: [bill('Rent', 8000)]}), book = makeBook(docs, TODAY);
    assert.doesNotMatch(String(DRAWERS.budget({docs, book, now: forecast(book)}, {kind: 'bill'})), /Medical aid/);
});

test('what has no category can be sorted, and everything can be deleted', () => {
    const app = newcomer();
    app.fill('start', begin);
    app.fill('entry', spend('25', '', {text: 'Something'}));
    assert.match(app.page('sort'), /data-open="entry".*Something/s);
    app.docs = applied(app.docs, BUTTONS.erase({docs: app.docs}).changes);
    assert.match(app.page('home'), /What do you have until payday/);
});
