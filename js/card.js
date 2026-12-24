// Your credit card: what you owe, what FNB asks for it, and when it is paid off.
//
// You say what you owe and what your limit is. From then on the app follows it, the way FNB does:
//
//   - What you buy with it comes on top, and every repayment takes something off.
//   - Interest is counted every day over what you owe, and added on the day of the statement. If you
//     paid the statement before it in full and in time, there is none.
//   - The statement asks at least 5% of what you owe, rounded up to a whole rand. Everything you
//     pay after it counts towards that. What is still missing on the due day, FNB takes from your
//     account by itself.
//
// What you plan to pay off and that minimum are one pot. You say R5,000 and that is what goes off,
// with the minimum in it. Only if the minimum is more, or if you planned nothing, it is the minimum.
// See everydayLine() in engine.js: everywhere in the app your card is that one line.
//
// Something you buy with the card is spent that day, from the budget it belongs to. Paying it off
// later is not spending it again. Until then the money is still on your account, but it has a job:
// see keptForCard(). What you will still buy is not in here, because nobody knows that yet.

import {addDays, addMonths, daysBetween, monthOf, weekday} from './dates.js';
import {round, sum} from './money.js';
import {same} from './rules.js';
import {dayIn, daysIn, isIn} from './book.js';
import {budgetsFor, isShared} from './plan.js';
import {cashBefore, planOf} from './engine.js';

/** What row.account says for something you bought with it. */
export const CARD = 'card';
export const USUAL_RATE = 21.25; // % a year: the most a bank may ask since November 2026
const LEAST = 0.05;              // the part FNB asks for every month
const MONTH = 28;                // days between two paydays that already count as a month
const SMALL = 5000;              // R50: a rest like that you pay all at once
const TOO_FAR = 600;             // paydays, so 50 years
const APART = 7;                 // days: a statement and its due day are never closer together
const LATE = 7;                  // days: a minimum from just before payday can still be on its way
const [SUNDAY, SATURDAY] = [0, 6];

/** What it costs to owe this much for some days. */
export const interestOver = ({rate}, owed, days) => round(Math.max(0, owed) * rate / 100 * days / 365);

/** The least FNB asks. If you are paid every week, that is a part of it each time. */
export const leastOf = (owed, days = MONTH) => owed <= SMALL ? Math.max(0, owed) : Math.ceil(owed * LEAST * Math.min(1, days / MONTH) / 100) * 100;

// ---------- The days of your statement ----------

/** The next time this day of the month comes round, a week from then or later. If FNB is closed on it, it is earlier. */
function nextTime(day, from, closed) {
    for (let month = monthOf(from); ; month = addMonths(month, 1)) {
        let date = dayIn(month, day);
        while (closed.includes(weekday(date))) date = addDays(date, -1);
        if (daysBetween(from, date) >= APART) return date;
    }
}

/** The statement after this day, and when its minimum has to be paid. The one you filled in yourself is always right. */
function statementAfter({statementDay, dueDay, last}, date) {
    const made = nextTime(statementDay, date, [SATURDAY, SUNDAY]);
    return last && Math.abs(daysBetween(last.made, made)) < APART ? last : {made, due: nextTime(dueDay, made, [SUNDAY]), least: null};
}

// ---------- What can happen to your card ----------
//
// Each of these changes the card you give it. balance is what the FNB app shows: below zero you
// paid more than you owed. grown is the interest since the last statement, which is not in it yet.

const wait = (card, date) => {
    card.grown += interestOver(card, card.balance, daysBetween(card.since, date));
    card.since = date;
};

/** The interest you really have to pay. None if you paid the last statement in full and in time, or if there was nothing on it. */
function interestOn(card) {
    const last = card.bills.at(-1) ?? {closing: card.before, interest: null};
    return last.closing <= 0 || (last.interest === 0 && last.repaid >= last.closing) ? 0 : card.grown;
}

/** The interest is added, and FNB says what you have to pay at least. */
function makeStatement(card, {made, due, least}, days) {
    wait(card, made);
    const interest = interestOn(card);
    card.balance += interest;
    card.bills.push({made, due, closing: card.balance, interest, stated: least !== null, least: least ?? leastOf(card.balance, days), payments: [], repaid: 0});
    card.grown = 0;
}

function buy(card, date, amount) {
    wait(card, date);
    card.balance += amount;
}

/** What still has to be paid of a minimum. */
const openOf = bill => bill.least - sum(bill.payments, payment => payment.amount);

/** What you pay after a statement counts towards its minimum. real is false for what you only plan to pay. */
function countFor(bill, date, amount, real) {
    const part = Math.min(amount, openOf(bill));
    if (part > 0) bill.payments.push({date, amount: part, real});
    if (!bill.due || date <= bill.due) bill.repaid += amount;
}

function repay(card, date, amount, real, bill = card.bills.findLast(other => other.made < date)) {
    wait(card, date);
    card.balance -= amount;
    if (bill) countFor(bill, date, amount, real);
}

// ---------- Your card today ----------

const isBought = row => row.account === CARD;
/** How much more you owe because of this one. For a repayment that is below zero, and for a refund too. */
const owedMore = row => isBought(row) ? -row.amount : row.amount;

/**
 * The card as it is now: what you said you owed, and since that day everything you bought with it,
 * minus every repayment, plus the interest of every statement. Without a card this is null.
 */
export function creditCard({rows, today}, saved) {
    if (!saved) return null;
    const card = {...saved, began: saved.began ?? saved.from, rate: saved.rate ?? USUAL_RATE, ownRate: saved.rate, balance: saved.before, grown: 0, since: saved.from, bills: [],
        moves: rows.filter(row => isBought(row) || same(row.category, saved.category)).toReversed(), // the oldest first
        budget: {id: 'card', category: saved.category, amount: 0, fixed: false}}; // for when you planned nothing yourself
    let next = null;
    if (saved.statementDay) {
        // Begin with the last statement before that day. What you said has all the interest up to it, and nothing after.
        let first = statementAfter(saved, addDays(saved.from, -50));
        while ((next = statementAfter(saved, first.made)).made <= saved.from) first = next;
        const between = card.moves.filter(row => row.date > first.made && row.date < saved.from);
        const closing = saved.before - sum(between, owedMore);
        const bill = {...first, closing, interest: 0, stated: first.least !== null, least: first.least ?? leastOf(closing), payments: [], repaid: 0};
        for (const row of between.filter(row => !isBought(row))) countFor(bill, row.date, -row.amount, true);
        card.bills.push(bill);
        card.grown = interestOver(card, saved.before, daysBetween(first.made, saved.from));
    }
    const statementsUntil = date => {
        for (; next && next.made <= date; next = statementAfter(saved, next.made)) makeStatement(card, next);
    };
    const since = card.moves.filter(row => row.date >= saved.from);
    for (const row of since) {
        statementsUntil(addDays(row.date, -1)); // what happens on the day of the statement is still on it
        if (isBought(row)) buy(card, row.date, -row.amount);
        else repay(card, row.date, -row.amount, true);
    }
    statementsUntil(today);
    return {...card, paid: -sum(since.filter(row => !isBought(row)), row => row.amount), owed: Math.max(0, card.balance)};
}

/**
 * Paying off what you owe is not spending: what you bought was. That goes for everything from the day
 * the app follows your card. Before that it only saw the repayments, so those stay what you spent.
 */
export const isPaidOff = ({card}, row) => Boolean(card) && !isBought(row) && same(row.category, card.category) && row.date >= card.began;

/**
 * What you plan to pay off is a budget and never a bill, because the bill is what FNB asks. One
 * that you saved as a bill on a day belongs to the payday before that day.
 */
export function asRepayment(record) {
    if (!record.fixed) return record;
    const toDay = key => key.length === 7 ? dayIn(key, record.dueDay) : key;
    return {...record, fixed: false, dueDay: null, once: Object.fromEntries(Object.entries(record.once ?? {}).map(([key, amount]) => [toDay(key), amount])), skipped: (record.skipped ?? []).map(toDay)};
}

/** Is this the budget that your repayments go under? */
export const isRepayment = ({card}, budget) => Boolean(card) && same(budget.category, card.category) && !isShared(budget);
export const budgetOfCard = (book, pay) => budgetsFor(book, pay).find(budget => isRepayment(book, budget));

/** What you still plan to pay off in this stretch, with the minimum in it. 0 if there is no plan, or you left it out. */
export function plannedOff(book, pay) {
    const budget = budgetOfCard(book, pay);
    if (!budget) return 0;
    const {planned, spent, skipped} = planOf(book, budget, pay);
    return skipped ? 0 : Math.max(0, planned - spent);
}

/** What goes off your card in one stretch by your plan: what you planned, or the minimum if that is more. */
function limitIn(book, pay) {
    const budget = budgetOfCard(book, pay), plan = budget && planOf(book, budget, pay);
    return Math.max(plan && !plan.skipped ? plan.planned : 0, sum(askedIn(book, pay), bill => bill.expected));
}

/**
 * What you bought with your card and did not pay back yet, next to what you plan to pay off anyway.
 * You go through it day by day. What you buy comes on top. What you pay off goes to your plan first,
 * because that is for what you owed already, and the rest of it is for what you bought.
 *
 * At a payday no more of it is left than you really had then. If you spent that money on something
 * else, what you bought is a debt like all the rest, and your plan pays for it.
 *
 * open is what still has to be kept aside, and back what you paid back of it in every stretch.
 */
function followPurchases(book) {
    const {card} = book, back = new Map();
    let open = 0;
    for (const pay of book.pays.filter(pay => pay.end > card.began)) {
        if (pay.start > card.began) open = Math.min(open, Math.max(0, cashBefore(book, pay)));
        let planned = limitIn(book, pay), paid = 0;
        for (const row of card.moves.filter(row => isIn(pay, row.date))) {
            if (isBought(row)) {
                open = Math.max(0, open - row.amount);
                continue;
            }
            const toPlan = Math.min(planned, -row.amount), rest = Math.min(open, -row.amount - toPlan);
            planned -= toPlan;
            open -= rest;
            paid += rest;
        }
        back.set(pay, paid);
    }
    return {open, back};
}
const followed = new WeakMap();
const purchases = book => followed.get(book) ?? followed.set(book, followPurchases(book)).get(book);
export const paidBack = (book, pay) => purchases(book).back.get(pay) ?? 0;

/**
 * What is kept aside for what you bought: no more than there is money for, and no more than what you
 * will still owe after what you pay off by your plan.
 */
export const keptForCard = (book, money, byPlan) => book.card ? Math.max(0, Math.min(purchases(book).open, book.card.owed - byPlan, money)) : 0;

// ---------- From here until it is paid off ----------

/** The payday after this one. After the last one you filled in we count on one every month. */
export function payAfter(book, pay) {
    const day = pay.day ?? Number(pay.start.slice(8));
    return book.coming.find(other => other.start > pay.start) ?? {start: pay.end, end: dayIn(addMonths(monthOf(pay.end), 1), day), day};
}

/**
 * What happens to your card from today on, as a calendar: on a payday you pay off what you
 * planned, on a due day FNB takes what is missing of the minimum, and on the day of a statement
 * the interest is added. It goes on until the card is paid off. Between two paydays that is
 * together what you planned, or the minimum if that is more.
 *
 * steps   every payday that something goes off: {pay, date, planned, amount, owed}. amount is
 *         all of it, and owed is what the FNB app shows after it
 * bills   every statement and its minimum, also the ones that have been
 * line    what the FNB app shows after every day that something happens: {date, owed}
 * date    the day it is paid off, or null if that never comes. interest is what it costs until then
 *
 * As long as you did not say which day your statement comes, every payday counts as one.
 * @param every something else than your plan, the same at every payday, to try it out
 * @param kept  what is kept aside for what you bought with it. You pay that off before the next payday
 */
export function cardAhead(book, every = null, kept = 0) {
    const card = {...book.card, bills: book.card.bills.map(bill => ({...bill, payments: [...bill.payments]}))};
    const steps = [], calendar = [], line = [];
    const on = (date, order, happens) => calendar.push({date, order, happens}); // order: what goes first on the same day
    const isOwed = () => card.balance + interestOn(card) > 0;
    let pay = null, planned = 0, rest = 0; // the stretch we are in, what you planned for it, and what is left of that
    let coming = card.statementDay ? statementAfter(card, card.bills.at(-1).made) : null, last = book.today;

    const payOff = (date, wanted, bill) => {
        wait(card, date);
        const all = card.balance + interestOn(card);
        if (wanted <= 0 || all <= 0) return;
        const amount = all - wanted < 100 ? all : wanted; // the last cents of interest go along
        repay(card, date, amount, false, bill);
        rest -= amount;
        if (steps.at(-1)?.pay !== pay) steps.push({pay, date, planned, amount: 0});
        const step = steps.at(-1);
        step.amount += amount;
        step.owed = card.balance > 0 ? card.balance : all - amount;
        last = date;
    };
    const payday = next => () => {
        const now = next === book.pay, date = now ? book.today : next.start;
        pay = next;
        planned = rest = now ? plannedOff(book, pay) + kept : every ?? plannedOff(book, pay);
        if (card.statementDay || now) {
            // What you pay before a statement does not count for it. So if its minimum is due before
            // the next payday, the time to pay is after it.
            let when = date;
            for (let one = coming; one && one.due < pay.end; one = statementAfter(card, one.made)) when = addDays(one.made, 1);
            on(when, 0, () => payOff(when, rest));
        } else {
            makeStatement(card, {made: date, due: null, least: null}, daysIn(pay));
            const bill = card.bills.at(-1);
            payOff(date, Math.max(planned, bill.least), bill);
        }
        const after = payAfter(book, pay);
        on(after.start, 0, payday(after));
    };
    const dueDay = bill => {
        const date = bill.due < book.today ? book.today : bill.due;
        on(date, 1, () => payOff(date, openOf(bill), bill));
    };
    const statement = () => {
        makeStatement(card, coming);
        dueDay(card.bills.at(-1));
        coming = statementAfter(card, coming.made);
        on(coming.made, 2, statement);
    };

    on(book.today, 0, payday(book.pay));
    if (coming) {
        card.bills.filter(bill => openOf(bill) > 0 && bill.due >= addDays(book.pay.start, -LATE)).forEach(dueDay);
        on(coming.made, 2, statement);
    }
    while (isOwed() && steps.length < TOO_FAR) {
        calendar.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order);
        const {date, happens} = calendar.shift();
        happens();
        line.push({date, owed: Math.max(0, card.balance)});
    }
    return {steps, line, bills: card.bills, date: isOwed() ? null : last, interest: sum(steps, step => step.amount) - book.card.owed};
}

// Many pages ask the same, and your plan does not change while they are drawn.
const known = new WeakMap();
const ahead = book => known.get(book) ?? known.set(book, cardAhead(book)).get(book);

/**
 * The least FNB asks for your card between two paydays: usually one minimum, sometimes two.
 * statement is the one it is on. early is what you already paid of it before this payday, so
 * expected is what this payday still has to pay.
 */
export function askedIn(book, pay) {
    if (!book.card) return [];
    const isHere = ({made, due, payments, least}) => due === null ? made === pay.start : isIn(pay, due)
        || (pay === book.pay && due < pay.start && due >= addDays(pay.start, -LATE) && sum(payments.filter(one => one.real), one => one.amount) < least);
    return ahead(book).bills.filter(isHere).map(bill => {
        const real = bill.payments.filter(payment => payment.real), before = payment => payment.date < pay.start;
        const early = sum(real.filter(before), payment => payment.amount), spent = sum(real, payment => payment.amount);
        const expected = bill.least - sum(bill.payments.filter(before), payment => payment.amount), left = Math.max(0, expected - spent + early);
        return {statement: bill, due: bill.due, early, spent, expected, left, paid: left === 0, paidOn: real.at(-1)?.date ?? null};
    }).filter(bill => bill.expected > 0 || bill.spent > 0);
}

/** Then you can leave out what you planned, but never all of it: FNB takes the minimum. */
export const hasMinimum = (book, budget, pay) => isRepayment(book, budget) && askedIn(book, pay).length > 0;

/** The first minimum that you still have to pay, and before which payday. Or null. */
export const nextMinimum = book => [book.pay, ...book.coming].flatMap(pay => askedIn(book, pay).map(bill => ({...bill, pay}))).find(bill => bill.left > 0) ?? null;
