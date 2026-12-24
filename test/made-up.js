// Made-up money for the tests. Nothing in here is real.
import {makeBook} from '../js/book.js';
import {applied, reversed} from '../js/changes.js';
import {writeThousands} from '../js/money.js';

writeThousands('comma'); // easier to read in a test than a space that never ends a line. money.test.js tests both

const R = rands => Math.round(rands * 100); // the app counts in cents

/** A payment. No balance means that you typed it in. */
export const row = (date, text, amount, more = {}) =>
    ({date, text, amount: R(amount), balance: null, chosen: null, due: null, order: 0, ...more});

/** Payments the bank processed one after the other, so that every balance is right. */
export function fromBank(start, ...payments) {
    let balance = start;
    return payments.map(([date, text, amount]) => {
        balance += amount;
        return row(date, text, amount, {balance: R(balance)});
    });
}

export const bill = (category, amount, dueDay = null, more = {}) =>
    ({category, amount: R(amount), fixed: true, dueDay, perDay: null, startsOn: null, ignoreUnder: null, skipped: [], ...more});
export const daily = (category, perDay, startsOn = null) =>
    ({category, amount: R(perDay), fixed: false, dueDay: null, perDay: R(perDay), startsOn, ignoreUnder: null, skipped: []});
export const everyday = (category, amount, ignoreUnder = null) =>
    ({category, amount: R(amount), fixed: false, dueDay: null, perDay: null, startsOn: null, ignoreUnder, skipped: []});

/** The saved documents, from simple lists. pots: your savings besides the first one, by their id. */
export function makeDocs({rows = [], budgets = [], rules = [], paydays = [], goal, pots = {}, card, leftOut = []}) {
    const docs = {budgets: {}, rules: {}, settings: {paydays: {dates: paydays}, leftOut: {names: leftOut}, ...pots}};
    if (goal) docs.settings.goal = goal;
    if (card) docs.settings.card = card;
    rows.forEach((item, i) => (docs[item.date.slice(0, 7)] ??= {})[(item.balance === null ? 't' : 'b') + i] = {...item, order: i + 1});
    budgets.forEach((item, i) => docs.budgets['g' + i] = {...item, order: i + 1});
    rules.forEach(([keyword, category], i) => docs.rules['r' + i] = {keyword, category, amount: null, margin: null, order: i + 1});
    return docs;
}

export const PAID = ['2030-05-24', 'ACME SALARY', 20000];

/** Paid on 24 May, next on 25 June, today is 3 June. */
export function example(more = {}, today = '2030-06-03') {
    const docs = makeDocs({
        rows: fromBank(1000, PAID, ['2030-05-25', 'FLAT RENT', -8000], ['2030-06-01', 'PURCH CORNER SPAR 400000******0000', -250]),
        rules: [['FLAT RENT', 'Rent']],
        budgets: [bill('Rent', 8000), bill('Wifi', 700, 5), everyday('Fuel', 1500), daily('Groceries', 100)],
        paydays: ['2030-05-24', '2030-06-25', '2030-07-25'],
        goal: {name: 'Bicycle', target: R(10000), monthly: R(1000), before: R(500), from: '2030-05-01'},
        ...more,
    });
    return {docs, today, book: makeBook(docs, today)};
}

/** A small app without a screen: do something, and look at the book again on any day. do() gives you the undo. */
export function smallApp(more = {}, today) {
    let {docs, today: day} = example(more, today);
    const app = {
        on: (when = day) => makeBook(docs, when),
        look: when => ({docs, book: app.on(when)}),
        do(change) { const changes = change(app.on(), docs), undo = reversed(docs, changes); docs = applied(docs, changes); return () => docs = applied(docs, undo); },
    };
    return app;
}
export {R};
