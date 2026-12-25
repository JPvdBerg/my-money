// Something inside a budget: hair products in your groceries. One budget, one amount, and if you want a
// limit for that one part. Nothing about your money may change because of it.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applied, putInside, renameCategory, takeOut} from '../js/changes.js';
import {makeBook} from '../js/book.js';
import {budgetsIn, everydayLine, forecast, planFor} from '../js/engine.js';
import {activeIn, nameOf} from '../js/plan.js';
import {BUTTONS, FORMS} from '../js/forms.js';
import {DRAWERS} from '../js/drawers.js';
import {effectOf, effectOfInside, effectOfPlan} from '../js/effects.js';
import {warnings} from '../js/warnings.js';
import * as pages from '../js/pages.js';
import {bill, daily, everyday, fromBank, PAID, R, row, smallApp} from './made-up.js';

const BEFORE = '2030-05-20', NEXT = '2030-06-26';
const form = values => { const data = new FormData(); for (const [name, value] of Object.entries(values)) for (const one of [value].flat()) data.append(name, value === undefined ? '' : one); return data; };
/** 600 of the groceries is gone, of which 89 went to a shampoo that is still under Groceries. */
function start(more = {}) {
    const app = smallApp({budgets: [everyday('Groceries', 1500), everyday('Fuel', 700), bill('Rent', 8000)], paydays: ['2030-04-25', '2030-05-24', '2030-06-25', '2030-07-25'],
        rows: [...fromBank(1000, ['2030-05-10', 'CORNER SPAR', -50], PAID, ['2030-05-25', 'FLAT RENT', -8000], ['2030-06-01', 'CORNER SPAR', -511]), row('2030-06-02', 'Shampoo', -89, {chosen: 'Groceries'})], ...more});
    const line = when => { const book = app.on(when); return budgetsIn(book, book.pay).everyday.find(one => one.budget.category === 'Groceries'); };
    const c = (params = {}) => { const {docs, book} = app.look(); return {docs, book, now: forecast(book), params, view: 0, search: {}, store: {}}; };
    const send = (name, values) => { const {docs, book} = app.look(), result = FORMS[name]({docs, book, now: forecast(book)}, form(values)); return {...result, ...(result.changes && {undo: app.do(() => result.changes)})}; };
    return {...app, line, c, send, budget: when => line(when).budget};
}
const inside = (app, values) => app.send('inside', {id: app.budget().id, newCategory: 'Hair products', most: '', ...values});

test('hair products in the groceries: one budget, its own name, and not a rand of difference', () => {
    const app = start(), {free, setAside} = forecast(app.on()), before = structuredClone(app.look().docs);
    const {message, undo} = inside(app);
    assert.equal(message, 'Hair products is part of Groceries now.');
    assert.deepEqual([forecast(app.on()).free, forecast(app.on()).setAside], [free, setAside]);
    const line = app.line();
    assert.deepEqual([line.name, line.limit, line.spent, line.left], ['Groceries', R(1500), R(600), R(900)]);
    assert.deepEqual(line.parts, [{category: 'Groceries', spent: R(600)}, {category: 'Hair products', spent: 0}]);
    assert.equal(app.line(BEFORE).parts.length, 0); // the payday before stays as it was
    assert.deepEqual(planFor(app.on(), app.on().coming[0]).everyday.map(one => one.name).sort(), ['Fuel', 'Groceries']);
    undo();
    assert.deepEqual(app.look().docs, before);
});

test('at the till: a new category goes right into a budget, and one Undo takes back both', () => {
    const app = start(), before = structuredClone(app.look().docs), {free} = forecast(app.on());
    const values = {kind: 'out', amount: '45+30', text: 'Conditioner', newCategory: 'hair products', under: app.budget().id, when: '2030-06-03', account: 'bank'};
    const {docs, book} = app.look(), now = forecast(book), said = FORMS.entry({docs, book}, form(values));
    const {id, value} = said.changes[0], effect = effectOf({docs, book, now}, said.changes, {...value, id, category: 'hair products'});
    assert.match(effect.text, /^Groceries: R825 of R1,500 left\./);
    const {undo} = app.send('entry', values);
    assert.deepEqual(app.line().parts, [{category: 'Groceries', spent: R(600)}, {category: 'hair products', spent: R(75)}]);
    assert.equal(forecast(app.on()).free, free); // that money was kept for the groceries already
    undo();
    assert.deepEqual(app.look().docs, before);
    // Without a new name there is nothing to put in a budget, whatever is still picked there.
    assert.equal(FORMS.entry({docs, book}, form({...values, newCategory: '', category: 'Fuel'})).changes.length, 1);
    assert.match(FORMS.entry({docs, book}, form({...values, newCategory: 'Fuel'})).mistake, /Fuel has a budget of its own/);
    assert.match(FORMS.entry({docs, book}, form({...values, newCategory: 'Rent'})).mistake, /Rent is a bill/);
});

test('the same for a payment from the bank, and for a part of one', () => {
    const app = start(), {id} = app.on().rows.find(one => one.text === 'CORNER SPAR'), under = app.budget().id;
    app.send('part', {id, was: '', amount: '100', newCategory: 'Hair products', under});
    assert.deepEqual(app.line().parts.map(part => part.spent), [R(500), R(100)]);
    app.send('categorise', {id: app.on().rows.find(one => one.text === 'FLAT RENT').id, newCategory: 'Pots', scope: 'one', under: app.budget().id});
    assert.deepEqual(app.line().parts.map(part => part.category), ['Groceries', 'Hair products', 'Pots']);
});

test('at most so much of it: that only warns you, and no money is kept for it', () => {
    const app = start(), {free} = forecast(app.on());
    assert.equal(inside(app, {most: '150'}).message, 'Hair products: at most R150 of Groceries.');
    const buy = amount => app.send('entry', {kind: 'out', amount, text: 'Shampoo', category: 'Hair products', when: '2030-06-03', account: 'bank', newCategory: ''});
    buy('89');
    assert.deepEqual(app.line().parts[1], {category: 'Hair products', spent: R(89), most: R(150), over: 0});
    assert.deepEqual([forecast(app.on()).free, warnings(app.on()).filter(one => one.over)], [free, []]);
    const {message} = buy('101');
    assert.match(message, /Hair products is over by R40\./);
    assert.deepEqual([app.line().parts[1].over, app.line().over, forecast(app.on()).free], [R(40), 0, free]);
    assert.match(String(pages.budget(app.c())), /Groceries[^]*Hair products <strong class="over">R40 over/);
    assert.equal(planFor(app.on(), app.on().coming[0]).everyday.find(one => one.budget.category === 'Groceries').parts[1].most, R(150)); // every payday
});

test('what you planned for the budget goes along: once, from a payday on, and later', () => {
    const record = {...daily('Groceries', 100), once: {'2030-05-24': R(85), '2030-04-25': R(60)}, later: {'2030-07-25': R(120)}, starts: ['2030-05-28', '2030-06-28'], skipped: ['2030-04', '2030-07-25']};
    const app = start({budgets: [record, everyday('Fuel', 700)]}), was = app.line(), plans = () => app.on().coming.map(pay => { const {limit, from, skipped, usual} = everydayLine(app.on(), activeIn(app.on().budgets, pay).find(one => one.category === 'Groceries'), pay); return [limit, from, skipped, usual]; });
    const before = plans(), earlier = app.line(BEFORE).limit;
    inside(app);
    const line = app.line();
    assert.deepEqual([line.limit, line.from, line.once, line.usual, line.spent], [was.limit, was.from, was.once, was.usual, was.spent]);
    assert.deepEqual([plans(), app.line(BEFORE).limit], [before, earlier]);
    assert.equal(app.look().docs.budgets.g0.ends, '2030-05-24'); // the old one keeps the paydays before
});

test('a budget of its own makes way for it, and the panel says so', () => {
    const app = start({budgets: [everyday('Groceries', 1500), everyday('Hair products', 300)]}), {free} = forecast(app.on());
    const {docs, book} = app.look(), now = forecast(book), said = FORMS.inside({docs, book}, form({id: 'g0', newCategory: '', category: 'Hair products', most: ''}));
    assert.match(effectOfInside({docs, book, now}, said).rows[0].says, /This replaces the R300 you had for Hair products/);
    app.do(() => said.changes);
    assert.equal(forecast(app.on()).free, free + R(300));
    const other = start(), nothing = other.look(), quiet = FORMS.inside(nothing, form({id: 'g0', newCategory: 'Hair products', most: '150'}));
    assert.deepEqual(effectOfInside({...nothing, now: forecast(nothing.book)}, quiet).rows, [{says: 'Groceries stays R1,500, and Hair products comes out of it.'}]);
});

test('taking it out again, and what can not go in', () => {
    const app = start();
    inside(app, {most: '150'});
    const [before, {free}] = [app.line().spent, forecast(app.on())], {docs, book} = app.look();
    for (const [name, why] of [['Rent', /is a bill/], ['Savings', /something else/], ['Groceries', /in there already/], ['hair products', /in there already/], ['', /Say what it is/]]) assert.match(inside(app, {newCategory: name}).mistake, why, name);
    assert.match(inside(app, {newCategory: 'Soap', most: 'much'}).mistake, /is an amount/);
    assert.match(inside(app, {newCategory: 'Soap', most: '1600'}).mistake, /All of Groceries is R1,500/);
    assert.match(BUTTONS['take-out']({docs, book}, {id: app.budget().id, was: 'Hair products'}).message, /not part of Groceries any more/);
    app.do(book => takeOut(book, app.budget(), 'Hair products'));
    assert.deepEqual([app.budget().shared, app.budget().inside, app.budget().limits, app.line().spent, forecast(app.on()).free], [undefined, undefined, undefined, before, free]);
});

test('another name, for it and for the budget: the limit and the payments come along', () => {
    const app = start();
    inside(app, {most: '150'});
    app.send('entry', {kind: 'out', amount: '89', text: 'Shampoo', category: 'Hair products', when: '2030-06-03', account: 'bank', newCategory: ''});
    inside(app, {was: 'Hair products', newCategory: 'Hair', most: '200'});
    assert.deepEqual(app.line().parts[1], {category: 'Hair', spent: R(89), most: R(200), over: 0});
    app.do(book => renameCategory(book, 'Hair', 'Salon'));
    app.do(book => renameCategory(book, 'Groceries', 'Food shop'));
    const {book} = app.look(), line = budgetsIn(book, book.pay).everyday.find(one => one.parts.length);
    assert.deepEqual([line.name, line.parts[1]], ['Food shop', {category: 'Salon', spent: R(89), most: R(200), over: 0}]);
});

test('editing the budget keeps what is in it, and you choose what you call it', () => {
    const app = start();
    inside(app, {most: '150'});
    const values = {type: 'budget', id: app.budget().id, category: 'Groceries', kind: 'everyday', amount: '1800', only: 'no', pay: '2030-05-24', sharing: 'yes', shared: ['Hair products'], called: 'own'};
    app.send('budget', values);
    assert.deepEqual([app.line().name, app.line().limit, app.line().parts[1].most], ['Groceries', R(1800), R(150)]);
    assert.match(app.send('budget', {...values, called: 'all'}).message, /^Groceries and Hair products: R1,800/);
    assert.equal(app.line().name, 'Groceries and Hair products');
    app.send('budget', {...values, newShared: 'Soap'});
    assert.deepEqual([app.line().name, app.line().parts.map(part => part.category)], ['Groceries', ['Groceries', 'Hair products', 'Soap']]);
    app.send('budget', {...values, shared: [], newShared: ''});
    assert.deepEqual([app.line().parts, app.budget().inside, app.budget().limits], [[], undefined, undefined]);
});

test('the pages: the number you tap is the number on the page it opens', () => {
    const app = start();
    assert.match(String(pages.category(app.c({name: 'Groceries'}))), /data-open="inside"[^>]*>Add a budget inside it/);
    inside(app, {most: '150'});
    app.send('entry', {kind: 'out', amount: '89', text: 'Shampoo', category: 'Hair products', when: '2030-06-03', account: 'bank', newCategory: ''});
    const all = String(pages.category(app.c({name: 'Groceries', together: 'yes'})));
    assert.match(all, /<h1>Groceries<\/h1>[^]*data-open="budget"[^]*R811<\/span> <em class="">left[^]*What is in it[^]*Hair products[^]*R89 of R150[^]*Everything else[^]*R600/);
    assert.doesNotMatch(all, /Half is/);
    const part = String(pages.category(app.c({name: 'Hair products'})));
    assert.match(part, /data-open="inside" data-id="[^"]+" data-was="Hair products"[^]*R89<\/span> <em class="">spent[^]*of R150\. <strong>R61 left/);
    assert.equal(String(pages.category(app.c({name: 'Groceries'}))).match(/class="figure"[^]*?<\/p>/)[0], all.match(/class="figure"[^]*?<\/p>/)[0]); // it is called Groceries, so that is all of it
    const own = String(pages.category(app.c({name: 'Groceries', show: 'spent'})));
    assert.match(own, /data-open="budget"[^]*R600<\/span> <em class="">spent[^]*Without Hair products/);
    assert.match(String(DRAWERS.inside(app.c(), {id: app.budget().id, was: 'Hair products'})), /value="150"[^]*Take it out/);
    assert.match(String(DRAWERS.working(app.c(), {})), /Kept for groceries[^]*/);
});

test('budgets that share as equals look and work the way they did', () => {
    const app = start({budgets: [{...everyday('Groceries', 1500), shared: ['Fuel']}]}), line = app.line();
    assert.deepEqual([line.name, line.parts], ['Groceries and Fuel', [{category: 'Groceries', spent: R(600)}, {category: 'Fuel', spent: 0}]]);
    const page = String(pages.category(app.c({name: 'Groceries', together: 'yes'})));
    assert.match(page, /Who used what[^]*Half is R750/);
    assert.match(String(pages.category(app.c({name: 'Fuel'}))), /data-open="rename"[^]*Shares R1,500 with Groceries/);
    app.send('inside', {id: 'g0', newCategory: 'Soap', most: ''}); // it was called after both, so it still is
    assert.equal(nameOf(app.budget()), 'Groceries, Fuel and Soap');
});

test('only until payday: it stays one record, and is gone when the budget is', () => {
    const app = start({budgets: [{...everyday('Groceries', 1500), only: '2030-05-24'}]});
    inside(app);
    assert.equal(Object.keys(app.look().docs.budgets).length, 1);
    assert.equal(budgetsIn(app.on(NEXT), app.on(NEXT).pay).everyday.length, 0);
});
