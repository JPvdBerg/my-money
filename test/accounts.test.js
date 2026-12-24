// One engine for all your accounts: what you pay with your card or from savings, and what you move.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeBook} from '../js/book.js';
import {applied, removeCard, saveCard, saveEntry, saveImport} from '../js/changes.js';
import {cardAhead, plannedOff} from '../js/card.js';
import {budgetsIn, flowIn, forecast, spendingIn} from '../js/engine.js';
import {planImport} from '../js/bank.js';
import {effectOf, effectOfPot, effectOfSpend} from '../js/effects.js';
import {BUTTONS, FORMS, readEntry} from '../js/forms.js';
import {findPot, savedOn} from '../js/savings.js';
import {DRAWERS} from '../js/drawers.js';
import * as pages from '../js/pages.js';
import {pot} from '../js/savings-screens.js';
import {everyday, fromBank, PAID, R, smallApp} from './made-up.js';

const CARD = {limit: R(15000), before: R(3000), from: '2030-06-01', rate: 0, category: 'Card'};
const TODAY = '2030-06-03';
/** Nothing to save, so that only the card and your budgets matter. */
const app = (more = {}, today) => smallApp({card: CARD, goal: undefined, budgets: [everyday('Fuel', 1500), everyday('Card', 1000)], rules: [['CARDPAY', 'Card']], ...more}, today);
const buy = (app, amount, category = 'Fuel', date = TODAY) => app.do(book => saveEntry(book, {date, text: category, amount: -R(amount), category, account: 'card'}));
const repay = (app, amount, date = TODAY, account = null) => app.do(book => saveEntry(book, {date, text: 'Card', amount: -R(amount), category: 'Card', account}));
const now = (app, day) => forecast(app.on(day));
const lineOf = (book, name) => budgetsIn(book, book.pay).everyday.find(line => line.budget.category === name);
/** What you filled in. A list is for boxes with the same name. */
const form = values => { const data = new FormData(); Object.entries({when: TODAY, text: '', newCategory: '', incomeText: '', ...values}).forEach(([name, value]) => [value].flat().forEach(one => data.append(name, one))); return data; };
const context = (app, params = {}) => { const {docs, book} = app.look(); return {docs, book, now: forecast(book), params, view: 0, search: {text: ''}, store: {name: null}, back: {href: '#/home', title: 'Home'}, fresh: null}; };
/** Both sides of every rand: where it came from is where it went. */
const isEven = (book, pay = book.pay) => { const {moneyIn, withCard, fromPots, moneyOut, saved, paidOff, change} = flowIn(book, pay); assert.equal(moneyIn + withCard + fromPots, moneyOut + saved + paidOff + change); };

test('what you buy with your card is spent from its budget, and you owe more', () => {
    const one = app(), before = now(one);
    buy(one, 400);
    const book = one.on(), after = now(one);
    assert.equal(book.card.owed, R(3400));
    assert.equal(lineOf(book, 'Fuel').left, R(1100));
    assert.equal(after.balance + after.added, before.balance + before.added, 'your account does not change');
    assert.equal(after.forCard, R(400), 'but that money has a job now');
    assert.equal(after.free, before.free, 'and fuel had it already');
    buy(one, 250, 'Toys');
    assert.equal(now(one).free, before.free - R(250), 'without a budget it comes off what you can spend');
    assert.deepEqual([spendingIn(one.on(), one.on().pay).moneyOut - spendingIn(app().on(), app().on().pay).moneyOut, now(one).forCard], [R(650), R(650)]);
    isEven(one.on());
});

test('paying it off is not spending it again: first your plan, and then what you bought', () => {
    const one = app();
    buy(one, 400);
    const {free} = now(one), {moneyOut} = spendingIn(one.on(), one.on().pay);
    repay(one, 1000);
    assert.deepEqual([one.on().card.owed, now(one).forCard, plannedOff(one.on(), one.on().pay), now(one).free], [R(2400), R(400), 0, free]);
    repay(one, 400);
    assert.deepEqual([one.on().card.owed, now(one).forCard, now(one).free], [R(2000), 0, free]);
    assert.equal(spendingIn(one.on(), one.on().pay).moneyOut, moneyOut);
    assert.equal(flowIn(one.on(), one.on().pay).paidOff, R(1400));
    isEven(one.on());
});

test('kept aside is never more than you owe, or than there is money for', () => {
    const small = app({card: {...CARD, before: 0}, budgets: []});
    buy(small, 300);
    repay(small, 500);
    assert.deepEqual([small.on().card.owed, now(small).forCard], [0, 0]);
    const poor = app({rows: fromBank(-19500, PAID), budgets: []}); // R500 left
    buy(poor, 800);
    assert.deepEqual([now(poor).forCard, now(poor).free], [R(500), 0]);
});

test('what you did not pay back stays kept after payday, as long as the money was there', () => {
    const one = app({budgets: []});
    buy(one, 600);
    assert.equal(now(one, '2030-06-26').forCard, R(600));
    const spent = app({budgets: []});
    buy(spent, 600);
    spent.do(book => saveEntry(book, {date: TODAY, text: 'Trip', amount: -(now(spent).balance - R(100)), category: 'Trip'}));
    assert.equal(now(spent, '2030-06-26').forCard, R(100), 'the rest is a debt like all the rest');
});

test('a card you pay off in full costs no interest on what you bought', () => {
    const stated = {...CARD, rate: 20, before: R(1000), statementDay: 28, dueDay: 22, last: {made: '2030-05-28', due: '2030-06-22', least: R(50)}};
    const full = app({card: stated, budgets: [everyday('Card', 1000)]});
    buy(full, 500);
    const {steps, interest} = cardAhead(full.on(), null, now(full).forCard);
    assert.deepEqual([steps.length, steps[0].amount, interest], [1, R(1500), 0]);
});

test('money back on your card, and buying from before you said what you owe', () => {
    const one = app();
    one.do(book => saveEntry(book, {date: TODAY, text: 'Shoes back', amount: R(200), category: 'Refund', account: 'card'}));
    assert.equal(one.on().card.owed, R(2800));
    assert.equal(spendingIn(one.on(), one.on().pay).moneyIn, R(20000), 'that is no income');
    assert.match(readEntry(one.on(), form({kind: 'out', account: 'card', amount: '50', category: 'Fuel', when: 'other', date: '2030-05-30'})).mistake, /what your card owes/);
    isEven(one.on());
});

test('more on your card than the app knew: bought with it, or only put right', () => {
    const said = (one, bought) => one.do(book => saveCard(book, {limit: R(15000), owed: R(3500), rate: 0, category: 'Card', bought}));
    const [yes, no] = [app(), app()], {free} = now(yes);
    said(yes, true);
    assert.deepEqual([yes.on().card.owed, now(yes).forCard, now(yes).free], [R(3500), R(500), free - R(500)]);
    said(no, false);
    assert.deepEqual([no.on().card.owed, now(no).forCard, now(no).free], [R(3500), 0, free]);
    // Without the card what you bought with it is still spent, and nothing falls over.
    yes.do(() => removeCard());
    assert.equal(now(yes).forCard, 0);
    assert.doesNotMatch(String(pages.spending(context(yes))), /undefined|NaN/);
});

test('the file from FNB leaves what you bought with your card alone', () => {
    const one = app();
    buy(one, 400);
    one.do(book => saveImport(planImport(book, [{date: '2030-06-08', text: 'PURCH SOMEWHERE', amount: -R(400), balance: R(1)}])));
    assert.equal(one.on('2030-06-08').card.owed, R(3400));
    assert.equal(one.on('2030-06-08').rows.filter(row => row.account === 'card').length, 1);
});

test('paid from savings: no budget is used, and both sides stay even', () => {
    const goal = {name: 'Bicycle', target: R(10000), monthly: 0, before: R(5000), from: '2030-06-01'}, one = app({goal});
    const {free} = now(one);
    one.do(book => readEntry(book, form({kind: 'out', account: 'saving', amount: '900', category: 'Fuel'})).changes);
    const book = one.on(), saved = findPot(book, 'saving');
    assert.deepEqual([saved.saved, saved.reached, lineOf(book, 'Fuel').left, now(one).free], [R(4100), R(5000), R(1500), free]);
    assert.equal(flowIn(book, book.pay).fromPots, R(900));
    one.do(book => readEntry(book, form({kind: 'move', from: 'saving', to: 'bank', amount: '100'})).changes);
    one.do(book => readEntry(book, form({kind: 'move', from: 'saving', to: 'card', amount: '200'})).changes);
    assert.deepEqual([findPot(one.on(), 'saving').saved, one.on().card.owed, now(one).free], [R(3800), R(2800), free + R(100) + R(200)], 'that is off what you planned to pay off');
    for (const pay of one.on().pays) isEven(one.on(), pay);
});

test('the form never lets you move what is not there, or call moving money spending', () => {
    const one = app({goal: {name: 'Bicycle', target: 0, monthly: 0, before: R(500), from: '2030-06-01'}}), wrong = values => readEntry(one.on(), form({amount: '10', ...values})).mistake;
    assert.match(wrong({kind: 'move', from: 'saving', to: 'bank', amount: '500.01'}), /There is R500\.00 in Bicycle/);
    assert.match(wrong({kind: 'move', from: 'bank', to: 'bank'}), /can.t be the same/);
    assert.match(wrong({kind: 'out', account: 'card', category: 'Card'}), /choose Moved/);
    assert.match(wrong({kind: 'out', account: 'bank', category: 'Savings'}), /choose Moved/);
    assert.match(wrong({kind: 'out', account: 'saving', category: 'Fuel', when: 'other', date: '2030-05-31'}), /what Bicycle has/);
    assert.equal(wrong({kind: 'move', from: 'saving', to: 'card', amount: '500'}), undefined);
    // Changing a payment gives you room for what it was.
    const {changes} = readEntry(one.on(), form({kind: 'move', from: 'saving', to: 'bank', amount: '500'})), id = changes[0].id;
    one.do(() => changes);
    assert.equal(findPot(one.on(), 'saving').saved, 0);
    assert.equal(readEntry(one.on(), form({id, kind: 'move', from: 'saving', to: 'bank', amount: '450'})).mistake, undefined);
});

test('before you save it you see what it does to every account', () => {
    const one = app({goal: {name: 'Bicycle', target: R(10000), monthly: 0, before: R(500), from: '2030-06-01'}}), c = context(one);
    const see = values => { const {changes, row} = readEntry(c.book, form(values)); return effectOf(c, changes, row).text; };
    assert.match(see({kind: 'out', account: 'card', amount: '100', category: 'Fuel'}), /Your card: R3,100 owed\. Fuel: R1,400 of R1,500 left\./);
    assert.match(see({kind: 'out', account: 'card', amount: '14000', category: 'Fuel'}), /over your limit/);
    assert.match(see({kind: 'move', from: 'bank', to: 'saving', amount: '100'}), /Bicycle: R600 of R10,000\./);
    assert.match(see({kind: 'move', from: 'saving', to: 'card', amount: '100'}), /Bicycle: R400 of R10,000\. Your card: R2,900 to go\./);
    assert.match(see({kind: 'out', account: 'saving', amount: '100', category: 'Fuel'}), /Fuel stays the same/);
});

test('savings from the form: a name, a goal, a kind and a rate, and what they become', () => {
    const one = app(), fill = values => FORMS.pot(context(one), form({name: 'Holiday', saved: '1000', keep: 'no', target: '5000', monthly: '500', starts: 'now', kind: 'normal', rate: '', ...values}));
    for (const wrong of [{name: ''}, {saved: 'x'}, {rate: 'much'}, {rate: '80'}, {by: '2030-06-01'}, {kind: 'notice', notice: '0'}, {kind: 'fixed', until: ''}]) assert.ok(fill(wrong).mistake, JSON.stringify(wrong));
    const first = fill({rate: '7,5', kind: 'notice', notice: '32', by: '2031-06-01'});
    assert.equal(first.id, 'saving');
    const says = effectOfPot(context(one), first.changes, first.id).text;
    assert.match(says, /You have it by 1 Jun/);
    one.do(() => first.changes);
    assert.deepEqual([one.on().pots.length, one.on().pots[0].monthly, one.on().pots[0].rates], [1, R(500), {[TODAY]: 7.5}]);
    assert.ok(fill({}).mistake, 'no two with the same name');
    const second = fill({name: 'Rainy day', keep: 'yes', target: '', rate: '6', monthly: '100'});
    assert.match(second.id, /^pot/);
    assert.match(effectOfPot(context(one), second.changes, second.id).text, /In a year there is R2,\d+ in Rainy day\. R\d+ of that is interest\./);
    one.do(() => second.changes);
    // Not enough in time: then it says so, and what it would take.
    // A higher rate for more, and the day it is added.
    const steps = more => fill({id: 'saving', name: 'Holiday', saved: '1000', rate: '7.5', interestDay: '18', stepFrom: ['60 000', '30000', ''], stepRate: ['8,25', '8%', ''], ...more});
    assert.match(steps({stepRate: ['8.25', '', '']}).mistake, /from how much/);
    assert.match(steps({stepFrom: ['60000', '', ''], stepRate: ['8', '9', '']}).mistake, /from how much/);
    assert.match(steps({interestDay: '32'}).mistake, /1 to 31/);
    one.do(() => steps({}).changes);
    const {rates, steps: saved, interestDay} = one.on().pots[0], panel = () => String(DRAWERS['pot-interest'](context(one), {id: 'saving'}));
    assert.deepEqual([rates, saved, interestDay], [{[TODAY]: 7.5}, {[TODAY]: {3000000: 8, 6000000: 8.25}}, 18]);
    assert.match(String(pot(context(one, {id: 'saving'}))), /7\.5% a year, 8% from R30,000/);
    assert.match(panel(), /Up to R30,000.*7\.5%.*From R30,000.*8%.*From R60,000.*8\.25%.*18th of the month/s);
    assert.match(String(DRAWERS.pot(context(one), {id: 'saving'})), /name="stepFrom" value="30000".*name="stepRate" value="8"/s);
    one.do(() => steps({stepFrom: '', stepRate: '', interestDay: ''}).changes); // all of it away again
    assert.deepEqual([one.on().pots[0].steps, one.on().pots[0].interestDay], [{}, 1]);
    assert.doesNotMatch(panel(), /Up to/);
    const late = FORMS.pot(context(one), form({id: 'saving', name: 'Holiday', saved: '1000', keep: 'no', target: '50000', by: '2030-12-01', kind: 'normal', rate: '7.5', always: 'no'}));
    assert.match(effectOfPot(context(one), late.changes, 'saving').text, /short\. It takes R[\d,]+ every payday to have it in time\./);
});

test('what you plan to buy goes off your savings, and off all of them together', () => {
    const one = app({goal: {name: 'Home', target: 0, monthly: R(1000), before: R(3000), from: '2030-06-01', keep: true}});
    const fill = values => FORMS.spend(context(one), form({pot: 'saving', text: 'Couch', amount: '2500', date: '2030-08-01', ...values}));
    assert.ok(fill({amount: ''}).mistake && fill({date: '2030-06-01'}).mistake);
    const {changes} = fill({}), {docs, book} = one.look(), year = '2031-06-03', was = savedOn(book, forecast(book), year).left;
    assert.match(effectOfSpend({docs, book}, changes, 'saving', {date: '2030-08-01', amount: R(2500)}).text, /Then R3,500 is left in Home\. In a year you have R[\d,]+ in all\./);
    const after = makeBook(applied(docs, changes), book.today);
    assert.equal(savedOn(after, forecast(after), year).left, was - R(2500));
    assert.match(effectOfSpend({docs, book}, fill({amount: '9000'}).changes, 'saving', {date: '2030-08-01', amount: R(9000)}).text, /On 1 Aug you are R3,000 short/);
    // Buying it ticks it off, whatever it cost in the end.
    one.do(() => changes);
    const {id} = findPot(one.on(), 'saving').spends[0];
    assert.match(String(DRAWERS.entry(context(one), {kind: 'out', from: 'saving', plan: id})), /value="2500"/);
    one.do(book => readEntry(book, form({kind: 'out', account: 'saving', plan: id, text: 'Couch', amount: '2400', category: 'Sport'})).changes);
    assert.equal(findPot(one.on(), 'saving').spends[0].bought.amount, -R(2400));
    assert.match(String(pot(context(one, {id: 'saving'}))), /Bought on 3 Jun/);
});

test('something for your list needs a name and a price, and the rest only if you want', () => {
    const one = app({goal: {name: 'Bicycle', target: R(10000), monthly: R(1000), before: R(500), from: '2030-05-01'}});
    const fill = (values, id = '') => FORMS.spend(context(one), form({pot: 'saving', id, text: 'Bell', amount: '120', note: '', url: '', group: '', date: '', ...values}));
    const list = () => one.look().docs.settings.goal.spends.map(({id, ...item}) => item), first = () => findPot(one.on(), 'saving').spends[0].id;
    const page = () => String(pot(context(one, {id: 'saving'}))), panel = id => String(DRAWERS.spend(context(one), {pot: 'saving', id}));
    one.do(() => fill({}).changes);
    assert.deepEqual(list(), [{text: 'Bell', amount: R(120)}]);
    one.do(() => fill({note: ' Brass, 5 cm ', url: 'www.bikes.example/bell?size=5&colour=brass', group: 'Extras'}, first()).changes);
    assert.deepEqual(list(), [{text: 'Bell', amount: R(120), note: 'Brass, 5 cm', url: 'https://www.bikes.example/bell?size=5&colour=brass', group: 'Extras'}]);
    assert.match(page(), /Extras[^]*1 thing[^]*Bell[^]*Brass, 5 cm[^]*R120/);
    assert.match(panel(first()), /<a class="line" href="https:\/\/www\.bikes\.example\/bell\?size=5&amp;colour=brass" target="_blank" rel="noopener noreferrer">[^]*See it in the shop[^]*>bikes\.example</);
    one.do(() => fill({}, first()).changes);
    assert.deepEqual(list(), [{text: 'Bell', amount: R(120)}], 'an empty box takes it away again');
    // However you pay for it, it is bought. Only what you pay from these savings comes off them.
    for (const [account, left] of [['bank', 500], ['card', 500], ['saving', 390]]) {
        const id = first(), sheet = String(DRAWERS.entry(context(one), {kind: 'out', from: 'saving', plan: id}));
        assert.match(sheet, new RegExp(`<fieldset class="only-out" >(?:(?!</fieldset>)[^])*name="account" value="${account}"`), 'you can choose ' + account);
        const undo = one.do(book => readEntry(book, form({kind: 'out', account, plan: id, text: 'Bell', amount: '110', category: 'Sport'})).changes), {saved, spends} = findPot(one.on(), 'saving');
        assert.deepEqual([saved, spends[0].bought?.amount], [R(left), -R(110)], account);
        undo();
    }
    // What is not the address of a page is never saved, and never drawn if it came in with a backup.
    for (const url of ['javascript:alert(1)', 'data:text/html,hello', 'file:///C:/bell.txt', 'a nice bell', 'bell']) assert.match(fill({url}).mistake, /not a link/, url);
    one.do(() => [{doc: 'settings', id: 'goal', value: {...one.look().docs.settings.goal, spends: [{id: 's9', text: 'Bell', amount: R(120), url: 'javascript:alert(1)'}]}}]);
    assert.doesNotMatch(panel('s9'), /<a /);
    // Before you save it you see when there is enough, and whether all of it still fits in your goal.
    const says = (amount, values = {}) => { const {docs, book} = one.look(); return effectOfSpend({docs, book}, fill({amount: String(amount), ...values}).changes, 'saving', {date: '', amount: R(amount)}).text; };
    assert.equal(says(400), 'There is enough for just this: Now. Your list is R520 then.');
    assert.equal(says(2400), 'There is enough for just this: June 2030. Your list is R2,520 then.'); // R500, R1,000 before payday and R1,000 on it
    assert.equal(says(10000), 'There is enough for just this: February 2031. Your list is R10,120 then. That is R120 more than your goal.');
});

test('spending from a budget you left out has no budget', () => {
    const one = app({budgets: [{...everyday('Fuel', 1500), skipped: ['2030-05']}]});
    buy(one, 300);
    const {unbudgeted} = budgetsIn(one.on(), one.on().pay);
    assert.ok(unbudgeted.some(item => item.category === 'Fuel' && item.spent === R(300)));
});

test('a file about another account is not mixed in', async () => {
    const one = app({rows: fromBank(1000, PAID, ['2030-05-25', 'FLAT RENT', -8000], ['2030-05-28', 'PURCH KIOSK', -20], ['2030-06-01', 'PURCH CORNER SPAR', -250])});
    const send = (...lines) => { const data = new FormData(); data.append('file', new File([['Date, Amount, Balance, Description', ...lines].join('\n')], 'history.csv')); return FORMS.import(one.look(), data); };
    const savings = await send('2030/05/24, -2000, 1500.65, FNB App Transfer To Me', '2030/06/02, 11.19, 1511.84, Int On Credit Balance');
    assert.match(savings.mistake, /another account/);
    const mine = await send('2030/05/28, -20, 12980, PURCH KIOSK', '2030/06/01, -250, 12730, PURCH CORNER SPAR', '2030/06/02, -30, 12700, PURCH KIOSK');
    assert.deepEqual([mine.mistake, mine.changes.length], [undefined, 1]);
    const later = await send('2030/06/02, -30, 12700, PURCH KIOSK');
    assert.equal(later.mistake, undefined, 'nothing of those days is known yet');
});

/** Every place in it that has no value at all. */
const holes = (value, at = '') => value === undefined ? [at] : value && typeof value === 'object' ? Object.entries(value).flatMap(([name, part]) => holes(part, at + '/' + name)) : [];

test('nothing is saved without a value, because the database refuses all of it then', () => {
    const one = app({goal: {name: 'Bicycle', target: R(10000), monthly: R(100), before: R(900), from: '2030-05-01'},
        pots: {potOld: {name: 'By hand', before: R(500), from: '2030-05-01', order: 1, spends: [{id: 's1', text: 'Bell', amount: R(20), date: '2030-07-01'}]}}}), c = context(one), tried = [];
    for (const {id, name} of c.book.pots) for (const kind of ['normal', 'notice', 'fixed', 'tax-free']) for (const keep of ['yes', 'no'])
        tried.push(FORMS.pot(c, form({id, name, saved: '700', keep, target: '', by: '', kind, notice: '32', until: '2031-01-01', rate: '', always: 'no', putIn: ''})));
    for (const id of ['s1', '']) for (const more of [{date: '2030-07-01'}, {}, {note: '', url: '', group: '', date: ''}, {note: 'Brass', url: 'bikes.example/bell', group: 'Extras'}])
        tried.push(FORMS.spend(c, form({pot: 'potOld', id, text: 'Bell', amount: '30', ...more})));
    for (const more of [{kind: 'out', account: 'potOld'}, {kind: 'out', account: 'card'}, {kind: 'move', from: 'potOld', to: 'card'}, {kind: 'move', from: 'bank', to: 'saving'}, {kind: 'in', source: 'Interest', into: 'potOld'}])
        tried.push(FORMS.entry(c, form({date: TODAY, amount: '5', category: 'Fuel', ...more})));
    for (const [name, data] of [['gave-notice', {pot: 'potOld', id: 's1'}], ['gave-notice', {pot: 'potOld', id: 'rest'}], ['remove-spend', {pot: 'potOld', id: 's1'}], ['close-pot', {id: 'potOld'}], ['empty-pot', {id: 'potOld'}]]) tried.push(BUTTONS[name](c, data));
    for (const {mistake, changes} of tried) { assert.equal(mistake, undefined); assert.deepEqual(changes.flatMap(({id, value}) => holes(value, id)), []); }
});
