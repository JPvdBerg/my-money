// Paydays you did not fill in: which day the app expects, and that your plan follows the real one.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeBook} from '../js/book.js';
import {payAfter} from '../js/card.js';
import {applied, realPaydays, removePayday, saveBudget, saveFromNowOn, saveImport, savePayday, saveThisTime, stopFrom, wasPaid} from '../js/changes.js';
import {changesIn, planFor, timesOf} from '../js/engine.js';
import {planImport} from '../js/bank.js';
import {daysBetween} from '../js/dates.js';
import {paidLike, stretch, withEstimates} from '../js/paydays.js';
import {example, fromBank, PAID, R, smallApp} from './made-up.js';

const next = (known, count = 3) => { const list = []; for (let date = known.at(-1); list.length < count;) list.push(date = paidLike(known).after(date)); return list; };

test('the likely day comes from the paydays you know', () => {
    assert.deepEqual(next(['2030-05-24']), ['2030-06-24', '2030-07-24', '2030-08-23']); // one is enough. Never on a weekend
    assert.deepEqual(next(['2030-05-24', '2030-06-25', '2030-07-25']), ['2030-08-23', '2030-09-25', '2030-10-25']); // the 25th
    assert.deepEqual(next(['2030-01-31', '2030-02-28', '2030-03-29']), ['2030-04-30', '2030-05-31', '2030-06-28']); // the last working day
    assert.deepEqual(next(['2030-03-22', '2030-04-19', '2030-05-24', '2030-06-21']), ['2030-07-19', '2030-08-23', '2030-09-20']); // a Friday
    assert.deepEqual(next(['2030-05-10', '2030-05-24', '2030-06-07']), ['2030-06-21', '2030-07-05', '2030-07-19']); // every two weeks
    // Early in December is only that once.
    assert.deepEqual(next(['2030-10-25', '2030-11-25', '2030-12-12']), ['2031-01-24', '2031-02-25', '2031-03-25']);
});

test('a month without a payday gets an estimate, and it goes on for a year', () => {
    const list = withEstimates(['2030-05-24', '2030-06-25', '2030-09-25'], '2030-05-24', '2030-06-03'), days = list.map(one => one.date);
    assert.deepEqual(list.slice(0, 5).map(one => [one.date, one.guessed]), [['2030-05-24', false], ['2030-06-25', false], ['2030-07-25', true], ['2030-08-23', true], ['2030-09-25', false]]);
    assert.ok(days.at(-1) > '2031-05-01' && days.at(-1) <= '2031-06-03');
    assert.ok(days.slice(1).every((date, i) => daysBetween(days[i], date) > 20));
    assert.deepEqual(withEstimates([], undefined, '2030-06-03'), []);
    const {book} = example(), {coming} = book, last = coming.at(-1), after = payAfter(book, last);
    assert.deepEqual([book.paydays.length, coming.length > 10, book.pay.end], [3, true, coming[0].start]); // your own list stays yours
    assert.ok(coming.every((pay, i) => i === 0 || coming[i - 1].end === pay.start));
    assert.deepEqual([after.start, after.guessed], [last.end, true]);
    assert.deepEqual(coming.slice(0, 3).map(stretch), ['25 Jun to 24 Jul', '25 Jul to about 22 Aug', 'about 23 Aug to 24 Sep']);
});

// On 23 August, which is an estimate: fuel for once, a raise, a new budget, one that stops, one just then, and savings.
function planned() {
    const app = smallApp(), at = book => book.coming.find(pay => pay.start === '2030-08-23'), find = (book, name) => book.budgets.find(one => one.category === name);
    app.do(book => saveThisTime(book, timesOf(book, 'budget', find(book, 'Fuel')).find(time => time.pay === at(book)), {once: R(900)}));
    app.do(book => saveBudget(book, {type: 'income', id: 'salary', category: 'Salary', kind: 'everyday', amount: R(22000)}, at(book)));
    app.do(book => saveBudget(book, {category: 'Gym', kind: 'everyday', amount: R(300)}, at(book)));
    app.do(book => saveBudget(book, {category: 'Tyres', kind: 'everyday', amount: R(3000), only: true}, at(book)));
    app.do(book => stopFrom(book, 'budget', find(book, 'Groceries'), at(book)));
    app.do(book => saveFromNowOn(book, {type: 'saving', record: book.pots[0], pay: at(book), due: null}, R(1500)));
    app.plan = (start, today) => { const book = app.on(today), {incomes, everyday, savings} = planFor(book, book.coming.find(pay => pay.start === start));
        return [incomes[0].amount, ...everyday.map(line => line.name + ' ' + line.limit / 100).sort(), savings[0].amount]; };
    return app;
}
const THEN = [R(22000), 'Fuel 900', 'Gym 300', 'Tyres 3000', R(1500)], AFTER = [R(22000), 'Fuel 1500', 'Gym 300', R(1500)];
const before = plan => [plan[0], plan.some(one => /Gym|Tyres|Fuel 900/.test(one)), plan.at(-1)];

test('what you plan for an estimate goes along to the real day', () => {
    for (const [date, how] of [['2030-08-20', 'set'], ['2030-08-23', 'set'], ['2030-08-30', 'set'], ['2030-08-21', 'add'], ['2030-08-28', 'add']]) {
        const app = planned(), {docs} = app.look();
        assert.deepEqual(app.plan('2030-08-23'), THEN);
        const undo = app.do(book => savePayday(book, date, how === 'set' ? '2030-08-23' : null)), book = app.on();
        assert.deepEqual(book.paydays, ['2030-05-24', '2030-06-25', '2030-07-25', date], 'no estimate is ever saved');
        assert.deepEqual(app.plan(date), THEN, date);
        assert.deepEqual(app.plan(book.coming.find(pay => pay.start > date).start), AFTER, date);
        assert.deepEqual(before(app.plan('2030-07-25')), [R(20000), false, R(1000)], date);
        assert.ok(changesIn(book).every(change => book.coming.includes(change.pay)));
        undo();
        assert.deepEqual(app.look().docs, docs);
    }
});

test('not sure of a payday any more: the plan stays, on the estimate', () => {
    const app = planned();
    app.do(book => savePayday(book, '2030-08-28', '2030-08-23'));
    app.do(book => removePayday(book, '2030-08-28'));
    assert.deepEqual([app.on().paydays.length, app.plan('2030-08-23')], [3, THEN]);
});

test('another payday can change the other estimates, and their plans go along', () => {
    const app = planned();
    app.do(book => savePayday(book, '2030-06-20', '2030-06-25'));
    app.do(book => savePayday(book, '2030-07-20', '2030-07-25'));
    const {coming} = app.on(), pay = coming.find(one => one.start.startsWith('2030-08'));
    assert.ok(pay.guessed);
    assert.deepEqual(app.plan(pay.start), THEN);
});

test('an estimate that arrives starts over too, and makes way for the day you were really paid', () => {
    const on = '2030-08-26', app = planned();
    assert.deepEqual([app.on(on).pay.start, app.on(on).pay.guessed], ['2030-08-23', true]);
    for (const paid of ['2030-08-21', '2030-08-23', '2030-08-26']) {
        const other = smallApp({}, on);
        other.do(book => wasPaid(book, paid));
        assert.deepEqual([other.on().pay.start, other.on().pay.guessed], [paid, undefined]);
    }
    // The same when the bank says so, and only then.
    const {docs} = app.look(), book = makeBook(docs, on);
    const file = (date, amount) => { const changes = saveImport(planImport(book, fromBank(12750, [date, 'ACME SALARY', amount]))); return realPaydays(docs, book, changes); };
    assert.equal(makeBook(applied(docs, file('2030-08-26', 20000)), on).pay.start, '2030-08-26');
    assert.deepEqual(file('2030-08-26', 500), []);
    assert.equal(example({rows: fromBank(1000, PAID), paydays: []}, '2030-07-30').book.pay.guessed, true);
});
