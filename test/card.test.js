// The credit card: what you owe follows your repayments, and the plan says when it is gone.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeBook} from '../js/book.js';
import {applied, cardAfterImport, saveCard, saveEntry, saveImport, saveThisTime} from '../js/changes.js';
import {cardAhead, leastOf, paidOffOn, plannedOff} from '../js/card.js';
import {budgetsIn, forecast, planFor, timesOf} from '../js/engine.js';
import {planImport} from '../js/bank.js';
import {FORMS} from '../js/forms.js';
import {DRAWERS, effectOfCard, effectOfPlan} from '../js/drawers.js';
import {card as cardPage, home, planning} from '../js/pages.js';
import {warnings} from '../js/warnings.js';
import {bill, everyday, example, fromBank, PAID, R, row} from './made-up.js';

const CARD = {limit: R(15000), before: R(12000), from: '2030-06-03', rate: 21.25, category: 'Card'};
const start = (more = {}, card = CARD, today) => example({card, budgets: [everyday('Card', 5000)], rules: [['CARDPAY', 'Card']], ...more}, today);
const context = ({docs, book}) => ({docs, book, now: forecast(book), params: {}, view: 0, store: {name: null}, back: {href: '#/home', title: 'Home'}, fresh: null});
const again = (docs, changes, today = '2030-06-03') => { const after = applied(docs, changes); return {docs: after, book: makeBook(after, today)}; };
const pay = (book, amount, date = book.today) => saveEntry(book, {date, text: 'Card', amount: -R(amount), category: 'Card'});

test('what you owe goes down with every repayment since the day you said it', () => {
    const {docs, book} = start({rows: fromBank(1000, PAID, ['2030-05-28', 'CARDPAY', -900])});
    assert.equal(book.card.owed, R(12000)); // the one before that day was in the number already
    assert.equal(again(docs, pay(book, 2000)).book.card.owed, R(10000));
    assert.equal(again(docs, pay(book, 13000)).book.card.owed, 0);
    assert.equal(example().book.card, null);
});

test('at every payday the interest comes on top and your repayment goes off', () => {
    const steps = cardAhead(start().book).slice(1); // the first one is what is left to pay before payday
    // 7,000 left. 22 days: 7000 x 21.25% x 22 / 365 = 89.66
    assert.deepEqual(steps.map(step => [step.date, step.interest, step.amount, step.owed]), [['2030-06-25', 8966, R(5000), 208966], ['2030-07-25', 3650, 212616, 0]]);
    assert.equal(paidOffOn(steps), '2030-07-25');
});

test('without a plan it counts on the least FNB asks: 5%, rounded up to a whole rand', () => {
    assert.equal(leastOf(R(8123.45)), R(407));
    assert.equal(leastOf(R(8123.45), 7), R(102)); // paid every week: a quarter of it
    assert.equal(leastOf(R(40)), R(40));          // a small rest goes at once
    const {book} = start({budgets: []});
    const steps = cardAhead(book);
    assert.deepEqual([steps[0].date, steps[0].planned, steps[0].amount], ['2030-06-25', 0, R(608)]); // 12,153.70 x 5%
    assert.ok(steps.length > 100 && paidOffOn(steps) > '2040-01-01'); // it ends, but it takes ages
});

test('a repayment you leave out still costs you the least, and the plan of that payday counts it', () => {
    const app = start();
    const [, june] = timesOf(app.book, 'budget', app.book.budgets[0]);
    const {docs, book} = again(app.docs, saveThisTime(app.book, june, {skip: true}));
    const [before, after] = [app.book, book].map(book => planFor(book, book.coming[0]));
    const least = cardAhead(book)[1].amount;
    assert.equal(before.card, 0); // your own plan is enough
    assert.deepEqual([after.card, after.inBudgets, after.left], [least, least, before.left + R(5000) - least]);
    assert.match(String(planning({...context({docs, book}), params: {pay: '2030-06-25'}})), /The least FNB asks/);
    assert.match(String(DRAWERS.working(context({docs, book}), {pay: '2030-06-25'})), /the least FNB asks/);
    // Once it is paid off nobody asks for anything.
    const free = again(docs, saveCard(book, {limit: R(15000), owed: 0, rate: null, category: 'Card'})).book;
    assert.equal(planFor(free, free.coming[0]).card, 0);
});

test('a repayment that is lower than the interest never gets you there', () => {
    const {docs, book} = start({budgets: [everyday('Card', 100)]});
    const steps = cardAhead(book);
    assert.equal(paidOffOn(steps), null);
    assert.ok(steps.every(step => Number.isSafeInteger(step.owed)));
    const page = String(cardPage(context({docs, book})));
    assert.match(page, /Not with this plan/);
    assert.match(page, /FNB asks R/);
    assert.equal([...page.matchAll(/class="stack"/g)].length, 25); // now, and two years of it
    assert.equal(paidOffOn(cardAhead(book, R(4000))), '2030-09-25'); // trying something else changes nothing
    assert.equal(paidOffOn(cardAhead(book)), null);
});

test('without interest it is only a subtraction, and a bill works as well as a budget', () => {
    const {book} = start({budgets: [bill('Card', 4000, 27)], rows: fromBank(1000, PAID, ['2030-05-27', 'CARDPAY', -4000])}, {...CARD, rate: 0});
    assert.equal(plannedOff(book, book.pay), 0); // this one is paid
    assert.deepEqual(cardAhead(book).map(step => [step.date, step.amount, step.owed]), [['2030-06-25', R(4000), R(8000)], ['2030-07-25', R(4000), R(4000)], ['2030-08-25', R(4000), 0]]);
});

test('paying it all at once, or more than you planned, is never too much', () => {
    const {docs, book} = start();
    const line = book => budgetsIn(book, book.pay).everyday[0];
    for (const amount of [4900, 7000]) {
        const after = again(docs, pay(book, amount)).book;
        assert.deepEqual([line(after).over, line(after).tooFast, warnings(after).filter(w => w.category).length], [0, false, 0]);
    }
});

test('saying what you owe: what you paid today is in it, and it goes on from there', () => {
    const {docs, book} = start();
    const paid = again(docs, pay(book, 2000));
    const said = again(paid.docs, saveCard(paid.book, {limit: R(15000), owed: R(10400), rate: 20, category: 'card'}));
    assert.equal(said.book.card.owed, R(10400));
    assert.equal(said.book.card.category, 'Card'); // your own spelling
    assert.equal(again(said.docs, pay(said.book, 400)).book.card.owed, R(10000));
    // Only another limit: then it still counts from the day you said it.
    const later = makeBook(said.docs, '2030-06-20');
    assert.equal(saveCard(later, {limit: R(9000), owed: R(10400), rate: 20, category: 'Card'})[0].value.from, '2030-06-03');
    assert.equal(saveCard(later, {limit: R(9000), owed: R(9999), rate: 20, category: 'Card'})[0].value.from, '2030-06-20');
});

test('the file from FNB never takes the same repayment off twice', () => {
    const FILE = (...rows) => rows.map(([date, text, amount], i) => ({date, text, amount: R(amount), balance: R(5000 - i)}));
    const load = ({docs, book}, ...rows) => {
        const plan = planImport(book, FILE(...rows)), changes = saveImport(plan);
        return again(docs, [...changes, ...cardAfterImport(docs, book, changes)], '2030-06-08').book.card.owed;
    };
    const app = start();
    // Paid this morning, and then you said what you still owe: that was in it.
    assert.equal(load(app, ['2030-06-03', 'CARDPAY', -3000]), R(12000));
    // Said first, and then paid and typed it in: the bank's version takes its place.
    const typed = again(app.docs, pay(app.book, 3000));
    assert.equal(typed.book.card.owed, R(9000));
    assert.equal(load(typed, ['2030-06-03', 'CARDPAY', -3000]), R(9000));
    // One from later just counts.
    const later = {docs: app.docs, book: makeBook(app.docs, '2030-06-08')};
    assert.equal(load(later, ['2030-06-03', 'CARDPAY', -3000], ['2030-06-06', 'CARDPAY', -1000]), R(11000));
});

test('the form reads what FNB writes, and every answer says when it is paid off', () => {
    const {docs, book} = start({}, undefined);
    const form = values => { const data = new FormData(); Object.entries({owed: '', limit: '15000', rate: '', category: '', ...values}).forEach(pair => data.append(...pair)); return data; };
    const said = FORMS.card({docs, book}, form({owed: 'R-12,000.50', category: 'Card'}));
    assert.deepEqual(said.changes[0].value, {limit: R(15000), before: R(12000.5), from: '2030-06-03', rate: null, category: 'Card'});
    assert.match(effectOfCard({docs, book}, said.changes).text, /paid off on/);
    for (const wrong of [{}, {owed: '5', limit: '0'}, {owed: '5', rate: 'x'}, {owed: '5', category: 'Savings'}]) assert.ok(FORMS.card({docs, book}, form(wrong)).mistake);
    const own = start(), c = context(own);
    const [, june] = timesOf(own.book, 'budget', own.book.budgets[0]);
    assert.match(effectOfPlan(c, saveThisTime(own.book, june, {once: R(9000)}), {pay: june.pay, category: 'Card'}).text, /card is then paid off on [^.]*25 June?/);
    const entry = new FormData(); Object.entries({amount: '13000', kind: 'out', when: '2030-06-03', newCategory: '', category: 'Card', text: 'Card'}).forEach(pair => entry.append(...pair));
    const poor = FORMS.entry(c, entry);
    assert.match(poor.message, /short/); // bad news first
});

test('Home only shows a card with something on it, and then the page says it is paid off', () => {
    const {docs, book} = start();
    assert.match(String(home(context({docs, book}))), /#\/card[^]*R12,000/);
    const done = again(docs, saveCard(book, {limit: R(15000), owed: 0, rate: null, category: 'Card'}));
    assert.doesNotMatch(String(home(context(done))), /#\/card/);
    assert.match(String(cardPage(context(done))), /Paid off/);
    assert.match(String(cardPage(context(example()))), /Add my card/);
});
