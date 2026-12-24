// The credit card: what you owe follows your repayments, and the plan says when it is gone.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeBook} from '../js/book.js';
import {applied, cardAfterImport, saveCard, saveEntry, saveImport, saveThisTime} from '../js/changes.js';
import {askedIn, cardAhead, leastOf, nextMinimum, plannedOff} from '../js/card.js';
import {budgetsIn, daysUntilPay, forecast, planFor, timesOf} from '../js/engine.js';
import {planImport} from '../js/bank.js';
import {FORMS} from '../js/forms.js';
import {DRAWERS} from '../js/drawers.js';
import {effectOfCard, effectOfPlan} from '../js/effects.js';
import {ahead, bills as billsPage, budget as budgetPage, card as cardPage, category, home, planning} from '../js/pages.js';
import {warnings} from '../js/warnings.js';
import {bill, everyday, example, fromBank, PAID, R} from './made-up.js';

const CARD = {limit: R(15000), before: R(12000), from: '2030-06-03', rate: 21.25, category: 'Card'};
/** The same card, and what its last statement says. */
const STATED = {...CARD, statementDay: 28, dueDay: 22, last: {made: '2030-05-28', due: '2030-06-22', least: R(450)}};
const start = (more = {}, card = CARD, today) => example({card, budgets: [everyday('Card', 5000)], rules: [['CARDPAY', 'Card']], ...more}, today);
const context = ({docs, book}) => ({docs, book, now: forecast(book), params: {}, view: 0, store: {name: null}, back: {href: '#/home', title: 'Home'}, fresh: null});
const again = (docs, changes, today = '2030-06-03') => { const after = applied(docs, changes); return {docs: after, book: makeBook(after, today)}; };
/** The one line of your card on the Budget tab. */
const pot = (book, pay = book.pay) => budgetsIn(book, pay).everyday.find(line => line.repays);
const pay = (book, amount, date = book.today) => saveEntry(book, {date, text: 'Card', amount: -R(amount), category: 'Card'});

test('what you owe goes down with every repayment since the day you said it', () => {
    const {docs, book} = start({rows: fromBank(1000, PAID, ['2030-05-28', 'CARDPAY', -900])});
    assert.equal(book.card.owed, R(12000)); // the one before that day was in the number already
    assert.equal(again(docs, pay(book, 2000)).book.card.owed, R(10000));
    assert.equal(again(docs, pay(book, 13000)).book.card.owed, 0);
    assert.equal(example().book.card, null);
});

test('without a statement every payday counts as one: the interest comes on top and your repayment goes off', () => {
    const {steps, date, interest} = cardAhead(start().book); // the first one is what is left to pay before payday
    // 7,000 left. 22 days: 7000 x 21.25% x 22 / 365 = 89.66
    assert.deepEqual(steps.slice(1).map(step => [step.date, step.amount, step.owed]), [['2030-06-25', R(5000), 208966], ['2030-07-25', 212616, 0]]);
    assert.deepEqual([date, interest], ['2030-07-25', 8966 + 3650]);
});

test('without a plan it counts on the minimum: 5%, rounded up to a whole rand', () => {
    assert.equal(leastOf(R(8123.45)), R(407));
    assert.equal(leastOf(R(8123.45), 7), R(102)); // paid every week: a quarter of it
    assert.equal(leastOf(R(40)), R(40));          // a small rest goes at once
    const {steps, date} = cardAhead(start({budgets: []}).book);
    assert.deepEqual([steps[0].date, steps[0].planned, steps[0].amount], ['2030-06-25', 0, R(608)]); // 12,153.70 x 5%
    assert.ok(steps.length > 100 && date > '2040-01-01'); // it ends, but it takes ages
});

test('if you plan nothing, the minimum still has to be paid: this month and all the ones after it', () => {
    const {docs, book} = start({budgets: [bill('Wifi', 700, 5)]}, STATED);
    const {limit, left, asked: [minimum]} = pot(book);
    assert.deepEqual([limit, left, minimum.due, minimum.left, minimum.paid], [R(450), R(450), '2030-06-22', R(450), false]);
    const now = forecast(book), without = forecast(example({budgets: [bill('Wifi', 700, 5)]}).book);
    assert.deepEqual([now.billsTotal, now.setAside, now.free], [without.billsTotal, R(450), without.free - R(450)]);
    // 25 days over 12,000, and 6 over the 11,550 that is left after 22 June. Then 5% of that.
    const interest = 17466 + 4035, closing = R(11550) + interest;
    const [july] = askedIn(book, book.coming[0]);
    assert.deepEqual([july.statement.made, july.due], ['2030-06-28', '2030-07-22']);
    assert.ok(Math.abs(july.statement.closing - closing) <= 2); // cents, from counting it in parts
    assert.equal(july.left, Math.ceil(closing * 0.05 / 100) * 100);
    assert.deepEqual([planFor(book, book.coming[0]).inBills, planFor(book, book.coming[0]).inBudgets], [R(700), july.left]);
    // You see it with your budgets, in the plan and on its day.
    const c = context({docs, book});
    assert.match(String(budgetPage(c)), /Card[^]*R450<\/span> <small>to pay[^]*Only the minimum by 22 June?/);
    assert.match(String(planning({...c, params: {pay: '2030-06-25'}})), /Card[^]*was R450/);
    assert.deepEqual(daysUntilPay(book, now).filter(day => day.due).map(day => day.date), ['2030-06-05', '2030-06-22']);
    assert.match(String(billsPage(c)), /22 June?, Card minimum R450/); // the ruler
    for (const [pay, due] of [['2030-05-24', '2030-06-22'], ['2030-06-25', '2030-07-22']]) assert.match(String(DRAWERS.minimum(c, {pay, due})), /to pay/);
});

test('what you pay after the statement counts towards the minimum, whatever day it is', () => {
    const {docs, book} = start({budgets: [], rows: fromBank(9000, ['2030-05-28', 'CARDPAY', -900], ['2030-05-30', 'CARDPAY', -100])}, STATED);
    const left = book => nextMinimum(book).left, free = forecast(book).free;
    assert.equal(left(book), R(350)); // the 900 was still on the statement itself
    const some = again(docs, pay(book, 300));
    assert.equal(left(some.book), R(50));
    assert.equal(forecast(some.book).free, free); // it was kept aside already
    const rest = again(some.docs, pay(some.book, 200)).book, [paid] = askedIn(rest, rest.pay);
    assert.deepEqual([paid.paid, paid.spent, paid.left, paid.paidOn], [true, R(450), 0, '2030-06-03']);
    assert.equal(forecast(rest).free, free - R(150));
    assert.equal(nextMinimum(rest).due, '2030-07-22'); // and that one is lower, because you owe less
    assert.ok(left(rest) < left(again(docs, []).book) + R(600) && askedIn(rest, rest.coming[0])[0].left < askedIn(book, book.coming[0])[0].left);
});

test('what you pay off is one pot, with the minimum in it', () => {
    const plan = (amount, card = STATED) => start({budgets: [everyday('Card', amount)]}, card);
    const [high, low] = [plan(5000), plan(300)];
    assert.deepEqual([pot(high.book).limit, forecast(high.book).setAside, forecast(high.book).billsTotal], [R(5000), R(5000), 0]);
    assert.deepEqual([pot(low.book).limit, forecast(low.book).setAside], [R(450), R(450)]); // FNB takes the minimum anyway
    for (const amount of [5000, 900]) {
        const [stated, simple] = [STATED, CARD].map(card => plan(amount, card).book);
        assert.equal(planFor(stated, stated.coming[0]).left, planFor(simple, simple.coming[0]).left);
    }
    // Paying a part of it counts for the minimum first.
    let {docs, book} = plan(5000);
    for (const [amount, left, minimum] of [[200, 4800, 250], [1000, 3800, 0], [3800, 0, 0], [500, 0, 0]]) {
        ({docs, book} = again(docs, pay(book, amount)));
        assert.deepEqual([pot(book).left, forecast(book).setAside, pot(book).asked[0].left], [left, left, minimum].map(R));
    }
    assert.equal(pot(book).cost, R(5500)); // a bit more than you planned, and that is what it cost
    assert.match(String(budgetPage(context({docs, book}))), /R5,500<\/span> <small>paid/);
});

test('one line everywhere, and behind it the real sum, where you can change it', () => {
    const {docs, book} = start({}, STATED), c = context({docs, book}), {id} = book.budgets[0], next = book.coming[0];
    const least = askedIn(book, next)[0].expected, rand = cents => 'R' + (cents / 100).toLocaleString('en-US');
    assert.match(String(budgetPage(c)), /R5,000<\/span> <small>to pay[^]*R450 of it by 22 June?/);
    const page = String(planning({...c, params: {pay: next.start}}));
    assert.deepEqual([...page.matchAll(/data-id="g0"[^]*?line-amount">([^<]*)/g)].map(found => found[1]), ['R5,000']);
    assert.doesNotMatch(page, /minimum/i);
    for (const [pay, part] of [[book.pay, R(450)], [next, least]]) for (const scope of ['once', 'on']) {
        const sheet = String(DRAWERS.budget(c, {id, pay: pay.start, scope}));
        const [minimum, onTop, together] = [...sheet.matchAll(/line-amount">(R[\d,]+)/g)].map(found => found[1]);
        assert.deepEqual([minimum, onTop, together], [rand(part), rand(R(5000) - part), 'R5,000']);
        assert.match(sheet, /data-open="minimum"[^]*name="amount" value="5000"/);
        assert.doesNotMatch(sheet, /Leave it out|Kind|small buys/);
    }
    assert.match(String(category({...c, params: {name: 'Card'}})), /R5,000<\/span> <em[^>]*>to pay[^]*The minimum[^]*R450[^]*On top of it[^]*R4,550/);
    const [, june] = timesOf(book, 'budget', book.budgets[0]);
    assert.match(effectOfPlan(c, saveThisTime(book, june, {once: R(9000)}), {pay: next, category: 'Card'}).text, new RegExp(`^${rand(least)} of it is the minimum\\.`));
    // Nothing planned: then the same drawer plans it.
    const bare = start({budgets: []}, STATED);
    assert.match(String(DRAWERS.budget(context(bare), {category: 'Card', pay: next.start})), /The minimum[^]*On top of it[^]*R0[^]*name="amount"/);
});

test('leaving out your repayment never takes the minimum away', () => {
    const app = start({}, STATED), [now] = timesOf(app.book, 'budget', app.book.budgets[0]);
    const {book} = again(app.docs, saveThisTime(app.book, now, {skip: true}));
    assert.deepEqual([pot(book).limit, pot(book).skipped, forecast(book).setAside, plannedOff(book, book.pay)], [R(450), false, R(450), 0]);
    assert.match(String(ahead(context({docs: app.docs, book}))), /Only the minimum/);
    const simple = start(), [, june] = timesOf(simple.book, 'budget', simple.book.budgets[0]); // the same without a statement
    const after = again(simple.docs, saveThisTime(simple.book, june, {skip: true})).book;
    const [was, is] = [simple.book, after].map(book => planFor(book, book.coming[0])), least = cardAhead(after).steps[1].amount;
    assert.deepEqual([is.inBills, is.inBudgets, is.left], [was.inBills, least, was.left + R(5000) - least]);
    // Once it is paid off nobody asks for anything.
    const free = again(app.docs, saveCard(app.book, {limit: R(15000), owed: 0, rate: null, category: 'Card'})).book;
    assert.deepEqual(free.coming.flatMap(pay => askedIn(free, pay)), []);
});

test('a statement on Friday if its day is in the weekend, and a minimum never on a Sunday', () => {
    const {bills} = cardAhead(start({budgets: []}, STATED).book);
    const days = bills.map(bill => bill.made + ' ' + bill.due);
    assert.ok(days.includes('2030-07-26 2030-08-22') && days.includes('2030-08-28 2030-09-21')); // 28 July and 22 September are Sundays
    assert.ok(bills.every((bill, i) => !i || bill.made > bills[i - 1].due));
});

test('time goes by: the interest is added with the statement, and FNB asks again', () => {
    const {docs} = start({budgets: [], rows: fromBank(9000, PAID, ['2030-06-10', 'CARDPAY', -2000])}, STATED);
    const at = day => makeBook(docs, day);
    assert.equal(at('2030-06-27').card.owed, R(10000));
    const {owed} = at('2030-06-28').card;
    assert.ok(Math.abs(owed - R(10000) - Math.round(1200000 * 0.2125 * 13 / 365 + 1000000 * 0.2125 * 18 / 365)) <= 2); // 28 May to 10 June, and on to 28 June
    const later = at('2030-06-28');
    assert.deepEqual(askedIn(later, later.pay).map(bill => [bill.due, bill.left]), [['2030-07-22', leastOf(owed)]]);
    // Not paid on the day, as far as the app knows: then it is late, and stays in what you have to pay.
    const late = start({budgets: []}, STATED, '2030-06-24').book;
    assert.deepEqual([pot(late).left, pot(late).asked[0].due], [R(450), '2030-06-22']);
    assert.match(String(home(context({docs, book: late}))), /The minimum is late/);
});

test('your own bill for it is a budget too, and a plan that is too low still ends', () => {
    const {book} = start({budgets: [bill('Card', 4000, 27, {once: {'2030-07': R(1000)}})], rows: fromBank(1000, PAID, ['2030-05-27', 'CARDPAY', -4000])}, {...CARD, rate: 0});
    assert.equal(plannedOff(book, book.pay), 0); // this one is paid
    assert.deepEqual(cardAhead(book).steps.map(step => [step.date, step.amount, step.owed]).slice(0, 3), [['2030-06-25', R(4000), R(8000)], ['2030-07-25', R(1000), R(7000)], ['2030-08-25', R(4000), R(3000)]]);
    // Payday is before the statement here, and the minimum of it is due before the next one. Even then
    // it is the plan or the minimum, and never both.
    const low = cardAhead(start({budgets: [everyday('Card', 100)]}, STATED).book), high = cardAhead(start({}, STATED).book);
    const least = step => low.bills.find(bill => bill.due >= step.pay.start && bill.due < step.pay.end).least;
    assert.deepEqual(low.steps.slice(0, 20).map(step => step.amount), low.steps.slice(0, 20).map(least));
    assert.ok(low.date > '2033-01-01');
    assert.deepEqual(high.steps.map(step => [step.planned, step.amount]).slice(0, -1), [[R(5000), R(5000)], [R(5000), R(5000)]]);
});

test('interest that is higher than the minimum: then it never ends', () => {
    const {docs, book} = start({budgets: []}, {...CARD, rate: 100});
    const {steps, date} = cardAhead(book);
    assert.equal(date, null);
    assert.ok(steps.every(step => Number.isSafeInteger(step.owed)));
    const page = String(cardPage(context({docs, book})));
    assert.match(page, /Not with this plan/);
    assert.equal([...page.matchAll(/class="stack"/g)].length, 25); // now, and two years of it
    assert.equal(cardAhead(start().book, R(4000)).date, '2030-07-25'); // trying something else changes nothing
    assert.equal(cardAhead(book).date, null);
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

test('what the statement says stays, and the next one keeps the usual days', () => {
    const {docs, book} = start({}, STATED), statement = {made: '2030-05-28', due: '2030-06-22', least: R(450)};
    const [{value}] = saveCard(book, {limit: R(15000), owed: R(12000), rate: 21.25, category: 'Card', statement});
    assert.deepEqual(value, STATED);
    // On a Friday, because the 28th is a Sunday. And without the amount: then the app works it out.
    const july = again(docs, saveCard(makeBook(docs, '2030-07-29'), {limit: R(15000), owed: R(9000), rate: 21.25, category: 'Card', statement: {made: '2030-07-26', due: '2030-08-22', least: null}}), '2030-07-29').book.card;
    assert.deepEqual([july.statementDay, july.dueDay, july.last, july.bills.at(-1).least], [28, 22, null, R(450)]);
    assert.equal('statementDay' in saveCard(book, {limit: 1, owed: 1, rate: null, category: 'Card'})[0].value, false); // none, as before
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
    assert.equal(load(start({}, STATED), ['2030-06-03', 'CARDPAY', -3000]), R(12000));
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
    const stated = {owed: '12000', category: 'Card', made: '2030-05-28', due: '2030-06-22', least: '450'};
    assert.deepEqual(FORMS.card({docs, book}, form(stated)).changes[0].value, {...STATED, rate: null, last: {made: '2030-05-28', due: '2030-06-22', least: R(450)}});
    const half = [{made: ''}, {due: ''}, {made: '', due: ''}, {due: '2030-05-20'}, {made: '2030-06-09'}, {due: '2030-08-30'}, {least: 'x'}].map(wrong => ({...stated, ...wrong}));
    for (const wrong of [{}, {owed: '5', limit: '0'}, {owed: '5', rate: 'x'}, {owed: '5', category: 'Savings'}, ...half]) assert.ok(FORMS.card({docs, book}, form(wrong)).mistake);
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
