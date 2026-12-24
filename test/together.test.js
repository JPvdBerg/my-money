// Your bank account, savings and card as one. What the app says about a payday to come has to be what
// you really have on that day, if you do what you planned.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {saveEntry} from '../js/changes.js';
import {cardAhead} from '../js/card.js';
import {budgetsIn, forecast} from '../js/engine.js';
import {allAhead, allNow} from '../js/together.js';
import {allTogether, home} from '../js/pages.js';
import {DRAWERS} from '../js/drawers.js';
import {bill, daily, everyday, R, smallApp} from './made-up.js';

const TODAY = '2030-06-03';
const CARD = {limit: R(15000), before: R(6000), from: '2030-06-01', rate: 20, category: 'Card', statementDay: 28, dueDay: 22};
const RAIN = {name: 'Rainy day', keep: true, monthly: R(300), before: R(40000), from: '2030-06-01', order: 1, rates: {'2030-06-01': 7}};
const BIKE = {name: 'Bicycle', target: R(10000), monthly: R(1000), before: R(500), from: '2030-05-01', spends: [{id: 's1', text: 'Helmet', amount: R(300), date: '2030-07-01'}]};
const app = (more = {}, today = TODAY) => smallApp({card: CARD, goal: BIKE, pots: {potRain: RAIN},
    budgets: [bill('Rent', 8000), bill('Wifi', 700, 5), everyday('Fuel', 1500), daily('Groceries', 100), everyday('Card', 2500)], ...more}, today);
const at = (one, day) => { const book = one.on(day), now = forecast(book); return {book, now, here: allNow(book, now), ahead: allAhead(book, now)}; };
const context = one => { const {docs, book} = one.look(); return {docs, book, now: forecast(book), params: {}, view: 0, search: {text: ''}, store: {name: null}, back: {href: '#/home', title: 'Home'}, fresh: null}; };
const short = ({cash, saved, owed, total}) => ({cash, saved, owed, total});

test('all you have, minus what you owe', () => {
    const {here, now} = at(app());
    assert.deepEqual([here.cash, here.saved, here.owed], [now.balance + now.added, R(40500), R(6000)]);
    assert.equal(here.total, here.cash + here.saved - here.owed);
});

test('moving money changes nothing, and spending it does, whatever you pay it with', () => {
    const one = app(), {total} = at(one).here, is = () => at(one).here.total;
    const add = entry => one.do(book => saveEntry(book, {date: TODAY, text: '', ...entry}));
    for (const entry of [{amount: -R(500), category: 'Savings', pot: 'potRain'}, {amount: R(200), category: 'Savings', pot: 'potRain'}, {amount: -R(100), category: 'Savings', account: 'potRain', pot: 'saving'},
        {amount: -R(900), category: 'Card'}, {amount: -R(250), category: 'Card', account: 'potRain'}]) { add(entry); assert.equal(is(), total, JSON.stringify(entry)); }
    let left = total;
    for (const account of [undefined, 'card', 'potRain']) { add({amount: -R(60), category: 'Toys', account}); assert.equal(is(), left -= R(60), account); }
});

test('from one payday to the next, only what comes in, what you spend and interest count', () => {
    for (const one of [app(), app({card: {...CARD, rate: 0}}), app({card: undefined}), app({goal: undefined, pots: {}}), app({}, '2030-06-24'), app({budgets: [everyday('Card', 20000)]})]) {
        const {now, here, ahead} = at(one);
        assert.ok(ahead.length >= 2);
        ahead.forEach((next, i) => {
            const before = ahead[i - 1] ?? here;
            assert.equal(next.total, before.total + next.moneyIn - next.bills - next.budgets - next.spent + next.earned - next.charged);
            assert.equal(next.total, next.cash + next.saved - next.owed);
        });
        const [first] = ahead, planned = budgetsIn(one.on(), one.on().pay).everyday.find(line => line.repays)?.left ?? 0, repaid = one.on().card ? cardAhead(one.on(), null, now.forCard).steps[0]?.amount ?? 0 : 0;
        assert.equal(first.cash, now.free + planned + now.forCard - repaid, 'what you can still spend is what is left on your account');
    }
});

test('it comes true: do what you planned, and you have just that at both paydays', () => {
    const one = app(), {now, ahead} = at(one), {steps} = cardAhead(one.on(), null, now.forCard);
    const add = (date, amount, category, more = {}) => one.do(book => saveEntry(book, {date, text: category, amount: -amount, category, ...more}));
    const off = pay => steps.filter(step => step.pay.start === pay.start).forEach(step => add(step.date, step.amount, 'Card'));

    now.toPay.forEach(bill => add('2030-06-05', bill.left, bill.budget.category));
    now.kept.filter(item => item.category !== 'Card').forEach(item => add('2030-06-10', item.left, item.category));
    now.savings.forEach(({pot, left}) => add(TODAY, left, 'Savings', {pot: pot.id}));
    off(ahead[0].pay);
    assert.deepEqual(short(at(one, '2030-06-24').here), short(ahead[0]));

    const {pay, moneyIn} = ahead[1], {bills, everyday: lines} = budgetsIn(one.on(), pay);
    add(pay.start, -moneyIn, 'Income');
    bills.forEach(bill => add(pay.start, bill.expected, bill.budget.category));
    lines.filter(line => !line.repays).forEach(line => add('2030-07-02', line.limit, line.name));
    one.on().pots.forEach(pot => add(pay.start, pot.amount, 'Savings', {pot: pot.id}));
    add('2030-07-01', R(300), 'Sport', {account: 'saving', plan: 's1'});
    off(pay);
    assert.deepEqual(short(at(one, '2030-07-24').here), short(ahead[1]));
    assert.ok(ahead[1].earned > 0 && ahead[1].charged > 0 && ahead[1].spent === R(300), 'with the interest and the planned purchase');
});

test('the page says the same as Home, and every payday opens its own sum', () => {
    const one = app({card: {...CARD, before: R(90000)}}), c = context(one), {here, ahead} = at(one), page = String(allTogether(c));
    assert.ok(here.total < 0);
    for (const drawn of [page, String(home(c))]) assert.match(drawn, /R\d+,\d+<\/span>\s*<(em|small)[^>]*>in the red/);
    assert.equal(page.match(/data-open="together"/g).length, ahead.length);
    for (const {pay, moneyIn} of ahead) assert.match(String(DRAWERS.together(c, {pay: pay.start})), moneyIn ? /Comes in[^]*Budgets[^]*Interest you get[^]*Together/ : /Now[^]*Budgets[^]*Together/);
    assert.doesNotMatch(String(home(context(app({card: undefined, goal: undefined, pots: {}})))), /All together/, 'with only a bank account there is nothing to add up');
});

test('without a planned income it says nothing about later', () => {
    const {ahead} = at(app({rows: []}));
    assert.equal(ahead.length, 1, 'only this stretch');
});
