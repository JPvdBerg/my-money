// What you have, bills, budgets, savings and warnings.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeBook} from '../js/book.js';
import {billsIn, budgetsIn, closingBalance, dailyPlan, daysUntilPay, forecast, historyOf, isTooFast, noSpendDays, spendingIn, usualSpending} from '../js/engine.js';
import {rand, readAmount, whole, writeThousands} from '../js/money.js';
import {goalProgress} from '../js/savings.js';
import {standings} from '../js/pages.js';
import {categorise, shortName, suggestKeyword} from '../js/rules.js';
import {applied, saveThousands} from '../js/changes.js';
import {warnings} from '../js/warnings.js';
import {bill, daily, example, everyday, fromBank, makeDocs, PAID, R, row} from './made-up.js';

const line = (book, category) => budgetsIn(book, book.pay).everyday.find(l => l.budget.category === category);

test('what is left counts bills to come, and keeps the money for budgets aside', () => {
    const now = forecast(example().book);
    assert.equal(now.balance, R(12750));
    assert.equal(now.billsTotal, R(700));                 // rent is paid, wifi is not
    assert.equal(now.afterBills, R(12050));
    assert.deepEqual(now.kept.map(({category, left}) => ({category, left})), [{category: 'Fuel', left: R(1500)}, {category: 'Groceries', left: R(100 * 32 - 250)}]);
    assert.equal(now.forSavings, R(1000));                // what you plan to put away has a job too
    assert.equal(now.free, R(12050 - 1500 - 2950 - 1000));
    assert.equal(now.countedFrom, '2030-06-02');          // the statement ends on 1 June
    assert.equal(now.daysLeft, 23);
    assert.equal(now.perDay, Math.floor(6600 / 23) * 100);
});

test('something you add changes the balance and its own budget at once', () => {
    const before = example();
    const after = example({rows: [...Object.values(before.docs['2030-05']), ...Object.values(before.docs['2030-06']), row('2030-06-03', 'Petrol', -400, {chosen: 'Fuel'})]});
    assert.equal(forecast(after.book).afterBills, forecast(before.book).afterBills - R(400));
    assert.equal(forecast(after.book).free, forecast(before.book).free); // that money was kept for it
    assert.equal(line(after.book, 'Fuel').left, R(1100));
});

test('a purchase inside the grocery plan does not make you poorer twice', () => {
    const {docs, today, book} = example();
    docs['2030-06'].t9 = row('2030-06-03', 'Milk', -50, {chosen: 'Groceries', order: 9});
    const after = forecast(makeBook(docs, today));
    assert.equal(after.afterBills, forecast(book).afterBills - R(50));
    assert.equal(after.free, forecast(book).free); // that money was already set aside
});

test('a daily budget can start later, once', () => {
    const {book} = example({budgets: [daily('Groceries', 100, '2030-06-10')]});
    const groceries = line(book, 'Groceries');
    assert.equal(groceries.begun, false);
    assert.equal(groceries.limit, R(1500)); // 10 to 24 June
    assert.equal(groceries.spent, 0);       // what you bought before is not part of it
    const next = makeBook(example({budgets: [daily('Groceries', 100, '2030-06-10')]}).docs, '2030-06-26');
    assert.equal(line(next, 'Groceries').from, '2030-06-25'); // the exception is over
});

test('the plan by the day says how far under or over you are', () => {
    const {book} = example();
    const plan = dailyPlan(book, line(book, 'Groceries'));
    assert.equal(plan.counted, 9);            // 24 May to 1 June, the last day with news
    assert.equal(plan.ahead, R(900 - 250));
    assert.equal(plan.list.at(-1).soFar, null);
});

test('a bill belongs to the day nearest to it, also when it goes off early', () => {
    const {book} = example({rows: fromBank(1000, PAID, ['2030-06-03', 'MWEB', -700])});
    const wifi = billsIn(book, book.pay).find(b => b.budget.category === 'Wifi');
    assert.equal(wifi.due, '2030-06-05');
    assert.equal(wifi.paid, true);
});

test('a long stretch can hold the same bill twice', () => {
    const {book} = example({paydays: ['2030-05-24', '2030-07-08']});
    assert.deepEqual(billsIn(book, book.pay).filter(b => b.budget.category === 'Wifi').map(b => b.due), ['2030-06-05', '2030-07-05']);
});

test('a bill follows what it really cost last time, unless that was odd', () => {
    const cost = amount => {
        const {book} = example({budgets: [bill('Wifi', 700, 5)], rows: fromBank(9000, ['2030-05-05', 'MWEB', -amount], PAID)});
        return billsIn(book, book.pay)[0].expected;
    };
    assert.equal(cost(720), R(720));
    assert.equal(cost(1400), R(700));
});

test('a bill paid in part still asks for the rest', () => {
    const {book} = example({rows: [...fromBank(1000, PAID), row('2030-05-25', 'Rent', -5000, {chosen: 'Rent'})]});
    const rent = billsIn(book, book.pay).find(b => b.budget.category === 'Rent');
    assert.equal(rent.paid, false);
    assert.equal(rent.left, R(3000));
});

test('savings feed the goal, and are neither spending nor income', () => {
    const {docs, today, book} = example();
    docs['2030-06'].b8 = row('2030-06-02', 'FNB APP TRANSFER TO SAVINGS', -600, {balance: R(12150), order: 8});
    docs['2030-06'].t9 = row('2030-06-03', 'To savings', -400, {chosen: 'Savings', order: 9});
    const after = makeBook(docs, today);
    assert.equal(after.pots[0].saved, R(1500)); // 500 before, 600 from the bank, 400 typed in
    assert.equal(spendingIn(after, after.pay).moneyOut, spendingIn(book, book.pay).moneyOut);
    assert.equal(spendingIn(after, after.pay).saved, R(1000));
    assert.equal(forecast(after).free, forecast(book).free); // that money was kept for it
    docs['2030-06'].b10 = row('2030-06-03', 'FNB APP TRANSFER FROM SAVINGS', 200, {balance: R(12350), order: 10});
    assert.equal(makeBook(docs, today).pots[0].saved, R(1300));
});

test('money that is not yours is left out, but what you still have to send on is kept back', () => {
    const {book} = example({rows: fromBank(1000, PAID, ['2030-06-01', 'FOR MOM', 3000]), rules: [['FOR MOM', 'Mom']], leftOut: ['Mom']});
    assert.equal(spendingIn(book, book.pay).moneyIn, R(20000));
    assert.equal(forecast(book).toPassOn, 0); // never sent on before, so it is not a debt
    const sent = example({rows: fromBank(1000, ['2030-05-20', 'FOR MOM', 3000], ['2030-05-21', 'FOR MOM', -3000], PAID, ['2030-06-01', 'FOR MOM', 3000]),
        rules: [['FOR MOM', 'Mom']], leftOut: ['Mom']});
    assert.equal(forecast(sent.book).toPassOn, R(3000));
});

test('the last balance follows the order of the bank, not of the list', () => {
    const rows = fromBank(100, ['2030-06-01', 'A', -10], ['2030-06-01', 'B', -20], ['2030-06-01', 'C', 5]);
    assert.equal(closingBalance(rows), R(75));
    assert.equal(closingBalance([rows[1], rows[2], rows[0]]), R(75));
});

test('warnings: too fast, over, and running out', () => {
    assert.equal(isTooFast(R(300), R(3000), 3, 30), false);
    assert.equal(isTooFast(R(1200), R(3000), 3, 30), true);
    const over = example({budgets: [everyday('Groceries', 200)]}).book;
    assert.match(warnings(over)[0].title, /Groceries is over by R50/);
    assert.equal(warnings(example({budgets: []}).book).length, 0); // plenty of money, nothing to say
});

test('single small buys can be ignored', () => {
    const {book} = example({budgets: [everyday('Groceries', 1000, R(300))]});
    assert.equal(line(book, 'Groceries').spent, 0);
    assert.equal(line(book, 'Groceries').small.length, 1);
});

test('days without spending: bills do not spoil them, today and unknown days do not count', () => {
    assert.equal(noSpendDays(example().book).length, 8); // 24 to 31 May
});

test('the ruler has every day once, and a late bill sits at today', () => {
    const {book} = example({}, '2030-06-07');
    const days = daysUntilPay(book, forecast(book));
    assert.equal(days.length, 33); // 24 May up to and including 25 June
    assert.deepEqual(days.filter(day => day.due).map(day => day.when), ['today']);
    assert.deepEqual(days.filter(day => day.payday).map(day => day.date), ['2030-05-24', '2030-06-25']);
});

test('a category through time adds up to the same as its payments', () => {
    const {book} = example();
    assert.deepEqual(historyOf(book, 'rent', false).map(h => h.values[0]), [R(8000)]);
    assert.deepEqual(historyOf(book, 'Income', true).map(h => h.values[0]), [R(20000)]);
});

test('the usual pace needs a month of statement', () => {
    assert.equal(usualSpending(example().book).perDay, null);
});

test('progress is rounded down, so 100% is really there', () => {
    assert.equal(goalProgress({target: 100000, reached: 99999}).percent, 99);
});

test('categories: longest words win, your rules before the known shops', () => {
    const rules = [{keyword: 'UBER', category: 'Taxi', amount: null}, {keyword: 'UBER EATS', category: 'Dinner', amount: null}];
    assert.equal(categorise('PURCH UBER   EATS 400000******0000', -100, rules), 'Dinner');
    assert.equal(categorise('CURRENT ACCOUNT', -100, [{keyword: 'RENT', category: 'Rent', amount: null}]), 'Uncategorised');
    assert.equal(categorise('TRANSFER FROM SAVINGS', 100, [{keyword: 'TRANSFER FROM', category: 'Transfers', amount: null}]), 'Savings');
    assert.equal(shortName('PURCH CORNER CAFE 12 400000******0000'), 'Corner Cafe');
    assert.equal(suggestKeyword('PURCH CORNER CAFE 12 400000******0000'), 'CORNER CAFE');
});

test('amounts the way people type them', () => {
    for (const [text, cents] of [['24.99', 2499], ['24,99', 2499], ['1 200', 120000], ['1,200.50', 120050], ['R50', 5000]]) {
        assert.equal(readAmount(text), cents, text);
    }
    for (const text of ['', 'abc', '-5', '1.234.5', '+', '45++30', '45+abc', '+45']) assert.ok(!readAmount(text), text);
    for (const [text, cents] of [['45+30', 7500], ['R45 + R30,50', 7550], ['1,250.00+1 250', 250000], ['45+', 4500], ['1+2+3.05', 605]]) assert.equal(readAmount(text), cents, text); // the sum of what is in your bag
});

test('thousands have a space between them, or a comma if you like that better', () => {
    const says = book => { writeThousands(book.thousands); return [rand(123456789), whole(-4321099), whole(99900)]; };
    const {docs, today, book} = example(), choose = how => makeBook(applied(docs, saveThousands(how)), today);
    const spaces = ['R1\u00a0234\u00a0567.89', '-R43\u00a0210', 'R999']; // one that never ends a line
    assert.deepEqual(says(book), spaces);
    assert.deepEqual(says(choose('comma')), ['R1,234,567.89', '-R43,210', 'R999']);
    assert.deepEqual(says(choose('space')), spaces);
    assert.equal(readAmount(spaces[0]), 123456789); // and you can paste it in a box
    writeThousands('comma');
});

test('an empty app does not fall over', () => {
    const book = makeBook(makeDocs({}), '2030-06-03');
    assert.equal(forecast(book).balance, 0);
    assert.equal(forecast(makeBook({}, '2030-06-03')).perDay, 0);
    assert.deepEqual(warnings(book), []);
});

test('the top number goes round: to spend, on hand, after bills', () => {
    const words = now => standings({added: 0, toPassOn: 0, ...now}).map(item => item.word + ' ' + item.amount);
    assert.deepEqual(words({balance: 900, afterBills: 400, free: -50}), ['to spend -50', 'on hand 900', 'after bills 400']);
    assert.deepEqual(words({balance: 900, afterBills: 400, free: 400}), ['to spend 400', 'on hand 900']); // no budgets
    assert.deepEqual(words({balance: 900, afterBills: 900, free: 300}), ['to spend 300', 'on hand 900']);   // all bills paid
    assert.deepEqual(words({balance: 900, afterBills: 900, free: 900}), ['to spend 900']);
    assert.deepEqual(words({balance: 700, added: 200, afterBills: 100, free: 0}), ['to spend 0', 'on hand 900', 'after bills 100']);
});

test('a payment you add changes the top numbers right away', () => {
    const at = (text, amount) => {
        const {docs, today, book} = example();
        const rows = [...book.rows, row(today, text, amount)];
        const now = forecast(example({rows}).book), was = forecast(book);
        return standings(now).map((item, i) => (item.amount - standings(was)[i].amount) / 100);
    };
    assert.deepEqual(at('CHOCOLATE', -25), [-25, -25, -25]); // no budget: it comes off everything
    assert.deepEqual(at('ENGEN', -300), [0, -300, -300]);    // that money was already kept for fuel
    assert.deepEqual(at('ENGEN', -1600), [-100, -1600, -1600]); // only what goes over the budget
});
