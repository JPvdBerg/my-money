// The sums behind the pages. Nothing here touches the screen or the saved data: every
// function takes the book (see book.js) and gives back an answer, which makes it easy to test.

import {addDays, addMonths, dayIn, daysBetween, monthOf, shortDay} from './dates.js';
import {perDay, roundRand, sum} from './money.js';
import {same, SAVINGS, suggestKeyword, UNSORTED} from './rules.js';
import {daysIn, isIn, isWaitingForPay, salaryIn} from './book.js';
import {askedIn, CARD, isPaidOff, isRepayment, keptForCard, paidBack} from './card.js';
import {keptForSavings, openPots, paidFrom} from './savings.js';
import {endOf, startOf, stretch} from './paydays.js';
import {activeIn, budgetsFor, covers, incomesFor, isShared, kindOf, limitOf, membersOf, nameOf, namesIn, sameMembers, thisTime, usualOn} from './plan.js';

export const DAYS_FOR_THE_BANK = 3;  // how long a payment can take to reach the statement
const DAYS_TO_PASS_ON = 45;          // money for someone else, not sent on by then, is settled
const PAID_FROM = 0.95;              // a bill is paid once 95% of it has gone off
const CLOSE_ENOUGH = 0.25;
const CAN_CUT = 0.2;
const ONCE_OFF = 100000;             // R1 000
const TOO_EARLY = 4;                 // days after payday that say nothing yet about how it goes

const isOut = row => row.amount < 0;
const cost = row => Math.max(0, -row.amount);

// ---------- Bills ----------

/**
 * The bills that belong to one stretch between paydays. One on a fixed day can fall in it twice
 * when it is long. A bill without a day is expected once, right after payday.
 */
export function billsIn(book, pay) {
    const bills = [];
    for (const budget of budgetsFor(book, pay).filter(b => b.fixed)) {
        const payments = book.parts.filter(row => isOut(row) && same(row.category, budget.category));
        const dates = budget.dueDay ? dueDates(budget, pay.start, pay.end) : [null];
        // One that should have gone off just before payday may still be on its way.
        if (budget.dueDay && pay === book.pay && payments.length) {
            dates.unshift(...dueDates(budget, addDays(pay.start, -7), pay.start)
                .filter(due => !isPaid(thisTime(budget, pay, due).amount, sum(paymentsFor(book, budget, payments, due, pay), cost))));
        }
        for (const due of dates) {
            const paidRows = paymentsFor(book, budget, payments, due, pay);
            const spent = sum(paidRows, cost);
            const {once, skip, usual} = thisTime(budget, pay, due);
            const before = lastTime(book, budget, payments, due, pay);
            // Go by last time only if it is near the budget: a double or a half payment
            // would otherwise throw the prediction off.
            const byLastTime = Math.abs(before - usual) <= usual * CLOSE_ENOUGH;
            const guess = byLastTime ? before : usual;
            const expected = once ?? guess;
            // cost is what it takes from the money of this stretch. What you paid from your savings does not.
            bills.push({
                budget, due, spent, expected, cost: Math.max(expected, spent) - sum(paidRows.filter(paidFrom), cost), once, usual, guess,
                skipped: skip,
                paid: isPaid(once ?? usual, spent),
                paidOn: paidRows[0]?.date ?? null,
                left: Math.max(0, expected - spent),
            });
        }
    }
    return bills;
}

const isPaid = (amount, spent) => spent >= amount * PAID_FROM;

function dueDates(budget, from, until) {
    const dates = [];
    for (let month = monthOf(from); month <= monthOf(until); month = addMonths(month, 1)) {
        const due = dayIn(month, budget.dueDay);
        if (due >= from && due < until) dates.push(due);
    }
    return dates;
}

/** Banks collect a day early or late, so a payment belongs to the due date nearest to it. */
function paymentsFor(book, budget, payments, due, pay) {
    if (due === null) return payments.filter(row => isIn(pay, row.date));
    return payments.filter(row => (row.due ?? nearestDue(budget, row.date)) === due);
}

function nearestDue(budget, date) {
    const month = monthOf(date);
    return [-1, 0, 1].map(step => dayIn(addMonths(month, step), budget.dueDay))
        .reduce((a, b) => Math.abs(daysBetween(date, b)) < Math.abs(daysBetween(date, a)) ? b : a);
}

/**
 * What this bill cost the last time, or the time before that. 0 if we don't know. A time you
 * gave another amount says nothing about the next one, and neither does an old price.
 */
function lastTime(book, budget, payments, due, pay) {
    const usual = usualOn(budget, due ?? pay.start);
    const earlier = due ? [1, 2, 3, 4, 5, 6].map(back => ({pay, due: dayIn(addMonths(monthOf(due), -back), budget.dueDay)}))
        : book.pays.filter(other => other.start < pay.start).toReversed().map(other => ({pay: other, due: null}));
    for (const time of earlier.filter(time => (time.due ?? time.pay.start) <= book.today).slice(0, 2)) {
        if (thisTime(budget, time.pay, time.due).once !== null || usualOn(budget, time.due ?? time.pay.start) !== usual) continue;
        const rows = paymentsFor(book, budget, payments, time.due, time.pay);
        if (rows.length) return sum(rows, cost);
    }
    return 0;
}

// ---------- Everyday budgets ----------

/**
 * What your plan says about one everyday budget in one stretch, and what went to it. A budget
 * with a daily amount is that amount times the days. The amount, the first day and leaving it out
 * can all be different once (see plan.js).
 *
 * What you paid with money from your savings does not use the budget: that money had its own job.
 * fromSavings is what that came to. Only what goes off your card counts however you paid it.
 */
export function planOf(book, budget, pay) {
    const byDay = Boolean(budget.perDay);
    const {once, usual, from: later, skip: skipped} = thisTime(budget, pay);
    const from = later ?? pay.start;
    const days = daysBetween(from, pay.end);
    const aDay = byDay ? once ?? usual : null;

    const repays = isRepayment(book, budget), here = book.parts.filter(row => isOut(row) && isIn(pay, row.date) && covers(budget, row.category));
    const all = here.filter(row => repays ? row.account !== CARD : book.counts(row) && !paidFrom(row));
    const rows = all.filter(row => row.date >= from);
    const isSmall = row => !byDay && budget.ignoreUnder && cost(row) < budget.ignoreUnder;
    const counted = rows.filter(row => !isSmall(row));
    return {
        byDay, aDay, once, usual, from, days, skipped, rows, counted, planned: byDay ? aDay * days : once ?? usual, spent: sum(counted, cost),
        earlier: sum(all, cost) - sum(rows, cost), small: rows.filter(isSmall), fromSavings: sum(here.filter(paidFrom), cost),
    };
}

/**
 * One everyday budget the way you see it. If categories share it, everything is about all of
 * them together. parts says who used what: {category, spent}, and if you said how much of it that one
 * can use, most is that and over what went past it.
 *
 * What you pay off on your card is a budget too, and repays is true for it. The minimum is in it:
 * asked says which ones (see card.js) and least is what they come to. If that is more than you
 * planned, or you left it out, the bank takes it anyway. Paying off more is never wrong, so then
 * it costs what you paid, without what you paid back of things you bought with it: those cost
 * something already.
 */
export function everydayLine(book, budget, pay) {
    const {counted, planned, ...plan} = planOf(book, budget, pay);
    const {byDay, from, days, spent} = plan;
    const repays = isRepayment(book, budget), asked = repays ? askedIn(book, pay) : [], least = sum(asked, bill => bill.expected);
    const skipped = plan.skipped && !(repays && (least || spent));
    const limit = repays ? Math.max(plan.skipped ? 0 : planned, least) : planned;
    const current = pay === book.pay;
    const gone = Math.max(0, Math.min(days, daysBetween(from, book.today) + 1));
    return {
        ...plan, name: nameOf(budget), budget, skipped, limit, repays, asked, least,
        parts: isShared(budget) ? membersOf(budget).map(category => {
            const spent = sum(counted.filter(row => same(row.category, category)), cost), most = limitOf(budget, category);
            return {category, spent, ...(most !== null && {most, over: Math.max(0, spent - most)})};
        }) : [],
        begun: from <= book.today,
        left: skipped ? 0 : Math.max(0, limit - spent, sum(asked, bill => bill.left)),
        over: skipped || repays ? 0 : Math.max(0, spent - limit),
        cost: repays ? Math.max(0, Math.max(limit, spent - paidBack(book, pay)) - plan.fromSavings) : limit,
        percent: limit ? Math.min(100, Math.floor(spent * 100 / limit)) : 100,
        timePercent: Math.floor(gone * 100 / days),
        tooFast: !skipped && !repays && current && gone > 0 && isTooFast(spent, limit, gone, days),
    };
}

/** Every budget of one stretch that is not a bill. If you planned nothing for your card, the minimum still has to be paid, and what you paid off shows. */
export function everydayIn(book, pay) {
    const budgets = budgetsFor(book, pay);
    const lines = budgets.filter(b => !b.fixed).map(b => everydayLine(book, b, pay));
    const isMissing = book.card && !budgets.some(b => covers(b, book.card.category))
        && (askedIn(book, pay).length > 0 || book.rows.some(row => isOut(row) && isIn(pay, row.date) && isPaidOff(book, row)));
    return isMissing ? [...lines, everydayLine(book, book.card.budget, pay)] : lines;
}

/** What you pay off on your card between two paydays, with the minimum in it: the line you also see on the Budget tab. */
export const repaymentIn = (book, pay) => everydayIn(book, pay).find(line => line.repays);

/** Whether there is a budget or a bill for a category in one stretch. One that you left out is none. */
export function plannedIn(book, pay) {
    const all = [...everydayIn(book, pay).filter(line => !line.skipped).map(line => line.budget), ...budgetsFor(book, pay).filter(b => b.fixed)];
    return category => all.some(budget => covers(budget, category));
}

/**
 * Being a little ahead early on means nothing: you don't buy groceries every day. So this is
 * the rule the bank Monzo described for its first targets: warn only when you could no longer
 * catch up by spending 20% less a day for the rest of the time.
 */
export function isTooFast(spent, limit, daysGone, days) {
    const aDay = limit / days;
    return spent > aDay * daysGone + aDay * CAN_CUT * (days - daysGone) + 0.001;
}

/** A budget you follow by the day, with every day in it, for the chart and the table. */
export function dailyPlan(book, line) {
    const news = lastKnown(book);
    const known = news && news < book.today ? news : book.today;
    const list = [];
    let spent = 0;
    for (let i = 0; i < line.days; i++) {
        const date = addDays(line.from, i);
        const thatDay = date <= known ? sum(line.rows.filter(row => row.date === date), cost) : null;
        spent += thatDay ?? 0;
        // Later days stay empty, or a week without news would look like a week without spending.
        list.push({date, spent: thatDay, soFar: thatDay === null ? null : spent, plan: line.aDay * (i + 1)});
    }
    const counted = list.filter(day => day.spent !== null).length;
    const daysLeft = line.days - counted;
    const remaining = Math.max(0, line.limit - spent);
    return {
        line, list, counted, daysLeft, spent, remaining,
        countedTo: counted ? list[counted - 1].date : null,
        planSoFar: line.aDay * counted,
        ahead: line.aDay * counted - spent, // below zero: you spent more than planned
        fromHere: daysLeft ? perDay(remaining, daysLeft) : 0,
    };
}

// ---------- Planning ahead ----------

/** All records of one type: 'budget', 'income' or 'saving', which is what you put away in each of your savings. */
export const recordsOf = (book, type) => type === 'income' ? book.incomes : type === 'saving' ? openPots(book) : book.budgets;

/**
 * The times you can plan something else for: this stretch and the ones you know are coming.
 * For a bill on a fixed day that is every day it still has to go off. The income of this
 * stretch is not in the list, because that is already on your account.
 */
export function timesOf(book, type, record) {
    if (record.only) return [];
    const pays = [book.pay, ...book.coming].filter(pay => activeIn(recordsOf(book, type), pay).some(other => other.id === record.id)
        && (type !== 'income' || pay !== book.pay || !book.coming.length));
    if (!(record.fixed && record.dueDay)) return pays.map(pay => ({type, record, pay, due: null, key: pay.start, label: untilOf(book, pay)}));
    const open = billsIn(book, book.pay).filter(bill => bill.budget.id === record.id && !bill.paid).map(bill => ({pay: book.pay, due: bill.due}));
    const later = pays.filter(pay => pay !== book.pay).flatMap(pay => dueDates(record, pay.start, pay.end).map(due => ({pay, due})));
    return [...open, ...later].map(time => ({type, record, ...time, key: monthOf(time.due), label: shortDay(time.due)}));
}

/** The one to show first: the first time that is not as usual, or else the next one. */
export function firstTime(book, type, record) {
    const times = timesOf(book, type, record);
    return times.find(time => thisTime(record, time.pay, time.due).any) ?? times[0];
}

/**
 * What the app counts on this one time if you say nothing about it. For a bill that can be what
 * it was the last time, and not the amount in your plan.
 */
export const countsOn = (book, {record, pay, due}) => billsIn(book, pay).find(bill => bill.budget.id === record.id && bill.due === due)?.guess
    ?? thisTime(record, pay, due).usual;

export const untilOf = (book, pay) => pay !== book.pay ? stretch(pay) : 'until ' + endOf(pay);

/** Everything that is not as usual now, or will change. One list to look after all of it. */
export function changesIn(book) {
    const list = [];
    for (const type of ['income', 'budget', 'saving']) {
        for (const record of recordsOf(book, type)) {
            const known = [book.pay, ...book.coming];
            const only = record.only && known.find(pay => isIn(pay, record.only));
            if (only) list.push({type, record, pay: only, due: null, key: null, label: untilOf(book, only), only: true, amount: record.perDay ?? record.amount});
            for (const time of timesOf(book, type, record)) {
                const different = thisTime(record, time.pay, time.due);
                if (different.any) list.push({...time, ...different});
            }
            for (const pay of book.coming.filter(pay => !(record.ends < pay.start))) {
                const starts = record.begins === pay.start, stops = record.ends === pay.start;
                const before = [book.pay, ...book.coming].filter(other => other.start < pay.start).at(-1);
                const old = starts && activeIn(recordsOf(book, type), before).find(other => !other.only && same(other.category, record.category));
                // It takes over from one that is exactly the same: that is no news.
                if (old && sameMembers(old, record) && kindOf(old) === kindOf(record) && usualOn(old, before.start) === usualOn(record, pay.start)) continue;
                // And it does not stop if another one goes on with it.
                if (stops && activeIn(recordsOf(book, type), pay).some(other => other.begins === pay.start && covers(other, record.category))) continue;
                if (starts || stops || record.later?.[pay.start] !== undefined) {
                    list.push({type, record, pay, due: null, key: pay.start, scope: 'on', label: 'from ' + startOf(pay), starts, stops, regrouped: Boolean(old) && !sameMembers(old, record),
                        amount: usualOn(record, pay.start), was: usualOn(record, addDays(pay.start, -1))});
                }
            }
        }
    }
    return list.sort((a, b) => a.pay.start < b.pay.start ? -1 : a.pay.start > b.pay.start ? 1 : 0);
}

/**
 * The plan for a payday that still has to come: what comes in, and where it goes. was is what
 * it is in the stretch before, so that you can see what changes.
 */
export function planFor(book, pay) {
    const before = [book.pay, ...book.coming].filter(other => other.start < pay.start).at(-1);
    const {everyday, bills} = budgetsIn(book, pay);
    const old = budgetsIn(book, before);
    const withWas = (type, record, amount) => {
        const there = activeIn(recordsOf(book, type), before).find(other => same(other.category, record.category));
        // For now, what you really got says more than what you expected.
        const was = !there ? null : type === 'income' && before === book.pay ? there.amount : thisTime(there, before).amount;
        return {record, amount, was};
    };
    const incomes = incomesFor(book, pay).map(record => withWas('income', record, thisTime(record, pay).amount));
    const savings = openPots(book).map(pot => withWas('saving', pot, thisTime(pot, pay).amount));
    const moneyIn = sum(incomes, income => income.amount), inSavings = sum(savings, saving => saving.amount);
    const inBills = sum(bills.filter(bill => !bill.skipped), bill => bill.expected);
    const inBudgets = sum(everyday.filter(line => !line.skipped), line => line.limit);
    return {
        incomes, savings, moneyIn, inBills, inBudgets, inSavings,
        bills: bills.map(bill => {
            const other = old.bills.find(o => o.budget === bill.budget);
            return {...bill, was: !other ? null : other.skipped ? 0 : other.paid ? other.spent : other.expected};
        }),
        everyday: everyday.map(line => {
            const other = old.everyday.find(o => same(o.budget.category, line.budget.category) && o.byDay === line.byDay);
            return {...line, was: other ? other.skipped ? 0 : other.aDay ?? other.cost : null};
        }),
        left: moneyIn - inBills - inBudgets - inSavings,
    };
}

/** Everything the Budget page shows about one stretch. */
export function budgetsIn(book, pay) {
    const everyday = everydayIn(book, pay).sort((a, b) => Number(b.byDay) - Number(a.byDay) || b.limit - a.limit);
    const bills = billsIn(book, pay)
        .sort((a, b) => (a.due ?? '') < (b.due ?? '') ? -1 : (a.due ?? '') > (b.due ?? '') ? 1 : b.expected - a.expected);

    const outside = new Map(), isPlanned = plannedIn(book, pay);
    let moneyIn = 0;
    for (const row of book.parts) {
        if (!isIn(pay, row.date) || !book.counts(row) || paidFrom(row)) continue;
        if (!isOut(row)) moneyIn += row.account ? 0 : row.amount; // a refund on your card is not income
        else if (!isPlanned(row.category)) {
            outside.set(row.category, (outside.get(row.category) ?? 0) + cost(row));
        }
    }
    const unbudgeted = [...outside].map(([category, spent]) => ({category, spent})).sort((a, b) => b.spent - a.spent);
    const planned = sum(everyday.filter(line => !line.skipped), line => line.cost)
        + sum(bills.filter(bill => !bill.skipped), bill => bill.cost);
    const saved = savedIn(book, pay);
    return {everyday, bills, unbudgeted, moneyIn, planned, saved,
        unplanned: moneyIn - planned - saved - sum(unbudgeted, u => u.spent)};
}

// ---------- What you have until payday ----------

/** The newest date we know anything about, from the bank or from you. */
const lastKnown = book => book.rows[0]?.date ?? null;

/** The bank must have processed something this old, so its balance already includes it. */
const isInBalance = (row, statementDate) =>
    statementDate !== null && row.date < addDays(statementDate, -DAYS_FOR_THE_BANK);

/** Typed in after you said what you had. What you did before that was already taken off. */
const isSinceStart = (row, start) => !start || (row.order >= start.order && row.date >= start.date);

/** What is on your current account: what the bank says, or you said, and what you typed in since. */
function onAccount(book) {
    const {start} = book, fromBank = book.cash.filter(row => !row.typed);
    const statementDate = fromBank[0]?.date ?? null;
    const typed = book.cash.filter(row => row.typed && !isInBalance(row, statementDate) && isSinceStart(row, start));
    return {fromBank, statementDate, typed, balance: start ? start.amount : closingBalance(fromBank), added: sum(typed, row => row.amount)};
}

/** What was on it when this payday came. A salary that landed a few days early is not in it. */
export function cashBefore(book, pay) {
    if (book.start && book.start.date > pay.start) return Infinity; // from before you said it, so we don't know
    const {fromBank, typed, balance, added} = onAccount(book), salary = salaryIn(book, pay);
    return balance + added - sum([...fromBank, ...typed].filter(row => row.date >= pay.start || row === salary), row => row.amount);
}

/**
 * Where you stand: the real balance, what still has to be paid from it, and what that
 * leaves you until payday.
 */
export function forecast(book) {
    const {statementDate, typed, balance, added} = onAccount(book), {start} = book;

    const bills = billsIn(book, book.pay);
    const toPay = bills.filter(bill => !bill.skipped && !bill.paid)
        .sort((a, b) => (a.due ?? '') < (b.due ?? '') ? -1 : 1); // the ones without a day first
    const billsTotal = sum(toPay, bill => bill.left);
    const balanceDate = statementDate ?? start?.date ?? null;
    const toPassOn = balanceDate ? moneyToPassOn(book, balanceDate) : 0;
    const afterBills = balance + added - billsTotal - toPassOn;

    const lines = everydayIn(book, book.pay);
    // Money for a budget already has a job. Calling it free would promise it twice.
    const kept = lines.filter(line => line.left > 0).map(({budget, name, left}) => ({category: budget.category, name, members: namesIn(budget), isShared: isShared(budget), left}));
    const setAside = sum(kept, item => item.left);
    // What you bought with your card is gone already, even though it is still on your account. And
    // what you planned to put away has a job too, as far as there is money for it.
    const forCard = keptForCard(book, afterBills - setAside, lines.find(line => line.repays)?.left ?? 0);
    const savings = keptForSavings(book, afterBills - setAside - forCard), forSavings = sum(savings, item => item.left);
    const free = afterBills - setAside - forCard - forSavings;

    const news = [balanceDate, typed[0]?.date].filter(Boolean).sort().at(-1) ?? null;
    // After a week without news the balance is a week old too, so it has to pay for those
    // days as well. Counting from today would look as if you had more to spend.
    const countedFrom = news === null || news >= book.today ? book.today : addDays(news, 1);
    const daysLeft = Math.max(1, daysBetween(countedFrom, book.pay.end));
    return {
        statementDate, balance, added, typed, bills, toPay, billsTotal, toPassOn, afterBills, kept, setAside, forCard, savings, forSavings, free,
        lastKnown: news, countedFrom, daysLeft,
        perDay: free > 0 ? perDay(free, daysLeft) : 0,
    };
}

/** The first day there is no free money for at this pace, or null if it lasts until payday. */
export function runsOutOn(book, now, aDay) {
    if (!aDay || now.free <= 0) return null;
    const date = addDays(now.countedFrom, Math.floor(now.free / aDay));
    return date < book.pay.end ? date : null;
}

/**
 * The balance after the last payment the bank processed. The newest date is not enough: the
 * date is when you paid, but the balance follows the order the bank worked in. Every balance
 * is the starting point of the next payment, except the last one.
 */
export function closingBalance(rows) {
    const ends = new Map(); // times an amount was a balance, minus times it was a starting point
    const count = (amount, change) => ends.set(amount, (ends.get(amount) ?? 0) + change);
    for (const row of rows) {
        count(row.balance, 1);
        count(row.balance - row.amount, -1);
    }
    return (rows.find(row => ends.get(row.balance) > 0) ?? rows[0])?.balance ?? 0;
}

/**
 * Money you received for someone else and have not sent on. Only a left-out category that has
 * had money in and out counts: your own transfers are not money you hold for someone.
 */
function moneyToPassOn(book, balanceDate) {
    return sum(book.leftOut, name => {
        const rows = book.parts.filter(row => !row.account && same(row.category, name));
        if (!rows.some(isOut) || !rows.some(row => row.amount > 0)) return 0;
        return rows.filter(row => row.date >= addDays(balanceDate, -DAYS_TO_PASS_ON))
            .sort((a, b) => a.date !== b.date ? (a.date < b.date ? -1 : 1) : b.amount - a.amount)
            // Sending money you had not received does not create a debt.
            .reduce((held, row) => Math.max(0, held + row.amount), 0);
    });
}

// ---------- What you really do ----------

/**
 * What the last 90 days on the statement say. It goes next to your plans, because a plan by
 * itself can say anything.
 *
 * perDay leaves out bills, budgets (their money is kept aside) and single payments of
 * R1 000 or more, such as paying off a card. perMonth leaves out nothing.
 *
 * What you buy with your card is never on the statement, so there what you typed in counts.
 */
export function usualSpending(book) {
    const news = book.cash.find(row => !row.typed)?.date ?? '';
    const own = book.parts.filter(row => (!row.typed || (row.account === CARD && row.date <= news)) && book.counts(row));
    const nothing = {perDay: null, perMonth: () => null, leftOver: null, pays: []};
    if (!own.length) return nothing;
    const first = own.at(-1).date;
    const last = own[0].date;
    const from = [addDays(last, -89), first].sort().at(-1);
    const days = daysBetween(from, last) + 1;
    if (days < 30) return nothing;

    const recent = own.filter(row => isOut(row) && row.date >= from);
    const everyday = recent.filter(row => cost(row.whole ?? row) < ONCE_OFF && !budgetsFor(book, book.pay).some(b => covers(b, row.category)));

    // Only whole stretches: the first and the last are usually partly on the statement.
    const pays = book.pays.filter(pay => pay.start > first && pay.end <= last).slice(-3);
    const net = sum(own.filter(row => pays.some(pay => isIn(pay, row.date))), row => row.amount);
    return {
        perDay: roundRand(sum(everyday, cost) / days),
        perMonth: category => {
            const rows = recent.filter(row => same(row.category, category));
            return rows.length ? roundRand(sum(rows, cost) * 30 / days) : null;
        },
        pays,
        leftOver: pays.length ? roundRand(net / pays.length) : null,
    };
}

/** Days since payday on which you bought nothing. Bills and bank fees don't spoil a day. */
export function noSpendDays(book, pay = book.pay) {
    // Only a statement proves that nothing was bought. One payment you typed in says nothing
    // about the days before it. And what you bought with a card is never on it.
    if (book.card) return [];
    const news = book.rows.find(row => !row.typed)?.date ?? '';
    const bought = new Set(book.parts.filter(row => isOut(row) && book.counts(row) && row.category !== book.called('Bank fees')
        && !budgetsFor(book, pay).some(b => b.fixed && same(b.category, row.category))).map(row => row.date));
    const days = [];
    // Today is not over.
    for (let date = pay.start; date < pay.end && date < book.today && date <= news; date = addDays(date, 1)) {
        if (!bought.has(date)) days.push(date);
    }
    return days;
}

// ---------- The days between two paydays ----------

/**
 * What still goes off on one day before payday: your bills, and the minimum of your card. What is
 * late sits at today, because that is when it can still go off.
 */
export function goingOff(book, now, date) {
    const bills = now.toPay.map(bill => ({...bill, name: bill.budget.category}));
    const minimums = askedIn(book, book.pay).filter(bill => bill.left > 0).map(bill => ({...bill, name: 'Card minimum'}));
    return [...bills, ...minimums].filter(bill => bill.due && (bill.due < book.today ? book.today : bill.due) === date);
}

/** Every day from payday up to and including the next one, for the ruler of the bills. */
export function daysUntilPay(book, now) {
    const {pay, today} = book;
    return Array.from({length: daysIn(pay) + 1}, (_, i) => {
        const date = addDays(pay.start, i);
        return {date, when: date < today ? 'past' : date === today ? 'today' : 'coming', due: goingOff(book, now, date).length > 0, payday: date === pay.start || date === pay.end};
    });
}

// ---------- To sort ----------

/** Payments without a category that look alike, so you decide once instead of eight times. */
export function unsorted(book) {
    const groups = new Map();
    for (const row of book.rows) {
        if (row.category !== UNSORTED || (row.typed && book.hasStatement && !row.account)) continue; // yours is soon replaced
        const words = row.typed ? row.id : suggestKeyword(row.text);
        if (!groups.has(words)) groups.set(words, []);
        groups.get(words).push(row);
    }
    return [...groups.values()]
        .map(rows => ({newest: rows[0], count: rows.length, total: sum(rows, row => Math.abs(row.amount))}))
        .sort((a, b) => b.total - a.total);
}

// ---------- Looking back ----------

const STRETCHES = 8; // how many paydays the charts look back

/** The stretches for a chart. One that is only half on your statement would look like a good one. */
const lookBack = (book, pay) => book.pays.filter(other => !other.cut || other === pay).slice(-STRETCHES);

/** Everything the Spending page shows about one stretch, except the list of payments. */
export function spendingIn(book, pay) {
    const own = book.parts.filter(book.counts);
    const rows = own.filter(row => isIn(pay, row.date));
    const categories = [...totals(rows)].map(([category, spent]) => ({category, spent}))
        .sort((a, b) => b.spent - a.spent || (a.category < b.category ? -1 : 1));
    return {
        categories,
        ...inAndOut(rows),
        saved: savedIn(book, pay),
        leftOut: book.leftOut.map(name => ({name, ...inAndOut(book.parts.filter(row => isIn(pay, row.date) && same(row.category, name)))}))
            .filter(left => left.moneyIn || left.moneyOut),
        history: lookBack(book, pay).map(p => ({pay: p, ...inAndOut(own.filter(row => isIn(p, row.date)))})),
    };
}

/** One category through time: what it came to in every stretch. pay is the one you look at. */
export function historyOf(book, category, income, pay = book.pay) {
    const rows = book.parts.filter(row => same(row.category, category) && isOut(row) !== income);
    return lookBack(book, pay).map(pay => ({pay, values: [sum(rows.filter(row => isIn(pay, row.date)), row => Math.abs(row.amount))]}));
}

/**
 * What you spent since payday, next to what you had spent at the same day last time. Your bills are not in it:
 * those go off on other days every time. Null for as long as there is nothing fair to compare with: a last
 * time that is only half on your statement, or that was already over by this day.
 *
 * days is how many of them we know, and list has every day of last time: soFar is now, and plan is then.
 */
export function nextToLast(book) {
    const {pay, pays} = book, before = pays.at(-2), news = lastKnown(book), days = news ? daysBetween(pay.start, news) + 1 : 0;
    if (!before || before.cut || before.guessed || pay.guessed || isWaitingForPay(book) || days < TOO_EARLY || days > daysIn(before)) return null;
    if ([book.rows.at(-1).date, book.start?.since ?? '9999'].sort()[0] > before.start) return null; // we only know the end of it
    const isBill = category => [pay, before].some(one => budgetsFor(book, one).some(b => b.fixed && same(b.category, category)));
    const spent = one => book.parts.filter(row => isOut(row) && isIn(one, row.date) && book.counts(row) && !isBill(row.category)).map(row => ({category: row.category, day: daysBetween(one.start, row.date), amount: cost(row)}));
    const [now, then] = [spent(pay), spent(before)], until = (rows, day) => rows.filter(row => row.day <= day), at = days - 1;
    if (!then.length) return null;
    const categories = [...new Set([...now, ...until(then, at)].map(row => row.category))].map(category => {
        const [is, was] = [now, until(then, at)].map(rows => sum(rows.filter(row => row.category === category), row => row.amount));
        return {category, is, was};
    }).sort((a, b) => Math.abs(b.is - b.was) - Math.abs(a.is - a.was) || (a.category < b.category ? -1 : 1));
    const total = (rows, day) => sum(until(rows, day), row => row.amount);
    return {before, days, categories, is: total(now, at), was: total(then, at),
        list: Array.from({length: daysIn(before)}, (_, day) => ({soFar: day <= at ? total(now, day) : null, plan: total(then, day)}))};
}

/** What went from your current account to your savings in this stretch, minus what came back. */
export const savedIn = (book, pay) =>
    -sum(book.cash.filter(row => isIn(pay, row.date) && same(row.category, SAVINGS)), row => row.amount);

/** What your current account went up or down in this stretch, without the money that is not yours. */
export const leftOf = (book, pay) =>
    sum(book.parts.filter(row => !row.account && isIn(pay, row.date) && !book.leftOut.some(name => same(name, row.category))), row => row.amount);

/**
 * Where the money of one stretch came from and where it went, over all your accounts. Both sides are
 * always the same: moneyIn + withCard + fromPots = moneyOut + saved + paidOff + change, and change is
 * what your current account went up or down.
 */
export function flowIn(book, pay) {
    const rows = book.parts.filter(row => isIn(pay, row.date)), own = rows.filter(book.counts), saved = savedIn(book, pay);
    return {
        ...inAndOut(own), saved: Math.max(0, saved), change: leftOf(book, pay),
        withCard: sum(own.filter(row => row.account === CARD), cost),
        fromPots: sum(own.filter(row => row.account && row.account !== CARD), cost) + Math.max(0, -saved),
        paidOff: sum(rows.filter(row => !row.account && isPaidOff(book, row)), row => -row.amount),
    };
}

/** What came in on your current account, and what you spent, however you paid it. */
export const inAndOut = rows => ({
    moneyIn: sum(rows.filter(row => row.amount > 0 && !row.account), row => row.amount),
    moneyOut: sum(rows, cost),
});

function totals(rows) {
    const map = new Map();
    for (const row of rows.filter(isOut)) map.set(row.category, (map.get(row.category) ?? 0) + cost(row));
    return map;
}
