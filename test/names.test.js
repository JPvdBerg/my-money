// Another name for a category: everything comes along, and no number changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {FORMS} from '../js/forms.js';
import {DRAWERS} from '../js/drawers.js';
import {applied, reversed, suggestCategory} from '../js/changes.js';
import {categoryNames, makeBook} from '../js/book.js';
import {budgetsIn, flowIn, forecast, spendingIn} from '../js/engine.js';
import * as pages from '../js/pages.js';
import {bill, everyday, example, fromBank, PAID, R, row} from './made-up.js';

const TODAY = '2030-06-03';
const context = docs => { const book = makeBook(docs, TODAY); return {docs, book, now: forecast(book), params: {}, back: {href: '#/home', title: 'Home'}, store: {name: null}, view: 0, fresh: null}; };
const form = values => { const data = new FormData(); for (const [name, value] of Object.entries(values)) for (const one of [value].flat()) data.append(name, one); return data; };
const start = more => context(example({
    rows: [...fromBank(1000, PAID, ['2030-05-25', 'FLAT RENT', -8000], ['2030-05-28', 'PURCH KFC', -90], ['2030-05-29', 'TOY SHOP', -200], ['2030-06-01', 'PURCH CORNER SPAR', -250], ['2030-06-01', 'AUNT', -500], ['2030-06-02', 'CARDPAY', -700]),
        row('2030-06-02', 'Lunch', -60, {chosen: 'Food'}), row('2030-06-02', 'Hat', -99, {chosen: 'Clothes', account: 'card'})],
    rules: [['FLAT RENT', 'Rent'], ['TOY', 'Fun'], ['AUNT', 'Aunt'], ['CARDPAY', 'Card']], leftOut: ['Aunt'],
    budgets: [bill('Rent', 8000), everyday('Card', 1000), {...everyday('Groceries', 1000), shared: ['Fun']}],
    card: {limit: R(9000), before: R(3000), from: '2030-05-20', rate: null, category: 'Card'}, ...more,
}).docs);
const rename = (c, was, name) => { const result = FORMS.rename(c, form({was, name})); return {...result, c: result.changes && context(applied(c.docs, result.changes))}; };
/** Every number, without the names. */
const numbers = ({book, now}) => {
    const [plan, spent, flow] = [budgetsIn(book, book.pay), spendingIn(book, book.pay), flowIn(book, book.pay)];
    return JSON.stringify([now.free, now.afterBills, now.perDay, now.setAside, now.forCard, book.card.owed, plan.unplanned, plan.everyday.map(line => [line.spent, line.left]).sort(), plan.bills.map(one => one.left), spent.categories.map(one => one.spent), spent.leftOut.map(one => one.moneyOut), flow]);
};

test('any category can get another name, and no number changes', () => {
    const c = start();
    for (const name of categoryNames(c.book)) {
        const {c: after, mistake} = rename(c, name, 'Something new');
        assert.equal(mistake, undefined, name);
        assert.equal(numbers(after), numbers(c), name);
        const names = categoryNames(after.book);
        assert.ok(names.includes('Something new') && !names.includes(name), name);
        assert.match(String(pages.category({...after, params: {name}})), /<h1>Something new<\/h1>/); // you are still on the page with the old name in its address
    }
});

test('the shops the app knows, and what you type, go to the new name', () => {
    const {c} = rename(start(), 'Food', 'Eating out');
    assert.deepEqual(c.book.rows.filter(one => one.category === 'Eating out').map(one => one.text).sort(), ['Lunch', 'PURCH KFC']);
    assert.equal(suggestCategory(c.book, 'KFC', false), 'Eating out');
    const added = context(applied(c.docs, FORMS.entry(c, form({kind: 'out', amount: '10', text: 'Pie', category: 'food', newCategory: '', when: TODAY})).changes));
    assert.equal(added.book.rows.find(one => one.text === 'Pie').category, 'Eating out');
    assert.match(String(pages.rules(c)), /Eating out[^]*STARBUCKS/);
});

test('again another name, back to the old one, and only a capital', () => {
    let {c} = rename(start(), 'Food', 'Eating out');
    ({c} = rename(c, 'Eating out', 'Snacks'));
    assert.deepEqual(c.book.names, [{was: 'Food', now: 'Snacks'}, {was: 'Eating out', now: 'Snacks'}]);
    assert.match(rename(c, 'Fun', 'Eating out').mistake, /old name of Snacks/);
    ({c} = rename(c, 'Snacks', 'Food'));
    assert.equal(c.book.rows.find(one => one.text === 'PURCH KFC').category, 'Food');
    ({c} = rename(c, 'Food', 'FOOD'));
    assert.ok(categoryNames(c.book).includes('FOOD') && !categoryNames(c.book).includes('Food'));
    assert.deepEqual(rename(c, 'FOOD', 'FOOD').changes, []);
});

test('two can become one, if that is clear', () => {
    const c = start(), {c: after, rows, message} = rename(c, 'Clothes', 'food');
    assert.match(rows[0].says, /You have Food already/);
    assert.equal(message, 'Clothes is part of Food now.');
    assert.equal(after.book.rows.filter(one => one.category === 'Food').length, 3);
    assert.equal(after.now.free, c.now.free);
    for (const [was, name, why] of [['Rent', 'groceries', /both have a budget/], ['Fun', 'Groceries', /both have a budget/], ['Food', 'Card', /pay off on your card/], ['Food', 'Aunt', /left out/], ['Food', 'Savings', /means something else/], ['Food', ' ', /Type a name/]]) {
        assert.match(rename(c, was, name).mistake, why, was + ' ' + name);
    }
});

test('undo makes it as if it never happened', () => {
    const c = start(), {changes} = rename(c, 'Food', 'Eating out'), back = applied(applied(c.docs, changes), reversed(c.docs, changes));
    assert.deepEqual(categoryNames(makeBook(back, TODAY)), categoryNames(c.book));
});

test('another name for a budget or a bill takes its payments along', () => {
    const c = start(), [rent, , groceries] = c.book.budgets, pay = c.book.pay.start;
    const bills = FORMS.budget(c, form({type: 'budget', id: rent.id, pay, category: 'Flat', amount: '8000', kind: 'bill', dueDay: ''}));
    const flat = context(applied(c.docs, bills.changes));
    assert.equal(numbers(flat), numbers(c));
    assert.deepEqual(budgetsIn(flat.book, flat.book.pay).bills.map(one => [one.budget.category, one.paid]), [['Flat', true]]);
    const shop = context(applied(c.docs, FORMS.budget(c, form({type: 'budget', id: groceries.id, pay, category: 'Shopping', amount: '1200', kind: 'everyday', sharing: 'yes', shared: 'Fun'})).changes));
    assert.deepEqual(budgetsIn(shop.book, shop.book.pay).everyday.map(line => [line.name, line.limit, line.spent]), [['Shopping and Fun', R(1200), R(450)], ['Card', R(1000), R(700)]]);
    assert.match(FORMS.budget(c, form({type: 'budget', id: rent.id, pay, category: 'Interest', amount: '8000', kind: 'bill'})).mistake, /means something else/);
    // A name that is there already: then only the budget moves to that category, like before.
    assert.ok(!FORMS.budget(c, form({type: 'budget', id: rent.id, pay, category: 'Food', amount: '8000', kind: 'bill'})).changes.some(one => one.id === 'names'));
});

test('a category without a budget has a button for it, and the others have Edit', () => {
    const c = start(), page = name => String(pages.category({...c, params: {name}}));
    assert.match(page('Food'), /data-open="rename" data-category="Food"/);
    assert.match(page('Fun'), /data-open="rename"/); // it shares one, so Edit is on the page of that
    for (const name of ['Rent', 'Card', 'Savings']) assert.doesNotMatch(page(name), /data-open="rename"/, name);
    assert.match(String(DRAWERS.rename(c, {category: 'Food'})), /value="Food"/);
});
