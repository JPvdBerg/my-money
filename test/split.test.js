// One payment for more than one thing. The parts always come to the whole, and every number in the app is
// the same as if you had paid for them one by one.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FORMS, BUTTONS} from '../js/forms.js';
import {DRAWERS} from '../js/drawers.js';
import {applied, readBackup, removeRow, renameCategory, reversed, saveImport, saveRuleFrom, setCategory} from '../js/changes.js';
import {categoryNames, makeBook} from '../js/book.js';
import {budgetsIn, flowIn, forecast, historyOf, leftOf, noSpendDays, spendingIn, usualSpending} from '../js/engine.js';
import {effectOfPart} from '../js/effects.js';
import {planImport} from '../js/bank.js';
import {allAhead, allNow} from '../js/together.js';
import * as pages from '../js/pages.js';
import {bill, daily, everyday, example, fromBank, PAID, R, row} from './made-up.js';

const TODAY = '2030-06-03';
const context = (docs, today = TODAY) => { const book = makeBook(docs, today); return {docs, book, now: forecast(book), params: {}, back: {href: '#/home', title: 'Home'}, store: {name: null}, view: 0, fresh: null, search: {text: '', all: false, big: false}}; };
const form = values => { const data = new FormData(); for (const [name, value] of Object.entries(values)) data.append(name, value); return data; };
const more = {
    rules: [['FLAT RENT', 'Rent'], ['SPAR', 'Groceries'], ['AUNT', 'Aunt'], ['ENGEN', 'Fuel']], leftOut: ['Aunt'],
    budgets: [bill('Rent', 8000), bill('Wifi', 700, 5), everyday('Fuel', 1500), daily('Groceries', 100), {...everyday('Fun', 1000), shared: ['Clothes']}],
    card: {limit: R(9000), before: R(3000), from: '2030-05-20', rate: null, category: 'Card'},
    goal: {name: 'Bicycle', target: R(10000), monthly: R(1000), before: R(5000), from: '2030-05-01'},
    paydays: ['2030-03-25', '2030-04-25', '2030-05-24', '2030-06-25', '2030-07-25'],
};
const EARLIER = [['2030-03-25', 'ACME SALARY', 20000], ['2030-04-02', 'PURCH CORNER SPAR', -300], ['2030-04-25', 'ACME SALARY', 20000], ['2030-05-03', 'PURCH CORNER SPAR', -400], PAID, ['2030-05-25', 'FLAT RENT', -8000], ['2030-05-26', 'AUNT', 500]];
const SHOP = ['2030-06-01', 'PURCH CORNER SPAR', -900], AFTER = ['2030-06-02', 'ENGEN', -200];
/** What was in the trolley: something for a budget, a bill, a budget that is shared, nothing planned, and for somebody else. */
const PARTS = [['Fuel', 90], ['Wifi', 120], ['Clothes', 50.5], ['Toys', 60.25], ['Aunt', 75]];
const REST = 900 - PARTS.reduce((total, [, amount]) => total + amount, 0);

/** The same shopping, split and paid one by one. more: with your card, or from your savings. */
function both(how) {
    const split = PARTS.map(([category, amount]) => ({category, amount: R(amount)}));
    const each = [['Groceries', REST], ...PARTS];
    if (how === 'bank') {
        const one = example({...more, rows: [...fromBank(1000, ...EARLIER), {...fromBank(1000 + 20000 * 3 - 300 - 400 - 8000 + 500, SHOP)[0], chosen: 'Groceries', split}, ...fromBank(1000 + 20000 * 3 - 300 - 400 - 8000 + 500 - 900, AFTER)]}, TODAY);
        const apart = fromBank(1000, ...EARLIER, ...each.map(([, amount]) => [SHOP[0], SHOP[1], -amount]), AFTER);
        each.forEach(([category], i) => apart[EARLIER.length + i].chosen = category);
        return [one, example({...more, rows: apart}, TODAY)];
    }
    const account = {typed: {}, card: {account: 'card'}, savings: {account: 'saving'}, outOf: {outOf: 'saving'}}[how], bank = fromBank(1000, ...EARLIER);
    return [[{...row(SHOP[0], 'Trolley', -900, {chosen: 'Groceries', ...account}), split}], each.map(([category, amount]) => row(SHOP[0], 'Trolley', -amount, {chosen: category, ...account}))]
        .map(typed => example({...more, rows: [...bank, ...typed, row(AFTER[0], AFTER[1], AFTER[2], {chosen: 'Fuel'})]}, TODAY));
}

const KINDS = ['typed', 'bank', 'card', 'savings', 'outOf'];
/** Everything the app says, without the payments themselves: those are of course one, or six. A day with one has no total. */
const says = drawn => String(drawn).replace(/<button[^>]*data-open="(entry|payment)" data-id[^]*?<\/button>/g, '').replace(/\d+ payments?|Show \d+ more|<small>\d+<\/small>/g, '').replace(/<span>R[\d,.]+<\/span><\/h3>/g, '</h3>').replace(/data-(id|bar)="[^"]*"/g, '').replace(/\s+/g, ' ');

test('every number is the same as if you had paid for them one by one', () => {
    for (const how of KINDS) {
        const [one, apart] = both(how).map(({docs}) => context(docs));
        assert.equal(one.book.rows.filter(row => row.parts).length, 1, how);
        assert.deepEqual(categoryNames(one.book), categoryNames(apart.book));
        for (const pay of one.book.pays) {
            const at = ({book}) => { const {everyday, bills, ...plan} = budgetsIn(book, pay), {everyday: _, ...rest} = plan;
                return [rest, everyday.map(({name, spent, left, over, fromSavings, small}) => [name, spent, left, over, fromSavings, small.length]), bills.map(({due, spent, left, paid, cost, paidOn}) => [due, spent, left, paid, cost, paidOn]),
                    spendingIn(book, pay), flowIn(book, pay), leftOf(book, pay), noSpendDays(book, pay)]; };
            assert.deepEqual(at(one), at(apart), how + pay.start);
        }
        for (const name of categoryNames(one.book)) {
            assert.deepEqual(historyOf(one.book, name, false), historyOf(apart.book, name, false), how + name);
            assert.equal(usualSpending(one.book).perMonth(name), usualSpending(apart.book).perMonth(name), how + name);
        }
        const [mine, its] = [one, apart].map(({book, now}) => { const {typed, bills, toPay, ...rest} = now; return [rest, toPay.map(bill => [bill.due, bill.left]), usualSpending(book).perDay, allNow(book, now), allAhead(book, now), book.card.owed, book.pots.map(pot => [pot.saved, pot.spent])]; });
        assert.deepEqual(mine, its, how);
    }
});

test('and so is every page and every drawer', () => {
    let looked = 0;
    for (const how of KINDS) {
        const [one, apart] = both(how).map(({docs}) => context(docs)), same = (draw, name) => { looked++; assert.equal(says(draw(one)), says(draw(apart)), how + ' ' + name); };
        for (const name of ['home', 'spending', 'budget', 'bills', 'flow', 'income', 'others', 'unplanned', 'payments', 'ahead', 'card', 'sort', 'settings', 'totals', 'allTogether']) for (const pay of one.book.pays) same(c => pages[name]({...c, params: {pay: pay.start}}), name + pay.start);
        for (const show of ['card', 'pots', 'repaid']) same(c => pages.paidWith({...c, params: {show}}), show);
        for (const name of categoryNames(one.book)) for (const show of [undefined, 'spent', 'own', 'in']) same(c => pages.category({...c, params: {name, show}}), name);
        same(c => pages.category({...c, params: {name: 'Fun', together: 'yes'}}), 'together');
        for (const data of [{}, {kind: 'bill'}, ...categoryNames(one.book).flatMap(category => [{category}, {category, kind: 'bill'}]), ...one.book.budgets.map(({id}) => ({id}))]) same(c => DRAWERS.budget(c, data), JSON.stringify(data));
        same(c => DRAWERS.working(c, {}), 'working');
    }
    assert.ok(looked > 500, looked);
});

test('what was too much for one time is that for every part of it', () => {
    const at = split => usualSpending(example({rows: [...fromBank(1000, ...EARLIER.slice(0, 6)), {...fromBank(52300, ['2030-06-01', 'BIG SHOP', -1500])[0], chosen: 'Toys', split}], paydays: more.paydays}).book).perDay;
    assert.equal(at([{category: 'Hats', amount: R(700)}]), at(undefined)); // two parts of R800 and R700 are still one payment of R1 500
});

const start = (extra = {}) => context(example({...more, rows: [...fromBank(1000, ...EARLIER, SHOP), row(AFTER[0], 'Trolley', -200, {chosen: 'Fuel'})], ...extra}).docs);
const find = (c, text) => c.book.rows.find(row => row.text === text);
const part = (c, id, amount, category, was) => { const result = FORMS.part(c, form({id, amount, category, newCategory: '', ...(was && {was})})); return {...result, c: result.changes && context(applied(c.docs, result.changes))}; };
const partsOf = row => (row.parts ?? []).map(({category, amount}) => [category, -amount / 100]);

test('split it, change a part, add another, and put them back', () => {
    for (const text of [SHOP[1], 'Trolley']) {
        const c = start(), {id, amount, balance, category} = find(c, text), size = -amount / 100, all = [c];
        const again = (c, is) => {
            const row = c.book.rows.find(one => one.id === id), saved = c.docs[row.date.slice(0, 7)][id];
            assert.deepEqual([row.amount, row.balance, saved.amount, saved.balance, row.category], [amount, balance, amount, balance, category]); // the bank's own amount stays
            assert.deepEqual(partsOf(row), is);
            assert.equal(forecast(c.book).balance, forecast(all[0].book).balance);
            all.push(c);
            return c;
        };
        let now = again(part(c, id, '50', 'Toys').c, [[category, size - 50], ['Toys', 50]]);
        now = again(part(now, id, '60.50', 'Hats').c, [[category, size - 110.5], ['Toys', 50], ['Hats', 60.5]]);
        now = again(part(now, id, '70', 'Toys', 'Toys').c, [[category, size - 130.5], ['Toys', 70], ['Hats', 60.5]]);
        now = again(part(now, id, '70', 'Rent', 'Toys').c, [[category, size - 130.5], ['Rent', 70], ['Hats', 60.5]]);
        for (const [was, is] of [['Rent', [[category, size - 60.5], ['Hats', 60.5]]], ['Hats', []]]) now = again(context(applied(now.docs, BUTTONS['remove-part'](now, {id, was}).changes)), is);
        assert.ok(!('split' in now.docs[AFTER[0].slice(0, 7)][id]));
    }
});

test('undo, a backup, and what is saved', () => {
    const c = start(), {id} = find(c, SHOP[1]), {changes, c: after, message} = part(c, id, '1 50,5', 'toys');
    assert.equal(message, 'R150.50 of it is toys now.');
    assert.deepEqual(changes[0].value.split, [{category: 'toys', amount: 15050}]);
    assert.deepEqual(applied(after.docs, reversed(c.docs, changes)), c.docs);
    assert.deepEqual(readBackup(JSON.stringify({app: 'my-money', docs: after.docs})), after.docs);
    assert.throws(() => removeRow(find(after, SHOP[1]).parts[1]).concat(setCategory(after.book, find(after, SHOP[1]).parts[1], 'Fuel')), /only a part/);
});

test('it says no to what can not be', () => {
    const c = start(), {id} = find(c, SHOP[1]), {c: once} = part(c, id, '300', 'Toys');
    for (const [now, amount, category, was, says] of [[c, '900', 'Toys', null, /less than R900/], [c, '0', 'Toys', null, /how much/], [c, 'x', 'Toys', null, /how much/], [c, '10', '', null, /Choose/], [c, '10', 'Uncategorised', null, /Choose/],
        [c, '10', 'groceries', null, /Groceries already/], [c, '10', 'Savings', null, /Moved/], [c, '10', 'Card', null, /Moved/], [once, '600', 'Hats', null, /less than R600/], [once, '10', 'Toys', null, /Toys already/], [once, '900', 'Toys', 'Toys', /less than R900/]]) {
        assert.match(part(now, id, amount, category, was).mistake ?? '', says, category + amount);
    }
    assert.equal(part(once, id, '899.99', 'Toys', 'Toys').mistake, undefined);
    // Only money that you spent, and that has a category.
    const {book} = start({rules: [], goal: undefined, rows: [...fromBank(1000, PAID, ['2030-06-01', 'WHO KNOWS', -90]), row('2030-06-02', 'To savings', -50, {chosen: 'Savings'}), row('2030-06-02', 'Card', -50, {chosen: 'Card'}), row('2030-06-02', 'Pie', -50, {chosen: 'Food'})]});
    const canSplit = text => { const one = book.rows.find(row => row.text === text); return String(DRAWERS[one.typed ? 'entry' : 'payment']({book, now: forecast(book)}, {id: one.id})).includes('data-open="part"'); };
    assert.deepEqual([PAID[1], 'WHO KNOWS', 'To savings', 'Card', 'Pie'].map(canSplit), [false, false, false, false, true]);
});

const entry = (c, values) => { const result = FORMS.entry(c, form({kind: 'out', when: 'other', date: AFTER[0], newCategory: '', incomeText: '', text: 'Trolley', ...values})); return {...result, c: result.changes && context(applied(c.docs, result.changes))}; };

test('change a payment that you split: the parts stay, as long as there is something left', () => {
    const c = start(), {id} = find(c, 'Trolley'), {c: split} = part(c, id, '80', 'Toys');
    const after = values => entry(split, {id, amount: '200', category: 'Fuel', ...values});
    assert.deepEqual(partsOf(find(after({amount: '250'}).c, 'Trolley')), [['Fuel', 170], ['Toys', 80]]);
    assert.match(after({amount: '80'}).mistake, /split off R80.00 of it/);
    assert.deepEqual(partsOf(find(after({category: 'Hats'}).c, 'Trolley')), [['Hats', 120], ['Toys', 80]]);
    assert.equal(after({category: 'Toys'}).c.docs['2030-06'][id].split, undefined); // then it is all the same thing
    for (const other of [{kind: 'move', from: 'bank', to: 'saving'}, {kind: 'move', from: 'bank', to: 'card'}, {kind: 'in', source: ''}]) assert.equal(after(other).c.docs['2030-06'][id].split, undefined);
});

test('another category for the rest, for one from the bank', () => {
    const c = start(), {id} = find(c, SHOP[1]), {c: split} = part(c, id, '300', 'Toys');
    const sheet = String(DRAWERS.payment(split, {id}));
    assert.match(sheet, /Put the rest under[^]*Split off[^]*Toys[^]*R300/);
    assert.doesNotMatch(sheet, /Do the same|let-rules-decide|pot:/); // a rule is for the whole payment
    const put = category => FORMS.categorise(split, form({id, category, newCategory: '', scope: 'one'}));
    assert.deepEqual(partsOf(find(context(applied(split.docs, put('Hats').changes)), SHOP[1])), [['Hats', 600], ['Toys', 300]]);
    for (const place of ['pot:saving', 'Card']) assert.match(put(place).mistake, /split/);
    assert.equal(applied(split.docs, put('Toys').changes)['2030-06'][id].split, undefined);
    const rule = saveRuleFrom(split.docs, split.book, split.book.rows.find(row => row.text === SHOP[1] && row.id !== id), {keyword: 'CORNER SPAR', category: 'Food', margin: null});
    assert.equal(partsOf(find(context(applied(split.docs, rule)), SHOP[1])).length, 2); // a rule for others leaves it alone
});

test('the bank takes the parts over from what you typed', () => {
    const typed = [row('2030-06-02', 'Trolley', -450, {chosen: 'Groceries', split: [{category: 'Toys', amount: R(150)}]})];
    const bank = fromBank(1000, PAID, ['2030-05-25', 'FLAT RENT', -8000]);
    const {book, docs} = example({...more, rows: [...bank, ...typed]});
    const taken = amount => { const {rows: [fresh]} = context(applied(docs, saveImport(planImport(book, [{date: '2030-06-02', text: 'PURCH CORNER SPAR', amount: R(-amount), balance: R(13000 - amount)}])))).book; return [fresh.typed, fresh.amount / 100, partsOf(fresh)]; };
    assert.deepEqual(taken(450), [false, -450, [['Groceries', 300], ['Toys', 150]]]);
    assert.deepEqual(taken(452.4), [false, -452.4, [['Groceries', 302.4], ['Toys', 150]]]); // you typed a round amount
    // From your savings, over your account: first the move, then the payment.
    const saved = example({...more, rows: [...bank, {...typed[0], account: 'saving'}]});
    const both = applied(saved.docs, saveImport(planImport(saved.book, [{date: '2030-06-02', text: 'TRANSFER FROM SAVINGS', amount: R(450), balance: R(13450)}, {date: '2030-06-02', text: 'PURCH CORNER SPAR', amount: R(-450), balance: R(13000)}])));
    assert.deepEqual(partsOf(find(context(both), 'PURCH CORNER SPAR')), [['Groceries', 300], ['Toys', 150]]);
});

test('another name for a category goes for the parts too, and two that become one are one part', () => {
    const c = start(), {id} = find(c, SHOP[1]), {c: split} = part(c, id, '300', 'Toys');
    const named = (was, now) => partsOf(find(context(applied(split.docs, renameCategory(split.book, was, now))), SHOP[1]));
    assert.deepEqual(named('Toys', 'Games'), [['Groceries', 600], ['Games', 300]]);
    assert.deepEqual(named('Toys', 'Groceries'), []);
    // Your card is paid off under a category you choose. Once that is one of these, it is no spending any more, so there is nothing to split.
    const card = {...split.docs.settings.card, category: 'Toys'}, {book} = context({...split.docs, settings: {...split.docs.settings, card}});
    assert.deepEqual(partsOf(book.rows.find(row => row.id === id)), []);
});

test('you see the parts where you look for them', () => {
    const c = start(), {id} = find(c, SHOP[1]), {c: split} = part(c, id, '300', 'Toys');
    const seen = text => String(pages.foundPayments({...split, search: {text, all: false, big: false}}));
    for (const text of ['toys', '300', '900', '600']) assert.match(seen(text), /1 payment<[^]*Groceries and Toys[^]*R900/, text);
    assert.match(String(pages.category({...split, params: {name: 'Toys'}})), /class="figure"[^>]*><span>R300<[^]*part of R900<[^]*R300.00</);
    const result = part(c, id, '300', 'Toys'), {rows} = effectOfPart(c, result);
    assert.deepEqual([rows[0].name, rows[0].is], ['The rest, for Groceries', 'R600.00']);
    assert.ok(rows.length > 1); // what it does to your budgets
    assert.match(String(DRAWERS.part(split, {id, was: 'Toys'})), /value="300"[^]*value="Toys" checked[^]*Put it back/);
});
