// Turns the saved documents into one tidy object, "the book", that all calculations use.
//
// What is saved (see store.js) is only what you or the bank said. Everything that can be
// worked out, such as which category a rule gives, is worked out here every time. So it can
// never be out of date.

import {ruleFor, same, SAVINGS, UNSORTED} from './rules.js';
import {membersOf, thisTime} from './plan.js';
import {addDays, daysBetween, monthOf} from './dates.js';
import {sum} from './money.js';
import {paidLike, withEstimates} from './paydays.js';
import {asRepayment, CARD, creditCard, isPaidOff, isRepayment} from './card.js';
import {savingsPots} from './savings.js';

export const GUESS_FROM = 0.6; // an amount of at least 60% of your usual salary looks like a salary

export function makeBook(docs, today) {
    const inOrder = name => Object.entries(docs[name] ?? {})
        .map(([id, record]) => ({id, ...record})).sort((a, b) => a.order - b.order);
    // Categories you gave another name: {was, now}. What is saved keeps the old one, and here it gets the new one.
    const names = docs.settings?.names?.list ?? [];
    const called = name => names.find(one => same(one.was, name))?.now ?? name;
    const rename = record => ({...record, category: called(record.category)});
    const rules = inOrder('rules').map(rename);
    const leftOut = [...new Set(Object.values(docs.settings?.leftOut?.names ?? {}).map(called))];

    const rows = [];
    for (const [name, records] of Object.entries(docs)) {
        if (!isMonth(name)) continue;
        for (const [id, row] of Object.entries(records)) {
            const rule = row.chosen ? null : ruleFor(row.text, row.amount, rules);
            rows.push({
                ...row, id,
                typed: row.balance === null,           // by you, not by the bank
                byHand: Boolean(row.chosen),           // you chose the category yourself
                category: called(row.chosen || (rule?.category ?? UNSORTED)),
                pot: row.pot ?? rule?.pot,             // for savings: which of them, see savings.js
            });
        }
    }
    rows.sort((a, b) => a.date !== b.date ? (a.date < b.date ? 1 : -1) : b.order - a.order || (a.id < b.id ? 1 : -1));

    const moved = [SAVINGS, called(docs.settings?.card?.category ?? SAVINGS)]; // money that you only moved, see card.js
    for (const row of rows) if (row.split) row.parts = partsOf(row, called, moved);

    const hasStatement = rows.some(row => !row.typed);
    const book = {
        today, rules, rows,
        // The same, but of a payment that you split every part is on its own. For everything that goes by
        // category. What is about the payment itself, such as your balance, needs the whole one.
        parts: rows.some(row => row.parts) ? rows.flatMap(inParts) : rows,
        leftOut, hasStatement, names, called,
        // What went over your current account. The rest was with your credit card, or straight from
        // your savings: then row.account says so. The bank's file only knows your current account.
        cash: rows.filter(row => !row.account),
        // What you said you had when you began without a statement: {date, amount, order, since}.
        // As soon as there is a statement, that knows better.
        start: hasStatement ? null : docs.settings?.start ?? null,
        budgets: inOrder('budgets').map(rename).map(budget => budget.shared ? {...budget, shared: budget.shared.map(called).filter(name => !same(name, budget.category)),
            ...(budget.limits && {limits: budget.limits.map(rename)})} : budget),
        // Whether a payment counts as income or spending. Money that is not yours does not, and
        // neither does moving your own money to savings, or paying off what you bought with your
        // card. They do change your balance. Without a card nothing can be bought with it.
        counts: row => !same(row.category, SAVINGS) && !leftOut.some(name => same(name, row.category))
            && !(row.account === CARD && !book.card) && !isPaidOff(book, row),
        notPay: docs.settings?.notPay ?? {},
        thousands: docs.settings?.numbers?.thousands ?? 'space', // how you like to read them, see money.js
    };
    book.card = creditCard(book, docs.settings?.card && rename(docs.settings.card));
    book.budgets = book.budgets.map(budget => isRepayment(book, budget) ? asRepayment(budget) : budget);
    // Only the ones you are sure of. calendar has the estimates in it too, see paydays.js.
    const saved = docs.settings?.paydays?.dates ?? [];
    book.paydays = knownPaydays(book, saved);
    book.calendar = calendarOf(book, saved);
    book.paidAfter = paidLike(book.paydays).after;
    book.pays = payPeriods(book);
    book.pay = book.pays.at(-1);
    book.coming = comingPeriods(book);
    book.salaries = salaries(book);
    book.incomes = incomes(book, inOrder('income'));
    book.pots = savingsPots(book, docs.settings);
    return book;
}

/**
 * What every category got of a payment that you split. Only what you took out of it is saved. The rest is
 * for the category of the payment itself, so together they are always exactly the whole. whole is that payment.
 */
function partsOf(row, called, moved) {
    const got = [{category: row.category, amount: -row.amount - sum(row.split, part => part.amount)}];
    if (got[0].amount <= 0) return null; // that can't be, so then it is not split
    for (const {category, amount} of row.split) {
        const own = got.find(one => same(one.category, called(category))); // two categories can become one
        if (own) own.amount += amount;
        else got.push({category: called(category), amount});
    }
    // Which bill it was for is about the payment itself.
    return got.length < 2 || got.some(one => moved.some(name => same(name, one.category))) ? null : got.map(({category, amount}, i) => ({...row, category, amount: -amount, due: i ? null : row.due, whole: row, split: undefined, parts: undefined}));
}

/** The parts of a payment, or the payment itself if you did not split it. */
export const inParts = row => row.parts ?? [row];

/**
 * What you expect to come in. Your salary is always on the list if we have seen one, at what it
 * was the last time. You only save something about it when the next one will be different.
 */
function incomes(book, saved) {
    const own = saved.find(income => income.id === 'salary');
    const paid = book.pays.toReversed().filter(pay => !own || thisTime(own, pay).once === null) // a bonus is not the usual
        .find(pay => salaryIn(book, pay));
    const seen = paid ? salaryIn(book, paid) : null;
    // What you planned from a payday on is over once you see what you really got.
    const later = Object.fromEntries(Object.entries(own?.later ?? {}).filter(([from]) => !paid || from > paid.start));
    const salary = own || seen ? [{category: 'Salary', order: 0, ...own, id: 'salary', amount: seen?.amount ?? own.amount, later, last: seen}] : [];
    return [...salary, ...saved.filter(income => income !== own)];
}

/** Documents named "2026-12" hold the payments of that month. */
export const isMonth = name => /^\d{4}-\d\d$/.test(name);

/** Every category name in use, in alphabetical order. */
export function categoryNames(book) {
    const names = new Map();
    for (const name of [...[...book.rules, ...book.parts].map(item => item.category), ...book.budgets.flatMap(membersOf), ...(book.card ? [book.card.category] : [])]) {
        if (name !== UNSORTED && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
    }
    return [...names.keys()].sort().map(key => names.get(key));
}

/** So that typing "food" uses your existing "Food" instead of making a second one. An old name becomes the new one. */
export function existingSpelling(book, category) {
    const wanted = book.called(category.trim());
    return categoryNames(book).find(name => same(name, wanted)) ?? wanted;
}

// ---------- From payday to payday ----------

/**
 * Every payday you told us about, past and future, oldest first. As long as you have not
 * filled in a past one, the statement tells us when your salary landed.
 */
function knownPaydays(book, saved) {
    const past = saved.some(date => date <= book.today) ? [] : detectPaydays(book);
    return [...new Set([...past, ...saved])].sort();
}

/** All paydays with this list, also the likely ones that you did not fill in: {date, guessed}. */
export function calendarOf(book, saved) {
    const known = knownPaydays(book, saved), begun = known.filter(date => date <= book.today);
    // A gap in what you filled in was a payday too. In what a statement tells us it may be anything.
    const from = (saved.some(date => date <= book.today) ? begun[0] : begun.at(-1)) ?? known[0];
    return withEstimates(known, from, book.today);
}

/**
 * Your money starts over when you are paid, so everything is counted from one payday to the
 * next and not by calendar month. When a payday arrives, the next stretch begins by itself.
 * Nothing has to be saved or pressed for that.
 *
 * Each one is {start, end, known}. The end is the next payday, and is not part of it. known
 * is false if that one is an estimate, and guessed is true if the start is one. The first one can
 * be cut: then your statement, or you, started somewhere in the middle of it.
 */
function payPeriods(book) {
    const {today} = book;
    const begun = book.calendar.filter(({date}) => date <= today);
    const next = book.calendar.find(({date}) => date > today);

    const oldest = [book.rows.at(-1)?.date, book.start?.since].filter(Boolean).sort()[0];
    const cut = !begun.length || (oldest && oldest < begun[0].date);
    if (cut) {
        // What came before the first payday we know of. Not a whole stretch, but not nothing.
        begun.unshift({date: oldest && (oldest < today || book.start) ? oldest : monthOf(today) + '-01'});
    }
    return begun.map((one, i) => ({...stretchOf(one, begun[i + 1] ?? next ?? {date: aMonthLater(book, one.date), guessed: true}), ...(cut && i === 0 && {cut})}));
}
const stretchOf = ({date: start, guessed}, {date: end, guessed: endGuessed}) => ({start, end, known: !endGuessed, ...(guessed && {guessed})});

/** The stretches after this one, for about a year. They are only for planning. */
function comingPeriods({calendar, paidAfter, today}) {
    const starts = calendar.filter(({date}) => date > today);
    return starts.map((one, i) => stretchOf(one, starts[i + 1] ?? {date: paidAfter(one.date), guessed: true}));
}

/** Without any payday to go by. */
function aMonthLater({paidAfter, today}, start) {
    let end = paidAfter(start);
    while (end <= today) end = paidAfter(end);
    return end;
}

/** The biggest amount in of every month on the statement is taken to be the salary. Oldest first. */
export function detectPaydays(book) {
    const biggest = {};
    for (const row of book.cash) {
        const month = monthOf(row.date);
        if (!row.typed && row.amount > 0 && book.counts(row) && !(biggest[month]?.amount > row.amount)) biggest[month] = row;
    }
    return Object.values(biggest).map(row => row.date).sort();
}

export const isIn = (pay, date) => date >= pay.start && date < pay.end;
export const daysIn = pay => daysBetween(pay.start, pay.end);

/** Your usual salary: the row that arrived at the most recent payday that has one, or null. */
export function lastSalary(book) {
    return book.pays.toReversed().map(pay => salaryIn(book, pay)).find(Boolean) ?? null;
}

/** The salary that came with this payday, or null. */
export const salaryIn = (book, pay) => book.salaries[pay.start] ?? null;

/**
 * The biggest amount in around each payday: a salary can land a day or two before or after the
 * date you gave. A refund on payday is not your salary. So an amount much smaller than every
 * salary before it only counts if you put it under the same category.
 */
function salaries(book) {
    const found = {};
    for (const pay of book.pays) {
        const [most] = book.cash.filter(row => row.amount > 0 && book.counts(row) && Math.abs(daysBetween(pay.start, row.date)) <= 3)
            .sort((a, b) => b.amount - a.amount);
        const before = Object.values(found);
        const isLike = one => most.amount >= one.amount * GUESS_FROM || (most.category === one.category && most.category !== UNSORTED);
        if (most && (!before.length || before.some(isLike))) found[pay.start] = most;
    }
    return found;
}

/** True from payday until the salary shows up, from the bank or typed in by you. */
export function isWaitingForPay(book) {
    // Before your first salary in the app we go by what you said you get.
    const usual = lastSalary(book)?.amount ?? (book.pay.cut ? 0 : book.incomes.find(income => income.id === 'salary')?.amount);
    return Boolean(usual) && !book.cash.some(row => row.amount >= usual * GUESS_FROM && book.counts(row)
        && row.date >= addDays(book.pay.start, -3));
}

/** A salary-sized amount in the middle of a stretch: perhaps you were paid early. Or null. */
export function possiblePay(book) {
    const usual = lastSalary(book);
    return usual && book.cash.find(row => row.amount >= usual.amount * GUESS_FROM && book.counts(row)
        && !book.notPay[row.id] && row.date > addDays(book.pay.start, 7) && isIn(book.pay, row.date)) || null;
}

/** The next free number for sorting records in the order you made them. */
export const nextOrder = list => list.reduce((most, item) => Math.max(most, item.order), 0) + 1;
