// One budget that several categories use together.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeBook} from '../js/book.js';
import {applied, removePayday, reversed, saveBudget, savePayday, saveThisTime, stopFrom, undoFrom} from '../js/changes.js';
import {budgetsIn, changesIn, forecast, planFor, spendingIn, timesOf, usualSpending} from '../js/engine.js';
import {activeIn, nameOf} from '../js/plan.js';
import {DRAWERS, effectOf, effectOfPlan, shareNote} from '../js/drawers.js';
import {FORMS} from '../js/forms.js';
import {warnings} from '../js/warnings.js';
import * as pages from '../js/pages.js';
import {daily, everyday, example, fromBank, PAID, R, row} from './made-up.js';

const NEXT = '2030-06-26', BEFORE = '2030-05-20';
const now = book => book.pay, next = book => book.coming[0];

/** 300 to Games and 100 to Snacks since payday, and 50 before it. */
function start(more = {}, extra = []) {
    let {docs, today} = example({
        rows: fromBank(1000, ['2030-05-10', 'TOY SHOP', -50], PAID, ['2030-06-01', 'TOY SHOP', -300], ['2030-06-01', 'KIOSK', -100], ...extra),
        rules: [['TOY SHOP', 'Games'], ['KIOSK', 'Snacks']], budgets: [], paydays: ['2030-04-25', '2030-05-24', '2030-06-25', '2030-07-25'], ...more});
    const app = {
        docs: () => docs,
        on: (day = today) => makeBook(docs, day),
        do(change) { const changes = change(app.on()); const undo = reversed(docs, changes); docs = applied(docs, changes); return () => docs = applied(docs, undo); },
        save: (more = {}, pay = now) => app.do(book => saveBudget(book, {...POOL, ...more}, pay(book))),
        lines: (day = today) => { const book = app.on(day); return budgetsIn(book, book.pay).everyday.map(line => `${line.name} ${line.limit / 100}`).sort(); },
        line: (day = today) => { const book = app.on(day); return budgetsIn(book, book.pay).everyday[0]; },
        plan: at => { const book = app.on(); return planFor(book, book.coming[at]).everyday.map(line => `${line.name} ${line.limit / 100}`).sort(); },
        c: (params = {}) => { const book = app.on(); return {docs, book, now: forecast(book), params, view: 0, search: {}, store: {}}; },
    };
    return app;
}
const POOL = {type: 'budget', category: 'Games', shared: ['Snacks'], kind: 'everyday', amount: R(1000), only: false};
const formOf = values => { const form = new FormData(); for (const [name, value] of Object.entries(values)) for (const one of [value].flat()) form.append(name, one); return form; };

test('two categories use one amount, and what one takes the other can not', () => {
    const app = start();
    const {free} = forecast(app.on());
    app.save();
    const line = app.line();
    assert.deepEqual([line.name, line.spent, line.left], ['Games and Snacks', R(400), R(600)]);
    assert.deepEqual(line.parts, [{category: 'Games', spent: R(300)}, {category: 'Snacks', spent: R(100)}]);
    assert.equal(forecast(app.on()).free, free - R(600)); // only what is not spent yet is kept, once
    assert.deepEqual(budgetsIn(app.on(), app.on().pay).unbudgeted, []);
    assert.equal(spendingIn(app.on(), app.on().pay).categories.length, 2); // still two categories
});

test('one can go past its half: that is fine until it is all gone together', () => {
    const app = start();
    app.save();
    const buy = (category, amount) => app.do(book => [{doc: '2030-06', id: 'x' + category, value: {...row('2030-06-03', category, -amount), chosen: category, order: 90}}]);
    const {free} = forecast(app.on());
    buy('Games', 450); // 750 of the 1,000 now, so 150 is left for snacks
    assert.deepEqual([app.line().left, app.line().over, forecast(app.on()).free], [R(150), 0, free]);
    assert.ok(!warnings(app.on()).some(w => w.over));
    buy('Snacks', 200); // 50 too much, by both together
    assert.deepEqual([app.line().over, forecast(app.on()).free], [R(50), free - R(50)]);
    assert.equal(warnings(app.on()).find(w => w.over).title, 'Games and Snacks are over by R50.');
});

test('what they had of their own makes way, also what was planned for later, and undo brings it all back', () => {
    const app = start({budgets: [everyday('Snacks', 200), {...everyday('Games', 900), begins: '2030-06-25'}, {...everyday('Snacks', 500), only: '2030-07-25'}, everyday('Fuel', 700)]});
    const before = structuredClone(app.docs());
    const undo = app.save();
    assert.deepEqual([app.lines(), app.plan(0), app.plan(1), app.lines(NEXT)], Array(4).fill(['Fuel 700', 'Games and Snacks 1000']));
    assert.deepEqual(app.lines(BEFORE), ['Fuel 700', 'Snacks 200']); // the payday before stays as it was
    undo();
    assert.deepEqual(app.docs(), before);
});

test('only from the next payday: now they are still on their own', () => {
    const app = start({budgets: [everyday('Games', 600), everyday('Snacks', 200)]});
    app.save({id: 'g0'}, next);
    assert.deepEqual([app.lines(), app.plan(0), app.plan(1)], [['Games 600', 'Snacks 200'], ['Games and Snacks 1000'], ['Games and Snacks 1000']]);
    const {everyday: [line]} = planFor(app.on(), app.on().coming[0]);
    assert.equal(line.was, R(600));
    const list = changesIn(app.on());
    assert.deepEqual(list.map(c => [nameOf(c.record), c.regrouped, Boolean(c.stops)]), [['Games and Snacks', true, false]]); // one line, and not three
    // "Don't change it": both are back on their own
    app.do(book => undoFrom(book, 'budget', list[0].record, book.coming[0]));
    assert.deepEqual([app.lines(), app.plan(0), changesIn(app.on())], [['Games 600', 'Snacks 200'], ['Games 600', 'Snacks 200'], []]);
});

test('for one payday only: after that they go on by themselves', () => {
    const app = start({budgets: [everyday('Games', 600), everyday('Snacks', 200)]});
    app.save({only: true});
    assert.deepEqual([app.lines(), app.plan(0)], [['Games and Snacks 1000'], ['Games 600', 'Snacks 200']]);
});

test('another amount, just this time, a third one, and on its own again', () => {
    const app = start();
    app.save();
    app.do(book => saveThisTime(book, timesOf(book, 'budget', book.budgets[0])[0], {once: R(1500)}));
    assert.deepEqual([app.lines(), app.plan(0)], [['Games and Snacks 1500'], ['Games and Snacks 1000']]);
    app.do(book => saveThisTime(book, timesOf(book, 'budget', book.budgets[0])[0]));
    const id = () => app.on().budgets.at(-1).id;
    app.save({id: id(), shared: undefined, amount: R(1200)}); // nothing said about sharing: it stays
    assert.deepEqual(app.lines(), ['Games and Snacks 1200']);
    app.save({id: id(), shared: ['Snacks', 'Fuel']}, next);
    assert.deepEqual([app.lines(), app.plan(0)], [['Games and Snacks 1200'], ['Games, Snacks and Fuel 1000']]);
    app.save({id: id(), shared: []}, next);
    assert.deepEqual([app.lines(), app.plan(0)], [['Games and Snacks 1200'], ['Games 1000']]);
});

test('by the day works too, a bill can not share', () => {
    const app = start();
    app.save({kind: 'daily', amount: R(20)});
    assert.deepEqual([app.line().aDay, app.line().spent, app.line().parts.length], [R(20), R(400), 2]);
    const other = start();
    other.save({kind: 'bill', dueDay: 5});
    assert.equal(other.on().budgets[0].shared, undefined);
});

test('stopping it, and moving or removing the payday it starts on', () => {
    const app = start();
    app.save({}, next);
    app.do(book => savePayday(book, '2030-06-24', '2030-06-25'));
    assert.deepEqual([app.lines(), app.plan(0)], [[], ['Games and Snacks 1000']]);
    app.do(book => stopFrom(book, 'budget', book.budgets[0], book.coming[1]));
    assert.deepEqual([app.plan(0), app.plan(1)], [['Games and Snacks 1000'], []]);
    app.do(book => removePayday(book, '2030-06-24'));
    assert.ok(app.lines().length <= 1);
});

test('two phones at once: a category never counts in two budgets', () => {
    const pay = {start: '2030-05-24', end: '2030-06-25'};
    const make = (id, category, shared, begins) => ({id, category, shared, begins, order: 1});
    const names = records => activeIn(records, pay).map(record => record.id);
    assert.deepEqual(names([make('a', 'Games', ['Snacks'], '2030-05-24'), make('b', 'Snacks', [], '2030-04-25')]), ['a']);
    // a goes before b, and b before c. b is out, so c has nobody in its way.
    assert.deepEqual(names([make('c', 'Fuel', [], '2030-03-25'), make('b', 'Snacks', ['Fuel'], '2030-04-25'), make('a', 'Games', ['Snacks'], '2030-05-24')]), ['c', 'a']);
});

test('the form: what you choose is what you get, and it says so first', () => {
    const app = start({budgets: [{...everyday('Games', 900), begins: '2030-06-25'}, everyday('Fuel', 700)]});
    const values = {type: 'budget', pay: '2030-05-24', category: 'Games', kind: 'everyday', amount: '1000', only: 'no', sharing: 'yes', shared: ['Snacks']};
    assert.match(String(DRAWERS.budget(app.c(), {category: 'Games'})), /name="shared" value="Snacks"/);
    const note = shareNote(app.c(), formOf(values));
    assert.match(note, /R500 each.*Together you spent R400 since 24 May\./);
    const result = FORMS.budget(app.c(), formOf(values));
    assert.match(result.message, /^Games and Snacks: R1,000\.$/);
    const {text} = effectOfPlan(app.c(), result.changes, result.plan);
    assert.match(text, /^This replaces the R900 you had for Games from 25 Jun\. You spent R400 of it\. The other R600 is set aside until 25 Jun\./);
    app.do(() => result.changes);
    assert.deepEqual([app.lines(), app.plan(0)], [['Fuel 700', 'Games and Snacks 1000'], ['Fuel 700', 'Games and Snacks 1000']]);
    assert.match(FORMS.budget(app.c(), formOf({...values, category: 'snacks', shared: []})).mistake, /already shares a budget/);
    assert.match(FORMS.budget(app.c(), formOf({...values, category: 'Fuel', id: 'g1'})).mistake, /can't share/);
});

test('the pages and the payment form know it is shared', () => {
    const app = start();
    app.save();
    const together = String(pages.category(app.c({name: 'Games', together: 'yes'})));
    assert.match(together, /<h1>Games and Snacks<\/h1>/);
    assert.match(together, /R500 each if split evenly/);
    assert.match(String(pages.category(app.c({name: 'Snacks'}))), /R100\.00.*Shares R1,000 with Games\. <strong>R600\.00<\/strong> left for both\./s);
    for (const page of ['home', 'budget']) assert.match(String(pages[page](app.c())), /Games R300 · Snacks R100/);
    assert.match(String(pages.budget(app.c({pay: '2030-06-25'}))), /Games and Snacks/);
    assert.match(String(DRAWERS.working(app.c(), {})), /Kept for games and snacks/);
    const bought = [{doc: '2030-06', id: 'x', value: {...row('2030-06-03', 'Crisps', -40), chosen: 'Snacks', order: 90}}];
    assert.match(effectOf(app.c(), bought, {category: 'Snacks', amount: -4000, date: '2030-06-03'}).text, /^Games and Snacks: R560 of R1,000 left\./);
});

test('the pace of your free money leaves out everything a budget is for', () => {
    const rows = [['2030-04-20', 'KIOSK', -10], ['2030-04-25', 'ACME SALARY', 20000]];
    const app = start({rows: fromBank(1000, ...rows, PAID, ['2030-06-01', 'KIOSK', -430])});
    assert.ok(usualSpending(app.on()).perDay > 0);
    app.save();
    assert.equal(usualSpending(app.on()).perDay, 0);
});
