// Planning: just this time, from a payday on, and paydays that still have to come.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeBook} from '../js/book.js';
import {applied, removePayday, restore, reversed, saveBudget, saveFromNowOn, savePayday, savePot, saveSteady, saveThisTime, stopFrom, undoFrom, wasPaid} from '../js/changes.js';
import {billsIn, budgetsIn, changesIn, forecast, planFor, recordsOf, timesOf} from '../js/engine.js';
import {goalDate, savingAhead, stillToSave} from '../js/savings.js';
import {usualOn} from '../js/plan.js';
import {DRAWERS} from '../js/drawers.js';
import {effectOfPlan} from '../js/effects.js';
import {whole} from '../js/money.js';
import {bill, daily, everyday, example, fromBank, PAID, R} from './made-up.js';

/** A small app without a screen: do something, and look at the book again on any day. */
function start(more = {}) {
    let {docs, today} = example(more);
    const app = {
        on: (day = today) => makeBook(docs, day),
        look: () => ({docs, book: app.on()}),
        do(change) { const changes = change(app.on()); const undo = reversed(docs, changes); docs = applied(docs, changes); return () => docs = applied(docs, undo); },
        find: (name, type = 'budget', day = today) => recordsOf(app.on(day), type).find(record => record.category === name),
        times: (name, type = 'budget') => timesOf(app.on(), type, app.find(name, type)),
        line: (name, day = today) => { const book = app.on(day); return budgetsIn(book, book.pay).everyday.find(line => line.budget.category === name); },
        plan: at => { const book = app.on(); return planFor(book, book.coming[at]); },
    };
    return app;
}
const once = (app, name, at, different, type) => app.do(book => saveThisTime(book, app.times(name, type)[at], different));
const NEXT = '2030-06-26', LAST = '2030-07-26'; // days in the two stretches after this one

test('just this time: another amount until payday, and then it is as usual', () => {
    const app = start();
    const before = forecast(app.on()).free;
    const undo = once(app, 'Fuel', 0, {once: R(500)});
    assert.equal(app.line('Fuel').limit, R(500));
    assert.equal(forecast(app.on()).free, before + R(1000));
    assert.equal(app.line('Fuel', NEXT).limit, R(1500));
    undo();
    assert.equal(app.line('Fuel').limit, R(1500));
});

test('it works for a daily budget too, with the amount and the start', () => {
    const app = start();
    once(app, 'Groceries', 0, {once: R(80), from: '2030-06-10'});
    const line = app.line('Groceries');
    assert.deepEqual([line.aDay, line.from, line.limit], [R(80), '2030-06-10', R(80 * 15)]);
    assert.equal(app.line('Groceries', NEXT).aDay, R(100));
});

test('a bill can cost something else once, and the next one is not guessed from that', () => {
    const rows = fromBank(1000, PAID, ['2030-05-25', 'FLAT RENT', -8000], ['2030-06-04', 'WIFI SHOP', -900]);
    const app = start({rows, rules: [['FLAT RENT', 'Rent'], ['WIFI SHOP', 'Wifi']]});
    const wifi = (day, due) => { const book = app.on(day); return billsIn(book, book.pay).find(b => b.due === due); };
    app.do(book => saveThisTime(book, {type: 'budget', record: app.find('Wifi'), pay: book.pay, due: '2030-06-05'}, {once: R(900)}));
    assert.equal(wifi(undefined, '2030-06-05').paid, true);
    assert.equal(wifi(NEXT, '2030-07-05').expected, R(700)); // and not 900
});

test('left out just this time, also when it was saved the old way', () => {
    const app = start();
    const undo = once(app, 'Fuel', 0, {skip: true});
    assert.equal(app.line('Fuel').skipped, true);
    assert.equal(app.line('Fuel', NEXT).skipped, false);
    undo();
    const old = start({budgets: [{...everyday('Fuel', 1500), skipped: ['2030-05']}, {...bill('Wifi', 700, 5), skipped: ['2030-06']}, daily('Groceries', 100, '2030-06-10')]});
    assert.deepEqual(changesIn(old.on()).map(c => [c.record.category, c.skip, c.from]), [['Fuel', true, null], ['Wifi', true, null], ['Groceries', false, '2030-06-10']]);
    for (const {record, ...time} of changesIn(old.on())) old.do(book => saveThisTime(book, {...time, record: old.find(record.category)}));
    assert.deepEqual(changesIn(old.on()), []); // every one can be put back
});

test('from a payday on: earlier ones stay as they were, and so does one you already planned', () => {
    const app = start();
    once(app, 'Fuel', 2, {once: R(900)});
    app.do(book => saveBudget(book, {id: app.find('Fuel').id, category: 'Fuel', kind: 'everyday', amount: R(1800)}, book.coming[0]));
    assert.equal(app.line('Fuel').limit, R(1500));
    assert.equal(app.line('Fuel', NEXT).limit, R(1800));
    assert.equal(app.line('Fuel', LAST).limit, R(900));
    assert.deepEqual(changesIn(app.on()).map(c => c.label), ['from 25 Jun', '25 Jul to about 22 Aug']);
    app.do(book => undoFrom(book, 'budget', app.find('Fuel'), book.coming[0]));
    assert.equal(app.line('Fuel', NEXT).limit, R(1500));
});

test('"from now on" also ends what was different just now', () => {
    const app = start();
    once(app, 'Fuel', 0, {once: R(500)});
    app.do(book => saveBudget(book, {id: app.find('Fuel').id, category: 'Fuel', kind: 'everyday', amount: R(1200)}));
    assert.equal(app.line('Fuel').limit, R(1200));
    assert.equal(app.line('Fuel', NEXT).limit, R(1200));
});

test('a budget can be there for one payday only, now or later', () => {
    const app = start();
    app.do(book => saveBudget(book, {category: 'Gifts', kind: 'everyday', amount: R(800), only: true}));
    app.do(book => saveBudget(book, {category: 'Tyres', kind: 'everyday', amount: R(3000), only: true}, book.coming[0]));
    const names = day => { const book = app.on(day); return budgetsIn(book, book.pay).everyday.map(line => line.budget.category).sort(); };
    assert.deepEqual(names(), ['Fuel', 'Gifts', 'Groceries']);
    assert.deepEqual(names(NEXT), ['Fuel', 'Groceries', 'Tyres']);
    assert.deepEqual(names(LAST), ['Fuel', 'Groceries']);
});

test('stopping a budget keeps it in the paydays before', () => {
    const app = start();
    const undo = app.do(book => stopFrom(book, 'budget', app.find('Fuel'), book.coming[0]));
    assert.equal(app.line('Fuel').limit, R(1500));
    assert.equal(app.line('Fuel', NEXT), undefined);
    undo();
    assert.equal(app.line('Fuel', NEXT).limit, R(1500));
    app.do(book => saveBudget(book, {category: 'Pets', kind: 'everyday', amount: R(300)}));
    app.do(book => stopFrom(book, 'budget', app.find('Pets'), book.pay));
    assert.equal(app.find('Pets'), undefined); // it never counted, so it is really gone
});

test('the next payday starts as a copy of now, with a raise and more savings', () => {
    const app = start();
    const usual = app.plan(0);
    // 20000 in, 8000 rent, 700 wifi, 1500 fuel, 30 days of 100, 1000 to savings
    assert.deepEqual([usual.moneyIn, usual.inBills, usual.inBudgets, usual.savings[0].amount, usual.left], [20000, 8700, 4500, 1000, 5800].map(R));
    const today = () => { const {savings, ...now} = forecast(app.on()); return {...now, savings: savings.map(item => item.left)}; }, now = today();
    app.do(book => saveBudget(book, {type: 'income', id: 'salary', category: 'Salary', kind: 'everyday', amount: R(22000)}, book.coming[0]));
    app.do(book => saveFromNowOn(book, {type: 'saving', record: book.pots[0], pay: book.coming[0], due: null}, R(1500)));
    app.do(book => saveBudget(book, {type: 'income', category: 'Bonus', kind: 'everyday', amount: R(500), only: true}, book.coming[0]));
    assert.equal(app.plan(0).left, R(5800 + 2000 - 500 + 500));
    assert.deepEqual(app.plan(0).incomes.map(i => [i.record.category, i.was, i.amount]), [['Salary', R(20000), R(22000)], ['Bonus', null, R(500)]]);
    assert.equal(app.plan(1).left, app.plan(0).left - R(500) + R(100)); // no bonus, and one day of groceries less: the 25th is a Sunday
    assert.deepEqual(today(), now); // planning never changes what you have today
    assert.equal(app.on().pots[0].monthly, R(1000));
    assert.equal(app.on(NEXT).pots[0].monthly, R(1500));
});

test('a bonus once does not become your usual salary', () => {
    const rows = fromBank(1000, ['2030-04-24', 'ACME SALARY', 20000], ['2030-05-24', 'ACME SALARY', 30000]);
    const app = start({rows, paydays: ['2030-04-24', '2030-05-24', '2030-06-25']});
    assert.equal(app.plan(0).moneyIn, R(30000));
    app.do(book => saveThisTime(book, {type: 'income', record: book.incomes[0], pay: book.pay, due: null}, {once: R(30000)}));
    assert.equal(app.plan(0).moneyIn, R(20000));
});

test('a planned raise is a guess until it lands: then what you really got counts', () => {
    const plain = fromBank(1000, PAID), landed = fromBank(1000, PAID, ['2030-06-25', 'ACME SALARY', 21500]);
    const income = {salary: {category: 'Salary', order: 0, amount: R(20000), later: {'2030-06-25': R(22000), '2030-07-25': R(23000)}}};
    const at = (rows, day) => makeBook({...example({rows}).docs, income}, day).incomes[0];
    assert.equal(usualOn(at(plain, '2030-06-03'), '2030-06-25'), R(22000));
    assert.equal(usualOn(at(landed, NEXT), '2030-06-25'), R(21500));
    assert.equal(usualOn(at(landed, NEXT), '2030-07-25'), R(23000)); // still to come, so still your plan
});

test('what you planned moves with the payday, and goes with it', () => {
    const app = start();
    once(app, 'Fuel', 1, {once: R(900)});
    app.do(book => saveBudget(book, {type: 'income', id: 'salary', category: 'Salary', kind: 'everyday', amount: R(22000)}, book.coming[0]));
    const undo = app.do(book => savePayday(book, '2030-06-28', '2030-06-25'));
    assert.equal(app.line('Fuel').limit, R(1500)); // not suddenly now
    assert.equal(app.line('Fuel', '2030-06-28').limit, R(900));
    assert.equal(app.plan(0).moneyIn, R(22000));
    undo();
    const back = app.do(book => wasPaid(book, '2030-06-21')); // paid early
    assert.equal(app.line('Fuel', '2030-06-21').limit, R(900));
    back();
    app.do(book => removePayday(book, '2030-06-25'));
    assert.equal(app.line('Fuel').limit, R(1500));
});

test('savings keep what you planned for later when you change something else about them', () => {
    const app = start();
    app.do(book => saveFromNowOn(book, {type: 'saving', record: book.pots[0], pay: book.coming[0], due: null}, R(1500)));
    assert.equal(app.on().pots[0].usually, R(1500));
    app.do(book => savePot(book, {...book.pots[0], name: 'Boat', rate: 0}));
    assert.deepEqual([app.on().pots[0].name, app.on().pots[0].monthly, app.on(NEXT).pots[0].monthly], ['Boat', R(1000), R(1500)]);
});

// R10000 to go for, R500 there. Paydays: 25 June, 25 July, and then one a month.
const reach = (app, day, then) => { const book = app.on(day); return goalDate(book, forecast(book), book.pots[0], then); };
const saveOn = (app, at, different) => app.do(book => saveThisTime(book, {type: 'saving', record: book.pots[0], pay: book.coming[at], due: null}, different));
const saveFrom = (app, at, amount) => app.do(book => saveFromNowOn(book, {type: 'saving', record: book.pots[0], pay: book.coming[at], due: null}, amount));
const ahead = app => { const book = app.on(); return savingAhead(book, book.pots[0]); };
const BROKE = {rows: fromBank(-19000, PAID)}; // nothing left to save before payday

test('when you reach the goal: every payday counts for what you planned for it', () => {
    const app = start(BROKE);
    assert.equal(reach(app), '2031-03-25', 'R9500 at R1000 is ten paydays');
    assert.deepEqual(ahead(app), {steps: [], then: R(1000)});
    saveOn(app, 0, {skip: true});
    assert.equal(reach(app), '2031-04-25', 'one left out is one later');
    saveOn(app, 1, {once: R(4500)});
    assert.deepEqual(ahead(app).steps.map(step => step.amount), [0, R(4500)]);
    assert.equal(reach(app), '2030-12-25', 'R4500 in July, and five times R1000');
    assert.equal(reach(app, undefined, R(5000)), '2030-08-23');
    assert.equal(reach(app, undefined, 0), null);
    assert.equal(reach(app, undefined, 1), Infinity);
});

test('the goal can be reached on a payday you planned by itself', () => {
    const app = start(BROKE);
    saveOn(app, 1, {once: R(8500)});
    assert.equal(reach(app), '2030-07-25');
});

test('what you still save before payday counts, if there is money for it', () => {
    const rich = start({budgets: []}), poor = start(BROKE);
    const still = app => { const book = app.on(); return stillToSave(book, forecast(book)).reduce((all, {left}) => all + left, 0); };
    assert.equal(still(rich), R(1000));
    assert.equal(still(poor), 0);
    assert.equal(reach(rich), '2031-02-25', 'one payday earlier');
});

test('one steady amount for after the paydays you planned one by one', () => {
    const app = start(BROKE);
    saveOn(app, 0, {skip: true});
    saveFrom(app, 1, R(600));
    app.do(book => saveSteady(book, book.pots[0], R(800)));
    const {steps, then} = ahead(app);
    assert.deepEqual([...steps.map(step => step.amount), then], [0, R(600), R(800)]);
    assert.equal(app.on().pots[0].monthly, R(1000), 'now stays as it is');
    app.do(book => savePayday(book, '2030-08-23')); // a new payday gets the steady amount
    assert.deepEqual(ahead(app).steps.map(step => step.amount), [0, R(600), R(800)]);
    app.do(book => savePayday(book, '2030-07-22', '2030-07-25')); // and one that moves keeps its own
    assert.deepEqual(ahead(app).steps.map(step => step.amount), [0, R(600), R(800)]);
    saveOn(app, 2, {skip: true});
    app.do(book => saveSteady(book, book.pots[0], R(900)));
    assert.deepEqual([ahead(app).steps.at(-1).skip, ahead(app).then], [true, R(900)]);
});

test('if every payday is the same, a new amount is for all of them', () => {
    const app = start(BROKE);
    app.do(book => saveSteady(book, book.pots[0], R(2000)));
    assert.deepEqual(ahead(app), {steps: [], then: R(2000)});
    assert.deepEqual([app.on().pots[0].monthly, app.on(NEXT).pots[0].monthly], [R(1000), R(2000)]);
    const alone = start({...BROKE, paydays: ['2030-05-24']}); // no next payday known
    alone.do(book => saveSteady(book, book.pots[0], R(2000)));
    assert.deepEqual([alone.on().pots[0].monthly, alone.on('2030-06-24').pots[0].monthly], [R(1000), R(2000)]);
    assert.equal(reach(alone), '2030-10-24');
});

test('a backup brings the plan back', () => {
    const app = start();
    app.do(book => saveBudget(book, {type: 'income', category: 'Side job', kind: 'everyday', amount: R(500)}, book.coming[0]));
    const {docs} = example();
    assert.ok(restore(docs, {income: {x: {}}}).some(change => change.doc === 'income'));
});

test('adding a budget starts with your categories, and what you spent before counts', () => {
    const rows = fromBank(1000, PAID, ['2030-06-01', 'CITY CINEMA', -250], ['2030-06-02', 'MOM GIFT', -100]);
    const app = start({rows, rules: [['CITY CINEMA', 'Fun'], ['MOM GIFT', 'Not mine']], leftOut: ['Not mine']});
    const book = app.on();
    const offered = data => [...String(DRAWERS.budget({book}, data)).matchAll(/data-category="([^"]*)"/g)].map(found => found[1]);
    assert.ok(offered({}).includes('Fun'));
    for (const name of ['Fuel', 'Groceries', 'Income', 'Not mine', 'Savings']) assert.ok(!offered({}).includes(name), name); // has one, or never needs one
    app.do(book => saveBudget(book, {category: 'fun', kind: 'everyday', amount: R(2000)}));
    assert.deepEqual([app.line('Fun').spent, app.line('Fun').limit], [R(250), R(2000)]);
});

// ---------- One budget, never two ----------

const FUN = {category: 'Fun', kind: 'everyday', amount: R(2000)};
const now = book => book.pay, next = book => book.coming[0];
const add = (app, pay, more = {}) => app.do(book => saveBudget(book, {...FUN, ...more}, pay(book)));
/** What Fun is in this stretch and the two after it. */
const funs = app => [undefined, NEXT, LAST].map(day => { const book = app.on(day); const found = budgetsIn(book, book.pay).everyday.filter(line => line.budget.category.toLowerCase() === 'fun');
    assert.ok(found.length < 2, 'twice on ' + book.today); return found[0] ? found[0].limit / 100 : null; });

test('a budget planned for later is not there yet, and becomes the current one on payday', () => {
    const app = start(), {free} = forecast(app.on());
    add(app, next);
    assert.deepEqual(funs(app), [null, 2000, 2000]);
    assert.equal(forecast(app.on()).free, free); // it takes nothing from you today
    const rolled = app.on('2030-06-25');
    assert.ok(budgetsIn(rolled, rolled.pay).everyday.some(line => line.budget.category === 'Fun'));
    assert.deepEqual(changesIn(rolled), []); // nothing left to announce
});

test('the same one again for now: it starts now, and it stays one', () => {
    const app = start();
    add(app, next);
    const undo = add(app, now, {category: 'fun'});
    assert.deepEqual(funs(app), [2000, 2000, 2000]);
    assert.equal(app.on().budgets.filter(b => b.category === 'Fun').length, 1);
    assert.deepEqual(changesIn(app.on()), []); // the same amount, so nothing changes
    undo();
    assert.deepEqual(funs(app), [null, 2000, 2000]);
    add(app, now, {amount: R(500)}); // another amount: what you planned stays
    assert.deepEqual(funs(app), [500, 2000, 2000]);
    assert.equal(app.on().budgets.filter(b => b.category === 'Fun').length, 1);
});

test('only for now, or another kind, next to one that was planned', () => {
    const app = start();
    add(app, next);
    const undo = add(app, now, {amount: R(300), only: true});
    assert.deepEqual(funs(app), [300, 2000, 2000]);
    undo();
    add(app, now, {kind: 'daily', amount: R(10)});
    assert.deepEqual(funs(app), [320, 2000, 2000]); // R10 a day for 32 days
    app.do(book => undoFrom(book, 'budget', book.budgets.find(b => b.begins === '2030-06-25'), next(book)));
    assert.deepEqual(funs(app), [320, 300, 290]); // the plan is off, so it stays R10 a day
});

test('the other way around, and two phones at once', () => {
    const app = start();
    add(app, now);
    add(app, next, {amount: R(1000)});
    assert.deepEqual(funs(app), [2000, 1000, 1000]);
    assert.equal(app.on().budgets.filter(b => b.category === 'Fun').length, 1);
    const twice = start({budgets: [everyday('Fun', 2000), everyday('Fun', 1500), {...everyday('fun', 900), begins: '2030-06-25'}]});
    assert.deepEqual(funs(twice), [1500, 900, 900]); // saved twice somehow: still counted once
});

test('stopping it, bringing it back and moving the payday never makes two', () => {
    const app = start();
    add(app, now);
    app.do(book => stopFrom(book, 'budget', app.find('Fun'), next(book)));
    assert.deepEqual(funs(app), [2000, null, null]);
    add(app, next, {amount: R(700)});
    assert.deepEqual(funs(app), [2000, 700, 700]);
    app.do(book => undoFrom(book, 'budget', book.budgets.find(b => b.ends), next(book)));
    assert.deepEqual(funs(app), [2000, 700, 700]);
    app.do(book => savePayday(book, '2030-06-24', '2030-06-25'));
    assert.deepEqual(funs(app), [2000, 700, 700]);
});

test('stored twice by an older version: one to see, and deleting it really deletes it', () => {
    const app = start({budgets: [{...everyday('Fun', 2000), begins: '2030-06-25'}, {...everyday('Fun', 2000), begins: '2030-05-24'}]});
    assert.deepEqual([funs(app), changesIn(app.on())], [[2000, 2000, 2000], []]);
    const undo = app.do(book => stopFrom(book, 'budget', book.budgets.find(b => b.begins === '2030-05-24'), book.pay));
    assert.deepEqual(funs(app), [null, null, null]);
    undo();
    app.do(book => stopFrom(book, 'budget', book.budgets.find(b => b.begins === '2030-06-25'), next(book)));
    assert.deepEqual(funs(app), [2000, null, null]);
});

test('the drawer opens with one of its times chosen', () => {
    const {docs, book} = example();
    const chosen = data => [...String(DRAWERS.budget({docs, book, now: forecast(book)}, data)).matchAll(/name="time" value="([^"]*)" checked/g)].map(found => found[1]);
    assert.deepEqual(chosen({id: 'g1'}), ['2030-06']);                 // the wifi, on its next day
    assert.deepEqual(chosen({id: 'g1', key: '2030-07'}), ['2030-07']);
    assert.deepEqual(chosen({id: 'g1', pay: '2030-05-24'}), []);       // you came from this payday: nothing to ask
});

test('before you save a budget you see what it does: only what is not spent yet is set aside', () => {
    const rows = fromBank(5000, PAID, ['2030-06-01', 'CITY CINEMA', -600]);
    const app = start({rows, rules: [['CITY CINEMA', 'Fun']]});
    const see = (more, pay = now) => { const {docs, book} = app.look(); return effectOfPlan({docs, book, now: forecast(book)}, saveBudget(book, {...FUN, ...more}, pay(book)), {pay: pay(book), category: 'Fun'}); };
    const {free} = forecast(app.on());
    assert.equal(see({}).text, `You spent R600 of it. The other R1,400 is set aside until 25 Jun. You go from ${whole(free)} to spend to ${whole(free - R(1400))} to spend.`);
    assert.equal(see({amount: R(550)}).text, 'You already spent R600, so this is R50 over. What you have left stays the same.');
    assert.match(see({}, next).text, /^That makes the plan from 25 Jun R[\d,]+ not planned\. It is R[\d,]+ not planned now\.$/);
    add(app, now);
    assert.equal(forecast(app.on()).free, free - R(1400)); // and that is what happens
    assert.equal(see({}).text, ''); // the same again changes nothing
    assert.match(String(DRAWERS.budget({book: app.on()}, {category: 'Fun'})), /You spent R600 since 24 May\./);
});
