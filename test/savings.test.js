// Your savings: several of them, with their own balance, payments, plan and interest.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeBook} from '../js/book.js';
import {closePot, emptyPot, gaveNotice, readBackup, removeSpend, reopenPot, saveEntry, saveEvery, saveFromNowOn, saveImport, savePayday, savePot, saveSpend, saveThisTime} from '../js/changes.js';
import {planImport} from '../js/bank.js';
import {addDays} from '../js/dates.js';
import {billsIn, budgetsIn, forecast, planFor, spendingIn, unsorted} from '../js/engine.js';
import {floorRand} from '../js/money.js';
import {askBy, enoughOn, firstShort, goalDate, groupsOf, neededFor, noticesDue, openPots, paymentsOf, rateOn, savedOn, savingAhead, savingsLine, savingsTotal, stillToBuy, taxedInterest, taxFreeYears, taxYearOf, withoutDay} from '../js/savings.js';
import {goal, pot as potPage} from '../js/savings-screens.js';
import {everyday, bill, fromBank, makeDocs, PAID, R, row, smallApp} from './made-up.js';

// Two of them: the bicycle of the other tests, to spend, and something for a rainy day, to keep.
const RAINY = {name: 'Rainy day', target: 0, monthly: R(300), before: R(4000), from: '2030-05-01', keep: true, order: 1};
const start = (more = {}, today) => smallApp({pots: {potRainy: RAINY}, ...more}, today);
const [BIKE, KEEP] = ['saving', 'potRainy'];
const pot = (app, id = BIKE, day) => app.on(day).pots.find(one => one.id === id);
const saved = (app, day) => app.on(day).pots.map(one => one.saved / 100);
/** What you type in: moving it, paying with it, or receiving it. */
const type = (app, amount, category, more = {}) => app.do(book => saveEntry(book, {date: book.today, text: category || 'Something', amount: R(amount), category, ...more}));
const CARD = {limit: R(15000), before: R(2000), from: '2030-06-01', rate: 20, category: 'Card'};

test('each has its own balance and payments, and together they are your total', () => {
    const app = start();
    assert.deepEqual(saved(app), [500, 4000]);
    type(app, -200, 'Savings', {pot: KEEP});
    type(app, -100, 'Savings');
    assert.deepEqual(saved(app), [600, 4200]); // without a name it goes to the first
    assert.deepEqual(app.on().pots.map(one => paymentsOf(app.on(), one).length), [1, 1]);
    const {saved: all, target, reached} = savingsTotal(app.on());
    assert.deepEqual([all, target, reached], [R(4800), R(10000), R(600)]); // one without a goal does not help the others
});

test('what every kind of payment does to your account, your savings, your card and your spending', () => {
    const total = app => { const book = app.on(), now = forecast(book); return [now.balance + now.added, ...book.pots.map(one => one.saved), book.card.owed, spendingIn(book, book.pay).moneyOut].map(cents => cents / 100); };
    const kinds = {
        'from your account to savings': [[-250, 'Savings', {pot: KEEP}], [-250, 0, 250, 0, 0]],
        'back to your account': [[250, 'Savings', {pot: KEEP}], [250, 0, -250, 0, 0]],
        'from one to another': [[-250, 'Savings', {account: KEEP, pot: BIKE}], [0, 250, -250, 0, 0]],
        'paid from savings': [[-250, 'Fuel', {account: KEEP}], [0, 0, -250, 0, 250]],
        'interest in your savings': [[20, 'Interest', {account: KEEP}], [0, 0, 20, 0, 0]],
        'bought with your card': [[-250, 'Fuel', {account: 'card'}], [0, 0, 0, 250, 250]],
        'your card paid from your account': [[-250, 'Card', {}], [-250, 0, 0, -250, 0]],
        'your card paid from savings': [[-250, 'Card', {account: KEEP}], [0, 0, -250, -250, 0]],
        'money back on your card': [[250, 'Fuel', {account: 'card'}], [0, 0, 0, -250, 0]],
    };
    for (const [name, [payment, wanted]] of Object.entries(kinds)) {
        const app = start({card: CARD}), before = total(app), undo = type(app, ...payment);
        assert.deepEqual(total(app).map((amount, i) => amount - before[i]), wanted, name);
        undo();
        assert.deepEqual(total(app), before, name);
    }
});

test('what you pay from savings leaves your budgets alone, but it does pay a bill', () => {
    const app = start(), {free} = forecast(app.on()), fuel = () => budgetsIn(app.on(), app.on().pay).everyday.find(line => line.name === 'Fuel');
    type(app, -400, 'Fuel', {account: KEEP});
    type(app, -100, 'Toys', {account: KEEP});
    assert.deepEqual([fuel().spent, fuel().left, fuel().fromSavings], [0, R(1500), R(400)]);
    assert.deepEqual(budgetsIn(app.on(), app.on().pay).unbudgeted, []); // it never came out of this payday
    assert.equal(forecast(app.on()).free, free);
    type(app, -700, 'Wifi', {account: KEEP});
    const wifi = billsIn(app.on(), app.on().pay).find(one => one.budget.category === 'Wifi');
    assert.deepEqual([wifi.paid, wifi.cost], [true, 0]);
    assert.equal(forecast(app.on()).free, free + R(700)); // that money is free again
});

test('what you planned to put away has a job, as far as there is money for it', () => {
    const app = start(), now = forecast(app.on());
    assert.deepEqual([now.forSavings, now.free], [R(1300), R(12050 - 1500 - 2950 - 1300)]);
    type(app, -1000, 'Savings', {pot: BIKE});
    assert.deepEqual([forecast(app.on()).forSavings, forecast(app.on()).free], [R(300), now.free]); // just what you planned
    type(app, -50, 'Savings', {pot: BIKE});
    assert.equal(forecast(app.on()).free, now.free - R(50)); // this is more than that
    const poor = forecast(start({rows: fromBank(-6500, PAID)}).on()); // after 8700 for bills and 4700 for budgets there is 100 left
    assert.deepEqual([poor.savings.map(({pot, left}) => [pot.id, left]), poor.free], [[[BIKE, R(100)]], 0]);
    const broke = forecast(start({rows: fromBank(-19000, PAID)}).on());
    assert.deepEqual([broke.forSavings, broke.free], [0, broke.afterBills - broke.setAside]);
});

test('a goal to spend counts what you bought for it, and one to keep does not', () => {
    const app = start();
    type(app, -400, 'Bicycle parts', {account: BIKE});
    assert.deepEqual([pot(app).saved, pot(app).spent, pot(app).reached], [R(100), R(400), R(500)]);
    type(app, -400, 'Doctor', {account: KEEP});
    assert.deepEqual([pot(app, KEEP).saved, pot(app, KEEP).reached], [R(3600), R(3600)]);
});

test('a new goal after you reached the old one starts with what is left', () => {
    const app = start({goal: {name: 'Bicycle', target: R(400), monthly: 0, before: R(500), from: '2030-05-01'}});
    type(app, -400, 'Bicycle', {account: BIKE});
    app.do(book => savePot(book, {...book.pots[0], target: R(3000), name: 'Boat'}));
    assert.deepEqual([pot(app).name, pot(app).reached], ['Boat', R(100)]); // and not also what the bicycle cost
    const other = start();
    type(other, -400, 'Bicycle parts', {account: BIKE});
    other.do(book => savePot(book, {...book.pots[0], target: R(12000)}));
    assert.equal(pot(other).reached, R(500)); // the same goal, only more expensive
});

// ---------- From here on ----------

const look = app => { const book = app.on(); return [book, forecast(book)]; };
const on = (app, date) => savedOn(...look(app), date);

test('the forecast puts away exactly what your plan says, at every payday, also after the goal is met', () => {
    const app = start({goal: {name: 'Bicycle', target: R(2000), monthly: R(1000), before: R(500), from: '2030-05-01'}});
    app.do(book => saveThisTime(book, {type: 'saving', record: book.pots[0], pay: book.coming[0], due: null}, {once: R(700)}));
    app.do(book => saveFromNowOn(book, {type: 'saving', record: book.pots[1], pay: book.coming[1], due: null}, R(450)));
    app.do(book => savePayday(book, '2030-08-25'));
    const [book] = look(app);
    let before = on(app, addDays(book.coming[0].start, -1));
    assert.equal(before.put, R(1300)); // what you still put away now
    for (const pay of book.coming) {
        const after = on(app, pay.start), plan = planFor(book, pay);
        assert.equal(after.put - before.put, plan.inSavings, pay.start);
        before = after;
    }
    assert.equal(goalDate(...look(app), book.pots[0]), '2030-06-25'); // 500, 1000 now and 700 then
    assert.ok(on(app, '2031-06-03').left > on(app, '2030-12-31').left); // it goes on
});

test('when you reach a goal, and how fast you have to go to be there in time', () => {
    const app = start({rows: fromBank(-19000, PAID)}), date = (then, one = pot(app)) => goalDate(...look(app), one, then);
    assert.equal(date(), '2031-03-25');       // R9500 at R1000 is ten paydays
    assert.equal(date(R(5000)), '2030-07-25');
    assert.deepEqual([date(0), date(1)], [null, Infinity]);
    app.do(book => savePot(book, {...book.pots[0], by: '2030-12-31'}));
    // 25 June up to 25 December is seven paydays
    assert.equal(neededFor(...look(app), pot(app)), R(1358)); // 9500 / 7 = 1357.14
    app.do(book => saveEvery(book, book.pots[0], R(1358)));
    assert.ok(date(undefined, pot(app)) <= '2030-12-31');
    assert.deepEqual(savingAhead(app.on(), pot(app)), {steps: [], then: R(1358)});
    app.do(book => savePot(book, {...book.pots[0], by: '2030-06-20'}));
    assert.equal(neededFor(...look(app), pot(app)), null); // no payday before it
    app.do(book => savePot(book, {...book.pots[0], saved: R(10000)}));
    assert.equal(neededFor(...look(app), pot(app)), 0);
});

test('what you plan to buy goes off on its day, and the rest on the last day', () => {
    const app = start({rows: fromBank(-19000, PAID)});
    app.do(book => savePot(book, {...book.pots[0], saved: R(9000), by: '2030-08-31'}));
    app.do(book => saveSpend(book, book.pots[0], {text: 'Helmet', amount: R(1500), date: '2030-07-01'}));
    const at = date => { const {pots: [bike], left} = on(app, date); return [bike.put, bike.spent, bike.left, left].map(cents => cents / 100); };
    assert.deepEqual(at('2030-06-30'), [1000, 0, 10000, 14300]);
    assert.deepEqual(at('2030-07-01'), [1000, 1500, 8500, 12800]);
    assert.deepEqual(at('2030-08-31'), [3000, 10000, 2000, 6900]); // the goal is spent, and what you put in on top of it is still there
    assert.equal(pot(app).spends[0].bought, null);
    const [{id}] = pot(app).spends;
    type(app, -1400, 'Helmet', {account: BIKE, plan: id});
    assert.equal(pot(app).spends[0].bought.amount, -R(1400));
    assert.deepEqual(at('2030-07-01'), [1000, 0, 8600, 12900]); // it is not bought twice
    app.do(book => removeSpend(book, book.pots[0], id));
    assert.deepEqual(pot(app).spends, []);
});

test('what has no day is on your list, and does not come off until it has one', () => {
    const app = start({rows: fromBank(-19000, PAID)}), year = '2031-06-03', before = on(app, year).left, there = goalDate(...look(app), pot(app));
    const put = item => app.do(book => saveSpend(book, book.pots[0], item)), names = () => pot(app).spends.map(item => item.text);
    for (const item of [{text: 'Bell', amount: R(100), group: 'Extras', note: 'Brass'}, {text: 'Lights', amount: R(400)}, {text: 'Basket', amount: R(300), group: 'extras'}]) put(item);
    assert.deepEqual([on(app, year).left, goalDate(...look(app), pot(app))], [before, there]);
    assert.deepEqual([names(), groupsOf(pot(app)), withoutDay(app.on().pots).length], [['Bell', 'Lights', 'Basket'], ['Extras'], 3]);
    const cost = () => { const {items, cost, leaves} = stillToBuy(pot(app)); return [items.length, cost / 100, leaves / 100]; };
    assert.deepEqual([cost(), stillToBuy(pot(app, KEEP)).leaves], [[3, 800, 9200], null]);
    // A change leaves it where it is, and a day puts it first.
    put({...pot(app).spends[0], amount: R(150)});
    assert.deepEqual([names(), cost()], [['Bell', 'Lights', 'Basket'], [3, 850, 9150]]);
    put({...pot(app).spends[2], date: '2030-07-10'});
    assert.deepEqual([names(), on(app, year).left], [['Basket', 'Bell', 'Lights'], before - R(300)]);
    // What you said about it stays when something else about these savings changes.
    app.do(book => savePot(book, {...book.pots[0], name: 'Two bicycles'}));
    assert.deepEqual(pot(app).spends.map(({note, group}) => [note, group]), [[undefined, 'Extras'], ['Brass', 'Extras'], [undefined, undefined]]);
    type(app, -90, 'Bell', {account: BIKE, plan: pot(app).spends[1].id});
    assert.deepEqual([cost(), withoutDay(app.on().pots).length], [[2, 700, 9210], 1]); // it was R60 less than you thought
    // With a last day, everything goes off on that one.
    app.do(book => savePot(book, {...book.pots[0], by: '2030-12-31'}));
    assert.deepEqual(withoutDay(app.on().pots), []);
});

test('the day there is enough for something counts what you buy before it', () => {
    const app = start({rows: fromBank(-19000, PAID)}), on = amount => enoughOn(...look(app), pot(app), R(amount)); // R500 now, and R1,000 every payday
    assert.deepEqual([on(500), on(1500), on(1600)], ['2030-06-03', '2030-06-25', '2030-07-25']);
    app.do(book => saveSpend(book, book.pots[0], {text: 'Helmet', amount: R(900), date: '2030-07-10'}));
    assert.deepEqual([on(1500), on(1600), on(1700)], ['2030-06-25', '2030-07-25', '2030-08-25']);
    app.do(book => saveEvery(book, book.pots[0], 0));
    assert.equal(on(5000), null);
});

test('a purchase that comes too early says what is missing, and never makes it less than nothing', () => {
    const app = start({rows: fromBank(-19000, PAID)});
    app.do(book => saveSpend(book, book.pots[0], {text: 'Wheels', amount: R(1800), date: '2030-06-30'}));
    const short = firstShort(...look(app), pot(app));
    assert.deepEqual([short.item.text, short.short, short.left], ['Wheels', R(300), 0]); // 500 and 1000 on 25 June
    app.do(book => saveSpend(book, book.pots[0], {id: pot(app).spends[0].id, text: 'Wheels', amount: R(1800), date: '2030-07-26'}));
    assert.equal(firstShort(...look(app), pot(app)), null);
    app.do(book => saveSpend(book, book.pots[0], {id: pot(app).spends[0].id, text: 'Wheels', amount: R(400), date: '2030-06-01'}));
    assert.equal(on(app, app.on().today).left, R(4100)); // it is late, so it can be any moment
});

test('the line of the chart ends where the sum says', () => {
    const app = start();
    app.do(book => savePot(book, {...book.pots[1], rate: 8}));
    app.do(book => saveSpend(book, book.pots[1], {text: 'Tooth', amount: R(900), date: '2030-09-10'}));
    const line = savingsLine(...look(app), '2031-06-03');
    assert.deepEqual(line[0], {date: '2030-06-03', total: R(4500), put: 0, interest: 0, spent: 0});
    assert.ok(line.length > 20 && line.every((point, i) => i < 2 || point.date > line[i - 1].date));
    for (const {date, total, put, interest, spent} of line.slice(1)) { // a bar says all of this when you press it
        const then = on(app, date);
        assert.deepEqual([total, put, interest, spent], [then.left, then.put, then.interest, then.spent], date);
        assert.equal(total, R(4500) + put + interest - spent, date);
    }
    assert.ok(line.at(-1).spent === R(900) && line.at(-1).interest > R(100));
});

test('a tap on the number on top: what you have, what it becomes, what is left after what you buy, and the interest', () => {
    const app = start();
    app.do(book => savePot(book, {...book.pots[1], rate: 8}));
    app.do(book => saveSpend(book, book.pots[0], {text: 'Tyres', amount: R(700), date: '2030-09-10'}));
    app.do(book => saveSpend(book, book.pots[0], {text: 'Helmet', amount: R(1500), date: ''}));
    const page = (page, view, id) => { const [book, now] = look(app); return String(page({book, now, view, params: {id}, back: {href: '', title: ''}})); };
    const number = html => /class="figure"[^>]*data-count="(-?\d+)"/.exec(html)[1] / 100, all = [0, 1, 2, 3, 4], year = on(app, '2031-06-03');
    const wanted = [R(4500), year.left + R(700), year.left - R(1500), year.interest].map(floorRand).map(cents => cents / 100);
    assert.deepEqual(all.map(view => number(page(goal, view))), [...wanted, 4500]);
    assert.equal(page(goal, 0).match(/<i class="(on)?"><\/i>/g).length, 4); // a dot for each
    // One of them: this has no interest, so that number is left out.
    const bike = savedOn(...look(app), '2031-06-03', [pot(app)]).left / 100;
    assert.deepEqual(all.map(view => number(page(potPage, view, BIKE))), [500, bike + 700, bike - 1500, 500, bike + 700]);
    // It can't pay for all of it: then it says how much is missing.
    app.do(book => saveSpend(book, book.pots[0], {text: 'Boat', amount: R(90000), date: ''}));
    assert.equal(number(page(potPage, 2, BIKE)), bike - 91500);
    assert.match(page(potPage, 2, BIKE), /class="over">short/);
});

// ---------- Interest ----------

/** One that is not touched, with this rate since the day you said what is in it. */
const at = (rates, more = {}, today = '2031-05-01') => start({goal: {name: 'Bicycle', target: 0, monthly: 0, before: R(10000), from: '2030-05-01', keep: true, rates, ...more}, pots: {}, rows: []}, today);

test('interest is counted by the day and added by the month, so 7% makes 7.23% in a year', () => {
    const app = at({'2030-05-01': 7});
    assert.equal(pot(app, BIKE, '2030-05-31').saved, R(10000));           // in May it only grows
    assert.equal(Math.round(pot(app, BIKE, '2030-05-31').grown), Math.round(R(10000) * 0.07 * 30 / 365));
    assert.equal(pot(app, BIKE, '2030-06-01').saved, R(10000) + 5945);    // 31 days of it
    assert.ok(Math.abs(pot(app).saved - R(10723)) < R(1));
    assert.equal(pot(app).added.length, 12);
    assert.equal(pot(app).interest, pot(app).saved - R(10000));
    assert.equal(spendingIn(app.on(), app.on().pay).moneyIn, 0); // and it is not income on your account
});

test('what it will be is worked out the same way as what it was', () => {
    const app = at({'2030-05-01': 7}, {monthly: R(500)}, '2030-05-20');
    const later = savedOn(...look(app), '2030-12-31', app.on().pots);
    let real = at({'2030-05-01': 7}, {}, '2031-01-02');
    // The same payments, but now they really happened.
    for (const date of ['2030-05-24', '2030-06-25', '2030-07-25', '2030-08-25', '2030-09-25', '2030-10-25', '2030-11-25', '2030-12-25']) {
        real.do(book => saveEntry(book, {date, text: '', amount: -R(500), category: 'Savings', pot: BIKE}));
    }
    assert.equal(later.put, R(4000));
    assert.equal(later.left, pot(real, BIKE, '2030-12-31').saved);
});

test('another rate counts from the day you say, unless it always was that', () => {
    const app = at({'2030-05-01': 7}, {}, '2030-08-15'), before = pot(app).saved;
    const undo = app.do(book => savePot(book, {...book.pots[0], rate: 8}));
    assert.deepEqual([rateOn(pot(app), '2030-08-14'), rateOn(pot(app), '2030-08-15'), pot(app).saved], [7, 8, before]);
    const [half, full] = [7, 8].map(rate => before * rate / 100 / 365);
    assert.equal(pot(app, BIKE, '2030-09-01').added[0].amount, Math.round(half * 14 + full * 17));
    undo();
    app.do(book => savePot(book, {...book.pots[0], rate: 8, always: true}));
    assert.ok(pot(app).saved > before);
    app.do(book => savePot(book, {...book.pots[0], rate: 8}));
    assert.deepEqual(pot(app).rates, {'2030-05-01': 8}); // the same again changes nothing
});

test('the interest you type in takes the place of what the app worked out, never both', () => {
    const app = at({'2030-05-01': 7}, {}, '2030-07-02'), [july, june] = pot(app).added;
    assert.deepEqual([june.date, july.date], ['2030-06-01', '2030-07-01']);
    // The bank gave a little less, and it landed on 1 July.
    type(app, 50, 'Interest', {account: BIKE, date: '2030-07-01'});
    assert.deepEqual([pot(app).saved, pot(app).interest], [R(10050) + june.amount, R(50) + june.amount]);
    assert.deepEqual(pot(app).added, [june]);
    assert.ok(pot(app, BIKE, '2030-08-01').added[0].date === '2030-08-01'); // July itself is worked out again
});

test('what you typed in is all of it up to that day, so from there it grows again', () => {
    const app = at({'2030-05-01': 7}, {}, '2030-07-02');
    type(app, 50, 'Interest', {account: BIKE, date: '2030-06-23'}); // your bank adds it on another day than the app thinks
    assert.deepEqual(pot(app).added.map(one => one.date), ['2030-06-01']);
    const {saved, added: [first]} = pot(app, BIKE, '2030-08-01');
    assert.deepEqual([first.date, first.amount], ['2030-08-01', Math.round((saved - first.amount) * 0.07 * 39 / 365)]); // 23 June to 1 August
});

test('the interest is added on the day of your bank, also in a short month', () => {
    const days = (interestDay, today, from = '2030-12-15') => pot(at({'2030-12-15': 7}, {from, interestDay}, today)).added.map(one => one.date.slice(5)).toReversed();
    assert.deepEqual(days(18, '2031-02-18'), ['12-18', '01-18', '02-18']);
    assert.deepEqual(days(31, '2031-04-29'), ['12-31', '01-31', '02-28', '03-31']);
    assert.deepEqual(days(30, '2031-03-30'), ['12-30', '01-30', '02-28', '03-30']);
    assert.deepEqual(days(29, '2032-03-01', '2032-01-01'), ['01-29', '02-29']); // a leap year
    assert.deepEqual(days(undefined, '2031-02-18'), ['01-01', '02-01']); // you never said it: the first
    const app = at({'2030-05-01': 7}, {interestDay: 18}, '2030-06-23');
    assert.deepEqual(pot(app).added.map(one => one.amount), [31, 17].map((days, i) => Math.round((R(10000) + (i ? 0 : 3260)) * 0.07 * days / 365)));
    // Typed in a day early or a few days late, it is still that one. A week later it is not.
    for (const [date, wanted] of [['2030-06-17', ['05-18']], ['2030-06-18', ['05-18']], ['2030-06-22', ['05-18']], ['2030-06-23', ['06-18', '05-18']]]) {
        const undo = type(app, 60, 'Interest', {account: BIKE, date});
        assert.deepEqual(pot(app).added.map(one => one.date.slice(5)), wanted, date);
        undo();
    }
    assert.deepEqual(on(at({'2030-05-01': 7}, {interestDay: 18}, '2030-05-10'), '2030-06-23').interest, pot(app).interest); // what it was, and what it will be
});

test('a higher rate for more: it counts for all of it, from the moment that there is enough', () => {
    const steps = {'2030-05-01': {3000000: 5, 6000000: 5.5, 12000000: 6}}, app = at({'2030-05-01': 4}, {before: R(29999), steps});
    assert.deepEqual([0, 29999.99, 30000, 60000, 119999, 120000, 2500000].map(rands => rateOn(pot(app), '2030-05-01', R(rands))), [4, 4, 5, 5.5, 5.5, 6, 6]);
    assert.equal(rateOn(pot(app), '2030-04-30', R(60000)), 0); // before you had it
    assert.equal(rateOn(pot(app), '2030-05-01'), 4); // without an amount: where it starts
    // R29,999 for ten days, and R1 more for the other 21.
    const day = at({'2030-05-01': 4}, {before: R(29999), steps}, '2030-05-31');
    type(day, -1, 'Savings', {pot: BIKE, date: '2030-05-11'});
    assert.equal(pot(day, BIKE, '2030-06-01').added[0].amount, Math.round((R(29999) * 4 * 10 + R(30000) * 5 * 21) / 36500));
});

test('years of saving over every step: the same as counting it by hand, day by day', () => {
    const table = [[0, 4], [3000000, 5], [6000000, 5.5], [12000000, 6]];
    const app = at({'2030-05-01': 4}, {before: R(1000), monthly: R(8000), interestDay: 18, steps: {'2030-05-01': Object.fromEntries(table.slice(1))}}, '2030-05-10');
    const [book, now] = look(app), until = '2032-05-10', line = savingsLine(book, now, until), puts = new Map(line.slice(1).map((point, i) => [point.date, point.put - line[i].put]));
    let left = R(1000), grown = 0;
    for (let date = '2030-05-01'; date <= until; date = addDays(date, 1)) {
        if (date.endsWith('-18')) [left, grown] = [left + Math.round(grown), 0];
        left += puts.get(date) ?? 0;
        if (date < until) grown += left * table.findLast(([from]) => from <= left)[1] / 36500;
    }
    assert.ok(left > R(200000));
    assert.equal(on(app, until).left, left);
});

test('the steps and the day stay, whatever else you change', () => {
    const steps = {'2030-05-01': {2500000: 8}}, app = at({'2030-05-01': 7}, {interestDay: 18, steps}, '2030-08-15');
    const same = (rates, wanted) => assert.deepEqual([pot(app).rates, pot(app).steps, pot(app).interestDay], [rates, wanted, 18]);
    app.do(book => saveSpend(book, book.pots[0], {text: 'Bell', amount: R(20)}));
    app.do(book => saveFromNowOn(book, {type: 'saving', record: book.pots[0], pay: book.pay, due: null}, R(300)));
    app.do(book => closePot(book, book.pots[0]));
    app.do(book => reopenPot(book, book.pots[0]));
    app.do(book => savePot(book, {...book.pots[0], rate: 7, higher: [{from: 2500000, rate: 8}]}));
    same({'2030-05-01': 7}, steps); // the same again changes nothing
    app.do(book => savePot(book, {...book.pots[0], rate: 7, higher: [{from: 2500000, rate: 8.5}]})); // only the step is new
    same({'2030-05-01': 7, '2030-08-15': 7}, {...steps, '2030-08-15': {2500000: 8.5}});
    assert.deepEqual(['2030-08-14', '2030-08-15'].map(day => rateOn(pot(app), day, R(30000))), [8, 8.5]);
    app.do(book => savePot(book, {...book.pots[0], rate: 7})); // no steps any more
    same({'2030-05-01': 7, '2030-08-15': 7}, steps);
    assert.deepEqual(['2030-08-14', '2030-08-15'].map(day => rateOn(pot(app), day, R(30000))), [8, 7]);
    app.do(book => savePot(book, {...book.pots[0], rate: 0, higher: [{from: 4500000, rate: 9}], always: true})); // nothing at first
    same({'2030-05-01': 0}, {'2030-05-01': {4500000: 9}});
    assert.equal(goalDate(...look(app), {...pot(app), target: R(20000)}, 0), Infinity); // it could still earn something
});

test('savings from before there were steps and days look the same when you save them again', () => {
    const app = at({'2030-05-01': 7}, {}, '2030-08-15');
    app.do(book => savePot(book, {...book.pots[0], rate: 7}));
    const {goal} = app.look().docs.settings;
    assert.deepEqual([goal.rates, goal.steps, goal.interestDay], [{'2030-05-01': 7}, undefined, undefined]);
});

test('say what is really in it: from then on it counts from there, and the payments before it stay', () => {
    const app = at({'2030-05-01': 7}, {}, '2030-06-10');
    type(app, -200, 'Savings', {pot: BIKE});
    app.do(book => savePot(book, {...book.pots[0], saved: R(10500)}));
    const {saved: now, from, began, interest} = pot(app);
    assert.deepEqual([now, from, began, interest], [R(10500), '2030-06-10', '2030-05-01', 0]);
    assert.equal(paymentsOf(app.on(), pot(app)).length, 1);
    type(app, -100, 'Savings', {pot: BIKE});
    assert.equal(pot(app).saved, R(10600));
    type(app, -100, 'Savings', {pot: BIKE, date: '2030-06-09'}); // from before you said it: that was in the number
    assert.equal(pot(app).saved, R(10600));
});

test('a fixed account earns nothing more after its last day, until you say what it does then', () => {
    const app = at({'2030-05-01': 9}, {kind: 'fixed', until: '2030-07-01'}, '2030-09-10');
    assert.equal(pot(app).added.length, 2);
    app.do(book => savePot(book, {...book.pots[0], until: '2031-07-01', rate: 8}));
    assert.equal(rateOn(pot(app), '2030-09-10'), 8);
    app.do(book => savePot(book, {...book.pots[0], kind: 'normal', rate: 0}));
    assert.deepEqual([pot(app).until, rateOn(pot(app), '2030-09-10')], [null, 0]);
});

test('a notice account tells you when to ask for your money', () => {
    const app = start({goal: {name: 'Bicycle', target: R(5000), monthly: 0, before: R(5000), from: '2030-05-01', kind: 'notice', notice: 32}});
    const due = days => noticesDue(app.on(), days).map(({pot, item, date}) => [pot.id, item.id, date]);
    assert.deepEqual([askBy(pot(app), '2030-07-31'), askBy(pot(app, KEEP), '2030-07-31')], ['2030-06-29', null]);
    app.do(book => saveSpend(book, book.pots[0], {text: 'Helmet', amount: R(900), date: '2030-07-10'}));
    app.do(book => savePot(book, {...book.pots[0], by: '2030-09-30'}));
    const [{id}] = pot(app).spends;
    assert.deepEqual([due(3), due(7), due(90)], [[], [[BIKE, id, '2030-06-08']], [[BIKE, id, '2030-06-08'], [BIKE, 'rest', '2030-08-29']]]);
    app.do(book => gaveNotice(book, book.pots[0], id));
    assert.deepEqual(due(7), []);
    app.do(book => saveSpend(book, book.pots[0], {...pot(app).spends[0], date: '2030-07-20'})); // another day: ask again
    assert.equal(due(15).length, 1);
    app.do(book => gaveNotice(book, book.pots[0], 'rest'));
    assert.deepEqual(due(90).map(one => one[1]), [id]);
});

test('tax-free savings have room for R46,000 a tax year, whatever you take out', () => {
    assert.deepEqual(['2030-02-28', '2030-03-01', '2031-01-15'].map(taxYearOf), ['2029-03-01', '2030-03-01', '2030-03-01']);
    const app = start({goal: {name: 'Later', target: 0, monthly: R(5000), before: R(20000), from: '2030-05-01', keep: true, kind: 'tax-free', putIn: {year: '2030-03-01', amount: R(10000)}, rates: {'2030-05-01': 8}}, rows: fromBank(50000, PAID)});
    type(app, -2000, 'Savings', {pot: BIKE});
    type(app, 1500, 'Savings', {pot: BIKE});
    type(app, 90, 'Interest', {account: BIKE});
    const [year, next] = taxFreeYears(...look(app));
    // 12000 is in. Then 3000 to go now, and nine paydays of 5000 until 1 March.
    assert.deepEqual([year.used, year.planned, year.limit, year.over], [R(12000), R(3000 + 9 * 5000), R(46000), R(12000 + 48000 - 46000)]);
    assert.deepEqual([next.used, next.year], [0, '2031-03-01']);
    // What you say you put in this year has everything in it that the app knows of.
    app.do(book => savePot(book, {...book.pots[0], putIn: R(13000)}));
    assert.equal(taxFreeYears(...look(app))[0].used, R(13000));
});

test('a lot of interest is taxed, and the app says from which year', () => {
    assert.equal(taxedInterest(...look(at({'2030-05-01': 7})), '2033-01-01'), null);
    const rich = at({'2030-05-01': 8}, {before: R(400000)}, '2030-05-10');
    assert.equal(taxedInterest(...look(rich), '2031-12-31').year, '2030-03-01');
    const free = at({'2030-05-01': 8}, {before: R(400000), kind: 'tax-free'}, '2030-05-10');
    assert.equal(taxedInterest(...look(free), '2031-12-31'), null);
});

// ---------- Your own list of savings ----------

test('without any, moving money to savings still works, and it becomes the first one', () => {
    const app = start({goal: undefined, pots: {}});
    assert.deepEqual(app.on().pots, []);
    type(app, -400, 'Savings', {pot: BIKE});
    assert.deepEqual(app.on().pots.map(({id, name, saved, keep}) => [id, name, saved, keep]), [[BIKE, 'Savings', R(400), true]]);
    app.do(book => savePot(book, {name: 'Bicycle', target: R(5000), saved: R(100), keep: false})); // a second one: the first stays what it was
    assert.deepEqual(app.on().pots.map(({name, saved}) => [name, saved]), [['Savings', R(400)], ['Bicycle', R(100)]]);
});

test('a new one: what is in it, and what you put away from now on or from the next payday', () => {
    const app = start({goal: undefined, pots: {}});
    app.do(book => savePot(book, {name: 'Boat', target: R(9000), saved: R(700), keep: false, monthly: R(250), startsNow: false, kind: 'notice', notice: 32, rate: 7.5}));
    const [boat] = app.on().pots;
    assert.deepEqual([boat.id, boat.saved, boat.monthly, boat.usually, boat.rates, boat.notice], [BIKE, R(700), 0, R(250), {'2030-06-03': 7.5}, 32]);
    assert.equal(planFor(app.on(), app.on().coming[0]).inSavings, R(250));
    assert.equal(app.on('2030-06-26').pots[0].monthly, R(250));
    app.do(book => savePot(book, {name: 'Car', target: 0, saved: 0, keep: true, monthly: R(100)}));
    assert.deepEqual(app.on().pots.map(({name, monthly, order}) => [name, monthly, order]), [['Boat', 0, 1], ['Car', R(100), 2]]);
});

test('closing one takes it out of your totals and your plan, and nothing is lost', () => {
    const app = start();
    type(app, -200, 'Savings', {pot: KEEP});
    app.do(book => closePot(book, book.pots[1]));
    assert.deepEqual([openPots(app.on()).length, savingsTotal(app.on()).saved, planFor(app.on(), app.on().coming[0]).inSavings], [1, R(500), R(1000)]);
    assert.equal(paymentsOf(app.on(), pot(app, KEEP)).length, 1);
    app.do(book => reopenPot(book, book.pots[1]));
    assert.deepEqual([saved(app), pot(app, KEEP).monthly], [[500, 4200], R(300)]);
    app.do(book => emptyPot(book, book.pots[1]));
    assert.deepEqual([pot(app, KEEP).saved, pot(app, KEEP).closed], [0, '2030-06-03']);
});

test('what you planned for a payday moves along when that payday moves', () => {
    const app = start();
    app.do(book => saveThisTime(book, {type: 'saving', record: book.pots[1], pay: book.coming[0], due: null}, {once: R(900)}));
    app.do(book => savePayday(book, '2030-06-28', '2030-06-25'));
    assert.equal(app.on('2030-06-29').pots[1].monthly, R(900));
});

test('data from before there could be several still reads the same, and so does its backup', () => {
    const docs = makeDocs({goal: {name: 'Bicycle', target: R(10000), monthly: R(1000), before: R(500), from: '2030-05-01'},
        rows: [row('2030-06-01', 'To savings', -250, {chosen: 'Savings'}), row('2030-06-02', 'From savings', 50, {chosen: 'Savings'})]});
    const back = readBackup(JSON.stringify({app: 'my-money', docs}));
    const [only] = makeBook(back, '2030-06-03').pots;
    assert.deepEqual([only.id, only.saved, only.keep, only.target], [BIKE, R(700), false, R(10000)]);
});

// ---------- Your statement ----------

/** What you typed in, and the lines the bank can have for it. */
const TYPED = {
    'paid from savings': [-300, 'Fuel', {account: BIKE}, [['TRANSFER FROM SAVINGS', 300], ['PURCH ENGEN', -300]]],
    'a bill paid from savings': [-300, 'Wifi', {account: BIKE, due: '2030-06-05'}, [['FNB APP TRANSFER FROM', 300], ['MWEB', -300]]],
    'your card paid from savings': [-300, 'Card', {account: BIKE}, [['TRANSFER FROM SAVINGS', 300], ['CARDPAY', -300]]],
    'from one to another': [-300, 'Savings', {account: BIKE, pot: KEEP}, [['TRANSFER FROM SAVINGS', 300], ['TRANSFER TO SAVINGS', -300]]],
    'to savings': [-300, 'Savings', {pot: KEEP}, [['FNB APP TRANSFER TO', -300]]],
    'back from savings': [300, 'Savings', {pot: KEEP}, [['FNB APP TRANSFER FROM', 300]]],
    'bought with your card': [-300, 'Fuel', {account: 'card'}, []],
    'interest': [30, 'Interest', {account: BIKE}, []],
    'from your account': [-300, 'Fuel', {}, [['PURCH ENGEN', -300]]],
};
const totals = book => {
    const now = forecast(book), {everyday, unbudgeted} = budgetsIn(book, book.pay);
    return {free: now.free, bills: now.billsTotal, pots: book.pots.map(one => one.saved), owed: book.card.owed, spent: spendingIn(book, book.pay).categories, budgets: everyday.map(({name, spent, left}) => [name, spent, left]), unbudgeted};
};
for (const [name, [amount, category, more, lines]] of Object.entries(TYPED)) {
    test('the bank takes over what you typed in, and nothing changes: ' + name, () => {
        const app = start({card: CARD, rules: [['FLAT RENT', 'Rent'], ['CARDPAY', 'Card']], budgets: [bill('Rent', 8000), bill('Wifi', 300, 5), everyday('Fuel', 1500), everyday('Card', 1000)]});
        type(app, amount, category, more);
        const before = totals(app.on()), mine = app.on().rows.find(one => one.typed);
        // A statement up to this very day, with something else in it that you did not type in and that costs nothing.
        const file = extra => fromBank(12750, ...[...extra, ['ROUNDING', 1], ['ROUNDING BACK', -1]].map(([text, amount]) => ['2030-06-03', text, amount]));
        app.do(book => saveImport(planImport(book, file(lines))));
        const after = totals(app.on());
        assert.deepEqual({...after, spent: after.spent.filter(one => one.category !== 'Uncategorised'), unbudgeted: after.unbudgeted.filter(one => one.category !== 'Uncategorised')},
            {...before, free: before.free}, name);
        const left = app.on().rows.filter(one => one.typed);
        assert.deepEqual(left.map(one => one.id), lines.length ? [] : [mine.id]); // the bank's own lines are there now, or yours still is
        // A second time the same file does nothing at all.
        assert.deepEqual(saveImport(planImport(app.on(), file(lines))), []);
    });
}

test('a statement that knows nothing of it leaves what you did with your card and your savings alone', () => {
    for (const [name, [amount, category, more, lines]] of Object.entries(TYPED)) {
        if (!more.account) continue;
        const app = start({card: CARD});
        type(app, amount, category, {...more, date: '2030-06-01'});
        const before = totals(app.on());
        app.do(book => saveImport(planImport(book, fromBank(12750, ['2030-06-20', 'ROUNDING', 1], ['2030-06-20', 'ROUNDING BACK', -1]))));
        const {pots, owed, budgets} = totals(app.on());
        assert.deepEqual([pots, owed, budgets], [before.pots, before.owed, before.budgets], name);
        assert.equal(app.on().rows.filter(one => one.typed).length, 1, name);
    }
});

test('if the bank only shows the payment and not yet the money from savings, your account is right already', () => {
    const app = start();
    type(app, -300, 'Fuel', {account: BIKE});
    app.do(book => saveImport(planImport(book, fromBank(12750, ['2030-06-03', 'PURCH ENGEN', -300]))));
    const [row] = app.on().rows;
    assert.deepEqual([row.typed, row.outOf, row.account], [false, BIKE, undefined]);
    assert.equal(budgetsIn(app.on(), app.on().pay).everyday.find(line => line.name === 'Fuel').spent, 0); // still from savings
    app.do(book => saveImport(planImport(book, fromBank(12450, ['2030-06-04', 'TRANSFER FROM SAVINGS', 300]))));
    assert.equal(pot(app).saved, R(200));
});

test('a transfer with the name of your savings in it goes to that one', () => {
    const app = start();
    app.do(book => saveImport(planImport(book, fromBank(12750, ['2030-06-03', 'TRANSFER TO SAVINGS RAINY DAY', -120], ['2030-06-03', 'TRANSFER TO SAVINGS', -80]))));
    assert.deepEqual(saved(app), [580, 4120]);
});

test('what you typed in for your card or your savings still has to be sorted, if you did not say what it was', () => {
    const app = start({card: CARD});
    app.do(book => saveEntry(book, {date: book.today, text: 'zzz', amount: -R(40), category: '', account: 'card'}));
    app.do(book => saveEntry(book, {date: book.today, text: 'yyy', amount: -R(40), category: ''}));
    assert.deepEqual(unsorted(app.on()).map(group => group.newest.text), ['zzz']); // the other one is soon replaced by the bank's
});

test('what you call it is what your plan calls it, without saying savings twice', () => {
    const book = smallApp({pots: {potBank: {name: 'Bank savings', before: 100, from: '2030-06-01', order: 1}, potTrip: {name: 'Trip', before: 100, from: '2030-06-01', order: 2}}}).on();
    assert.deepEqual(book.pots.slice(1).map(pot => pot.category), ['Bank savings', 'Savings for Trip']);
});
