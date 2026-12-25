// What goes off every month: whether the app finds it, and what happens when you make a bill of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {besidesBills, nameForBill, notPlanned, regularIn} from '../js/regular.js';
import {billsIn, forecast} from '../js/engine.js';
import {FORMS} from '../js/forms.js';
import {DRAWERS} from '../js/drawers.js';
import {applied, stopFrom} from '../js/changes.js';
import {makeBook} from '../js/book.js';
import * as pages from '../js/pages.js';
import {bill, everyday, example, fromBank, PAID, R, row} from './made-up.js';

const rows = fromBank(5000, ['2030-03-05', 'PURCH TUNEBOX 400000******0000', -60], ['2030-03-11', 'GYMCO DEBIT 111222', -300], ['2030-03-20', 'PURCH CORNER SPAR 400000******0000', -250],
    ['2030-04-04', 'PURCH TUNEBOX 400000******0000', -60], ['2030-04-05', '#INT PYMT FEE-TUNEB', -1.5], ['2030-04-10', 'GYMCO DEBIT 333444', -300], ['2030-04-18', 'PURCH CORNER SPAR 400000******0000', -260],
    ['2030-05-06', 'PURCH TUNEBOX 400000******0000', -70], ['2030-05-06', '#INT PYMT FEE-TUNEB', -1.75], ['2030-05-10', 'GYMCO DEBIT 555666', -300], ['2030-05-19', 'PURCH CORNER SPAR 400000******0000', -90], ['2030-05-21', 'PURCH CORNER SPAR 400000******0000', -255], PAID,
    ['2030-06-02', 'KIOSK', -20]);
const some = {rows, rules: [['GYMCO', 'Gym'], ['TUNEBOX', 'Fun']], budgets: [bill('Rent', 8000)]};
const names = list => list.map(one => one.name);
const form = values => { const data = new FormData(); for (const [name, value] of Object.entries(values)) data.set(name, value); return data; };
const context = (docs, today = '2030-06-03') => { const book = makeBook(docs, today); return {docs, book, now: forecast(book), params: {}, back: {href: '#/home', title: 'Home'}, store: {name: null}, view: 0, fresh: null}; };

test('it finds what goes off a month apart for about the same amount, and not the shop you just often go to', () => {
    const [gym, tunes, ...more] = regularIn(example(some).book);
    assert.deepEqual([gym.name, tunes.name, more.length], ['Gymco Debit', 'Tunebox', 0]);
    assert.deepEqual([tunes.price, tunes.fee, tunes.cost, tunes.up], [R(70), R(1.75), R(71.75), R(10)]); // the bank's fee belongs to it
    assert.deepEqual([gym.day, gym.next, gym.up, gym.rows.length], [10, '2030-06-10', 0, 3]);
});

test('a place where you happen to eat once a month is not a subscription', () => {
    const meals = fromBank(900, ['2030-03-14', 'PURCH BURGERS', -120], ['2030-04-15', 'PURCH BURGERS', -145], ['2030-05-16', 'PURCH BURGERS', -170]);
    assert.deepEqual(names(regularIn(example({...some, rows: [...rows, ...meals]}).book)), ['Gymco Debit', 'Tunebox']);
});

test('twice is not enough, and what stopped a while ago is gone', () => {
    assert.deepEqual(names(regularIn(example({...some, rows: rows.filter(one => one.date > '2030-04-01')}).book)), []);
    const later = [...rows, ...fromBank(100, ['2030-06-10', 'GYMCO DEBIT 777888', -300], ['2030-06-20', 'KIOSK', -20])];
    assert.deepEqual(names(regularIn(example({...some, rows: later}, '2030-06-21').book)), ['Gymco Debit']);
});

test('what you typed in is only looked at if you paid it with your card, because the bank never says that', () => {
    const typed = account => ['2030-04-08', '2030-05-08', '2030-06-02'].map(date => row(date, 'Cloud', -40, {chosen: 'Fun', account}));
    const card = {limit: R(9000), before: 0, from: '2030-04-01', rate: null, category: 'Card'};
    assert.deepEqual(names(regularIn(example({...some, rows: [...rows, ...typed('card')], card}).book)), ['Gymco Debit', 'Tunebox', 'Cloud']);
    assert.deepEqual(names(regularIn(example({...some, rows: [...rows, ...typed(null)], card}).book)), ['Gymco Debit', 'Tunebox']);
});

test('it knows what is a bill, what has a budget and what is not in your plan', () => {
    const {book} = example({...some, budgets: [bill('Gym', 300, 10), everyday('Fun', 500)]});
    assert.deepEqual([names(besidesBills(book)), names(notPlanned(book))], [['Tunebox'], []]);
    assert.match(String(pages.regular(context(example({...some, budgets: [everyday('Fun', 500)]}).docs))), /R372<[^]*a month[^]*Not in your plan[^]*Gymco Debit[^]*In a budget[^]*Tunebox[^]*Went up R10 · Fun/);
});

test('a bill you stopped with only comes back once it goes off again', () => {
    const {docs, book} = example({...some, budgets: [bill('Rent', 8000), bill('Gym', 300, 10)]}), gym = book.budgets.find(one => one.category === 'Gym');
    const stopped = applied(docs, stopFrom(book, 'budget', gym, book.pay));
    assert.deepEqual(names(notPlanned(makeBook(stopped, '2030-06-03'))), ['Tunebox']);
    const again = {...stopped, '2030-06': {...stopped['2030-06'], again: {...fromBank(100, ['2030-06-10', 'GYMCO DEBIT 9999', -300])[0], order: 99}}};
    assert.deepEqual(names(notPlanned(makeBook(again, '2030-06-11'))), ['Gymco Debit', 'Tunebox']);
});

test('the name is its category, unless there is more in that', () => {
    const {book} = example({...some, rules: [['GYMCO', 'Gym'], ['TUNEBOX', 'Fun'], ['KIOSK', 'Fun']]});
    assert.deepEqual(regularIn(book).map(one => nameForBill(book, one)), ['Gym', 'Tunebox']);
    assert.deepEqual(regularIn(example({...some, rules: []}).book).map(one => nameForBill(book, one)), ['Gymco Debit', 'Tunebox']);
});

test('making a bill of it moves its payments along, also the ones you sorted by hand', () => {
    const mixed = rows.map((one, i) => i === 0 ? {...one, chosen: 'Music'} : one), c = context(example({...some, rows: mixed, rules: [['GYMCO', 'Gym'], ['TUNEBOX', 'Fun'], ['KIOSK', 'Fun']]}).docs);
    const {changes, message} = FORMS.regular(c, form({words: 'TUNEBOX', category: 'Tunes', amount: '70', dueDay: '5'}));
    assert.equal(message, 'Tunes is a bill now: R70 on the 5th.');
    const after = context(applied(c.docs, changes));
    assert.deepEqual(after.book.rows.filter(one => one.category === 'Tunes').length, 3);
    assert.ok(after.book.rows.some(one => one.category === 'Fun')); // the kiosk stays where it was
    assert.deepEqual(billsIn(after.book, after.book.pay).filter(one => one.budget.category === 'Tunes').map(one => [one.due, one.paid, one.left]), [['2030-06-05', false, R(70)]]);
    assert.equal(after.now.free, c.now.free - R(70));
    assert.deepEqual(names(notPlanned(after.book)), ['Gymco Debit']);
});

test('nothing in your plan is overwritten, and a mistake is explained', () => {
    const c = context(example(some).docs), send = more => FORMS.regular(c, form({words: 'TUNEBOX', category: 'Tunes', amount: '70', dueDay: '5', ...more})).mistake;
    assert.equal(send(), undefined);
    assert.match(send({category: 'rent'}), /in your plan already/);
    for (const more of [{category: ' '}, {category: 'Savings'}, {amount: '0'}, {dueDay: '40'}, {words: 'NOT THERE'}]) assert.ok(send(more), JSON.stringify(more));
});

test('where you find it: on Spending, on Bills if something is not planned, and when you add a bill', () => {
    const planned = context(example({...some, budgets: [bill('Rent', 8000), bill('Gym', 300, 10), everyday('Fun', 500)]}).docs), c = context(example(some).docs);
    assert.match(String(pages.spending(planned)), /Every month/);
    assert.doesNotMatch(String(pages.bills(planned)), /Every month/);
    assert.match(String(pages.bills(c)), /Every month[^]*2 not in your plan/);
    assert.match(String(DRAWERS.budget(c, {kind: 'bill'})), /Found on your statement[^]*Gymco Debit/);
    assert.doesNotMatch(String(DRAWERS.budget(c, {kind: 'everyday'})), /Found on your statement/);
    assert.doesNotMatch(String(pages.home(c)), /Add your bills/);
    assert.match(String(pages.home(context(example({...some, budgets: []}).docs))), /Add your bills[^]*2 found/); // you just brought in your first statement
    assert.doesNotMatch(String(pages.spending(context(example().docs))), /Every month/); // nothing found, nothing said
});
