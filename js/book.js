// Turns the saved documents into one tidy object, "the book", that all calculations use.
//
// What is saved (see store.js) is only what you or the bank said. Everything that can be
// worked out, such as which category a rule gives, is worked out here every time. So it can
// never be out of date.

import {categorise, same, SAVINGS, UNSORTED} from './rules.js';
import {membersOf, thisTime, usualOn} from './plan.js';
import {addDays, addMonths, daysBetween, lengthOfMonth, monthOf} from './dates.js';
import {USUAL_RATE} from './card.js';

const GUESS_FROM = 0.6; // an amount of at least 60% of your usual salary looks like a salary

export function makeBook(docs, today) {
    const inOrder = name => Object.entries(docs[name] ?? {})
        .map(([id, record]) => ({id, ...record})).sort((a, b) => a.order - b.order);
    const rules = inOrder('rules');
    const leftOut = Object.values(docs.settings?.leftOut?.names ?? {});

    const rows = [];
    for (const [name, records] of Object.entries(docs)) {
        if (!isMonth(name)) continue;
        for (const [id, row] of Object.entries(records)) {
            rows.push({
                ...row, id,
                typed: row.balance === null,           // by you, not by the bank
                byHand: Boolean(row.chosen),           // you chose the category yourself
                category: row.chosen || categorise(row.text, row.amount, rules),
            });
        }
    }
    rows.sort((a, b) => a.date !== b.date ? (a.date < b.date ? 1 : -1) : b.order - a.order || (a.id < b.id ? 1 : -1));

    const hasStatement = rows.some(row => !row.typed);
    const book = {
        today, rules, rows, leftOut, hasStatement,
        // What you said you had when you began without a statement: {date, amount, order, since}.
        // As soon as there is a statement, that knows better.
        start: hasStatement ? null : docs.settings?.start ?? null,
        budgets: inOrder('budgets'),
        // Whether a payment counts as income or spending. Money that is not yours does not,
        // and neither does moving your own money to savings. Both do change your balance.
        counts: row => !same(row.category, SAVINGS) && !leftOut.some(name => same(name, row.category)),
        notPay: docs.settings?.notPay ?? {},
    };
    book.goal = savingsGoal(book, docs.settings?.goal);
    book.card = creditCard(book, docs.settings?.card);
    book.paydays = knownPaydays(book, docs.settings?.paydays?.dates ?? []);
    book.pays = payPeriods(book);
    book.pay = book.pays.at(-1);
    book.coming = comingPeriods(book);
    book.incomes = incomes(book, inOrder('income'));
    // What you put away every payday is planned like a budget. It is saved with the goal.
    book.saving = {...docs.settings?.goal, id: 'saving', category: SAVINGS, amount: book.goal.monthly};
    book.goal.usually = usualOn(book.saving, '9999'); // after everything you planned
    book.goal.monthly = thisTime(book.saving, book.pay).amount;
    return book;
}

/**
 * The goal follows your payments. What you had saved when you set it up, plus everything that
 * went to savings since, minus what you took back. So a payment you type in, and the same one
 * in the file from FNB, both move it without you doing anything.
 */
function savingsGoal(book, {name = 'My goal', target = 0, monthly = 0, before = 0, from = book.today} = {}) {
    const moves = book.rows.filter(row => same(row.category, SAVINGS) && row.date >= from);
    const moved = moves.reduce((total, row) => total - row.amount, 0); // out of your account is into savings
    return {name, target, monthly, before, from, moved, saved: Math.max(0, before + moved)};
}

/**
 * What you owe on your credit card follows your payments in the same way: what you said you owed,
 * minus every repayment since that day. Without a card this is null.
 */
function creditCard(book, saved) {
    if (!saved) return null;
    const paid = book.rows.filter(row => same(row.category, saved.category) && row.date >= saved.from).reduce((total, row) => total - row.amount, 0);
    return {...saved, rate: saved.rate ?? USUAL_RATE, ownRate: saved.rate, paid, owed: Math.max(0, saved.before - paid)};
}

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
    for (const name of [...[...book.rules, ...book.rows].map(item => item.category), ...book.budgets.flatMap(membersOf), ...(book.card ? [book.card.category] : [])]) {
        if (name !== UNSORTED && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
    }
    return [...names.keys()].sort().map(key => names.get(key));
}

/** So that typing "food" uses your existing "Food" instead of making a second one. */
export function existingSpelling(book, category) {
    return categoryNames(book).find(name => same(name, category.trim())) ?? category.trim();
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

/**
 * Your money starts over when you are paid, so everything is counted from one payday to the
 * next and not by calendar month. When a payday on your list arrives, the next stretch
 * begins by itself. Nothing has to be saved or pressed for that.
 *
 * Each one is {start, end, known}. The end is the next payday, and is not part of it. known
 * is false if your list has no next payday: then we count on a month. The first one can be cut:
 * then your statement, or you, started somewhere in the middle of it.
 */
function payPeriods(book) {
    const {today, paydays} = book;
    const begun = paydays.filter(date => date <= today);
    const next = paydays.find(date => date > today);

    const oldest = [book.rows.at(-1)?.date, book.start?.since].filter(Boolean).sort()[0];
    const cut = !begun.length || (oldest && oldest < begun[0]);
    if (cut) {
        // What came before the first payday we know of. Not a whole stretch, but not nothing.
        begun.unshift(oldest && (oldest < today || book.start) ? oldest : monthOf(today) + '-01');
    }
    return begun.map((start, i) => {
        const part = cut && i === 0 ? {cut} : {};
        if (i < begun.length - 1) return {start, end: begun[i + 1], known: true, ...part};
        return next ? {start, end: next, known: true, ...part} : {start, end: aMonthLater(start, today), known: false, ...part};
    });
}

/** The stretches after this one, as far as you filled in paydays. They are only for planning. */
function comingPeriods({paydays, today}) {
    const starts = paydays.filter(date => date > today);
    return starts.map((start, i) => ({start, end: starts[i + 1] ?? aMonthLater(start, start), known: i < starts.length - 1}));
}

function aMonthLater(start, today) {
    let end = start;
    for (let month = 1; end <= today; month++) end = dayIn(addMonths(monthOf(start), month), Number(start.slice(8)));
    return end;
}

/** Day 31 becomes the last day in shorter months. */
export function dayIn(month, day) {
    return month + '-' + String(Math.min(day, lengthOfMonth(month))).padStart(2, '0');
}

/** The biggest amount in of every month on the statement is taken to be the salary. Oldest first. */
export function detectPaydays(book) {
    const biggest = {};
    for (const row of book.rows) {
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

/** Salaries can land a day or two before or after the date you gave. */
function salaryIn(book, pay) {
    const near = book.rows.filter(row => row.amount > 0 && book.counts(row) && Math.abs(daysBetween(pay.start, row.date)) <= 3);
    return near.length ? near.reduce((a, b) => b.amount > a.amount ? b : a) : null;
}

/** True from payday until the salary shows up, from the bank or typed in by you. */
export function isWaitingForPay(book) {
    // Before your first salary in the app we go by what you said you get.
    const usual = lastSalary(book)?.amount ?? (book.pay.cut ? 0 : book.incomes.find(income => income.id === 'salary')?.amount);
    return Boolean(usual) && !book.rows.some(row => row.amount >= usual * GUESS_FROM && book.counts(row)
        && row.date >= addDays(book.pay.start, -3));
}

/** A salary-sized amount in the middle of a stretch: perhaps you were paid early. Or null. */
export function possiblePay(book) {
    const usual = lastSalary(book);
    return usual && book.rows.find(row => row.amount >= usual.amount * GUESS_FROM && book.counts(row)
        && !book.notPay[row.id] && row.date > addDays(book.pay.start, 7) && isIn(book.pay, row.date)) || null;
}

/** The next free number for sorting records in the order you made them. */
export const nextOrder = list => list.reduce((most, item) => Math.max(most, item.order), 0) + 1;
