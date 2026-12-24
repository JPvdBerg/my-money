// The sums behind the pages. Nothing here touches the screen or the saved data: every
// function takes the book (see book.js) and gives back an answer, which makes it easy to test.

import {addDays, addMonths, daysBetween, monthOf, shortDay} from './dates.js';
import {perDay, roundRand, sum} from './money.js';
import {same, SAVINGS, suggestKeyword, UNSORTED} from './rules.js';
import {dayIn, daysIn, isIn, isWaitingForPay} from './book.js';
import {askedIn, isRepayment} from './card.js';
import {activeIn, budgetsFor, covers, incomesFor, isShared, kindOf, membersOf, nameOf, sameMembers, thisTime, usualOn} from './plan.js';

export const DAYS_FOR_THE_BANK = 3;  // how long a payment can take to reach the statement
const DAYS_TO_PASS_ON = 45;          // money for someone else, not sent on by then, is settled
const PAID_FROM = 0.95;              // a bill is paid once 95% of it has gone off
const CLOSE_ENOUGH = 0.25;
const CAN_CUT = 0.2;
const ONCE_OFF = 100000;             // R1,000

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
        const payments = book.rows.filter(row => isOut(row) && same(row.category, budget.category));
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
            bills.push({
                budget, due, spent, expected, cost: Math.max(expected, spent), once, usual, guess,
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
 */
export function planOf(book, budget, pay) {
    const byDay = Boolean(budget.perDay);
    const {once, usual, from: later, skip: skipped} = thisTime(budget, pay);
    const from = later ?? pay.start;
    const days = daysBetween(from, pay.end);
    const aDay = byDay ? once ?? usual : null;

    const all = book.rows.filter(row => isOut(row) && book.counts(row) && isIn(pay, row.date) && covers(budget, row.category));
    const rows = all.filter(row => row.date >= from);
    const isSmall = row => !byDay && budget.ignoreUnder && cost(row) < budget.ignoreUnder;
    const counted = rows.filter(row => !isSmall(row));
    return {
        byDay, aDay, once, usual, from, days, skipped, rows, counted, planned: byDay ? aDay * days : once ?? usual, spent: sum(counted, cost),
        earlier: sum(all, cost) - sum(rows, cost), small: rows.filter(isSmall),
    };
}

/**
 * One everyday budget the way you see it. If categories share it, everything is about all of
 * them together. parts says who used what.
 *
 * What you pay off on your card is a budget too, and repays is true for it. The minimum is in it:
 * asked says which ones (see card.js) and least is what they come to. If that is more than you
 * planned, or you left it out, the bank takes it anyway. Paying off more is never wrong, so then
 * it costs what you paid.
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
        parts: isShared(budget) ? membersOf(budget).map(category => ({category, spent: sum(counted.filter(row => same(row.category, category)), cost)})) : [],
        begun: from <= book.today,
        left: skipped ? 0 : Math.max(0, limit - spent, sum(asked, bill => bill.left)),
        over: skipped || repays ? 0 : Math.max(0, spent - limit),
        cost: repays ? Math.max(limit, spent) : limit,
        percent: limit ? Math.min(100, Math.floor(spent * 100 / limit)) : 100,
        timePercent: Math.floor(gone * 100 / days),
        tooFast: !skipped && !repays && current && gone > 0 && isTooFast(spent, limit, gone, days),
    };
}

/** Every budget of one stretch that is not a bill. If you planned nothing for your card, the minimum still has to be paid. */
export function everydayIn(book, pay) {
    const budgets = budgetsFor(book, pay);
    const lines = budgets.filter(b => !b.fixed).map(b => everydayLine(book, b, pay));
    const isMissing = book.card && !budgets.some(b => covers(b, book.card.category)) && askedIn(book, pay).length > 0;
    return isMissing ? [...lines, everydayLine(book, book.card.budget, pay)] : lines;
}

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

const PLAN_AHEAD = 4; // paydays

/** All records of one type: 'budget', 'income' or 'saving'. */
export const recordsOf = (book, type) => type === 'income' ? book.incomes : type === 'saving' ? [book.saving] : book.budgets;

/**
 * The times you can plan something else for: this stretch and the ones you know are coming.
 * For a bill on a fixed day that is every day it still has to go off. The income of this
 * stretch is not in the list, because that is already on your account.
 */
export function timesOf(book, type, record) {
    if (record.only) return [];
    const pays = [book.pay, ...book.coming.slice(0, PLAN_AHEAD - 1)].filter(pay => activeIn(recordsOf(book, type), pay).some(other => other.id === record.id)
        && (type !== 'income' || pay !== book.pay || !book.coming.length));
    if (!(record.fixed && record.dueDay)) return pays.map(pay => ({type, record, pay, due: null, key: pay.start, label: untilOf(book, pay)}));
    const open = billsIn(book, book.pay).filter(bill => bill.budget.id === record.id && !bill.paid).map(bill => ({pay: book.pay, due: bill.due}));
    const later = pays.filter(pay => pay !== book.pay).flatMap(pay => dueDates(record, pay.start, pay.end).map(due => ({pay, due})));
    return [...open, ...later].slice(0, PLAN_AHEAD).map(time => ({type, record, ...time, key: monthOf(time.due), label: shortDay(time.due)}));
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

export const untilOf = (book, pay) => pay !== book.pay ? shortDay(pay.start) + ' to ' + shortDay(addDays(pay.end, -1))
    : pay.known ? 'until ' + shortDay(pay.end) : 'until payday';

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
                    list.push({type, record, pay, due: null, key: pay.start, scope: 'on', label: 'from ' + shortDay(pay.start), starts, stops, regrouped: Boolean(old) && !sameMembers(old, record),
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
    const saving = withWas('saving', book.saving, thisTime(book.saving, pay).amount);
    const moneyIn = sum(incomes, income => income.amount);
    const inBills = sum(bills.filter(bill => !bill.skipped), bill => bill.expected);
    const inBudgets = sum(everyday.filter(line => !line.skipped), line => line.limit);
    return {
        incomes, saving, moneyIn, inBills, inBudgets,
        bills: bills.map(bill => {
            const other = old.bills.find(o => o.budget === bill.budget);
            return {...bill, was: !other ? null : other.skipped ? 0 : other.paid ? other.spent : other.expected};
        }),
        everyday: everyday.map(line => {
            const other = old.everyday.find(o => same(o.budget.category, line.budget.category) && o.byDay === line.byDay);
            return {...line, was: other ? other.skipped ? 0 : other.aDay ?? other.cost : null};
        }),
        left: moneyIn - inBills - inBudgets - saving.amount,
    };
}

/** Everything the Budget page shows about one stretch. */
export function budgetsIn(book, pay) {
    const everyday = everydayIn(book, pay).sort((a, b) => Number(b.byDay) - Number(a.byDay) || b.limit - a.limit);
    const bills = billsIn(book, pay)
        .sort((a, b) => (a.due ?? '') < (b.due ?? '') ? -1 : (a.due ?? '') > (b.due ?? '') ? 1 : b.expected - a.expected);

    const outside = new Map(), isPlanned = plannedIn(book, pay);
    let moneyIn = 0;
    for (const row of book.rows) {
        if (!isIn(pay, row.date) || !book.counts(row)) continue;
        if (!isOut(row)) moneyIn += row.amount;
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

/**
 * Where you stand: the real balance, what still has to be paid from it, and what that
 * leaves you until payday.
 */
export function forecast(book) {
    const fromBank = book.rows.filter(row => !row.typed);
    const statementDate = fromBank[0]?.date ?? null;
    const {start} = book;
    const typed = book.rows.filter(row => row.typed && !isInBalance(row, statementDate) && isSinceStart(row, start));
    const balance = start ? start.amount : closingBalance(fromBank);
    const added = sum(typed, row => row.amount);

    const bills = billsIn(book, book.pay);
    const toPay = bills.filter(bill => !bill.skipped && !bill.paid)
        .sort((a, b) => (a.due ?? '') < (b.due ?? '') ? -1 : 1); // the ones without a day first
    const billsTotal = sum(toPay, bill => bill.left);
    const balanceDate = statementDate ?? start?.date ?? null;
    const toPassOn = balanceDate ? moneyToPassOn(book, balanceDate) : 0;
    const afterBills = balance + added - billsTotal - toPassOn;

    const lines = everydayIn(book, book.pay);
    // Money for a budget already has a job. Calling it free would promise it twice.
    const kept = lines.filter(line => line.left > 0).map(({budget, name, left}) => ({category: budget.category, name, members: membersOf(budget), left}));
    const setAside = sum(kept, item => item.left);
    const free = afterBills - setAside;

    const news = [balanceDate, typed[0]?.date].filter(Boolean).sort().at(-1) ?? null;
    // After a week without news the balance is a week old too, so it has to pay for those
    // days as well. Counting from today would look as if you had more to spend.
    const countedFrom = news === null || news >= book.today ? book.today : addDays(news, 1);
    const daysLeft = Math.max(1, daysBetween(countedFrom, book.pay.end));
    return {
        statementDate, balance, added, typed, bills, toPay, billsTotal, toPassOn, afterBills, kept, setAside, free,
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
        const rows = book.rows.filter(row => same(row.category, name));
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
 * R1,000 or more, such as paying off a card. perMonth leaves out nothing.
 */
export function usualSpending(book) {
    const own = book.rows.filter(row => !row.typed && book.counts(row));
    const nothing = {perDay: null, perMonth: () => null, leftOver: null, pays: []};
    if (!own.length) return nothing;
    const first = own.at(-1).date;
    const last = own[0].date;
    const from = [addDays(last, -89), first].sort().at(-1);
    const days = daysBetween(from, last) + 1;
    if (days < 30) return nothing;

    const recent = own.filter(row => isOut(row) && row.date >= from);
    const everyday = recent.filter(row => cost(row) < ONCE_OFF && !budgetsFor(book, book.pay).some(b => covers(b, row.category)));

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
    // about the days before it.
    const news = book.rows.find(row => !row.typed)?.date ?? '';
    const bought = new Set(book.rows.filter(row => isOut(row) && book.counts(row) && row.category !== 'Bank fees'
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
        if (row.category !== UNSORTED || (row.typed && book.hasStatement)) continue; // yours is soon replaced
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
    const own = book.rows.filter(book.counts);
    const rows = own.filter(row => isIn(pay, row.date));
    const categories = [...totals(rows)].map(([category, spent]) => ({category, spent}))
        .sort((a, b) => b.spent - a.spent || (a.category < b.category ? -1 : 1));
    return {
        categories,
        ...inAndOut(rows),
        saved: savedIn(book, pay),
        leftOut: book.leftOut.map(name => ({name, ...inAndOut(book.rows.filter(row => isIn(pay, row.date) && same(row.category, name)))}))
            .filter(left => left.moneyIn || left.moneyOut),
        history: lookBack(book, pay).map(p => ({pay: p, ...inAndOut(own.filter(row => isIn(p, row.date)))})),
    };
}

/** One category through time: what it came to in every stretch. pay is the one you look at. */
export function historyOf(book, category, income, pay = book.pay) {
    const rows = book.rows.filter(row => same(row.category, category));
    return lookBack(book, pay).map(pay => {
        const {moneyIn, moneyOut} = inAndOut(rows.filter(row => isIn(pay, row.date)));
        return {pay, values: [income ? moneyIn : moneyOut]};
    });
}

/** What went to savings in this stretch, minus what came back. */
export const savedIn = (book, pay) =>
    -sum(book.rows.filter(row => isIn(pay, row.date) && same(row.category, SAVINGS)), row => row.amount);

export const inAndOut = rows => ({
    moneyIn: sum(rows.filter(row => row.amount > 0), row => row.amount),
    moneyOut: sum(rows, cost),
});

function totals(rows) {
    const map = new Map();
    for (const row of rows.filter(isOut)) map.set(row.category, (map.get(row.category) ?? 0) + cost(row));
    return map;
}

// ---------- The goal ----------

export function goalProgress(goal) {
    const remaining = Math.max(0, goal.target - goal.saved);
    return {
        remaining,
        // Rounded down, so you only see 100% when you have really made it.
        percent: goal.target ? Math.min(100, Math.floor(goal.saved * 100 / goal.target)) : 0,
    };
}

/**
 * What you plan to put away on the paydays to come. If they are all the same, that is one amount
 * and steps is empty. Otherwise steps has every payday you know of, and then is for all after it.
 */
export function savingAhead({coming, saving, goal}) {
    const known = coming.map(pay => ({pay, ...thisTime(saving, pay)}));
    return {steps: known.some(step => step.amount !== goal.usually) ? known : [], then: goal.usually};
}

const TOO_FAR = 1200; // paydays

/**
 * The payday you reach your goal, if every payday brings what you planned for it. Null is never,
 * and Infinity is more than a hundred years.
 * @param then something else than your plan for the paydays that are all the same, to try it out
 */
export function goalDate(book, now, then = book.goal.usually) {
    const {steps} = savingAhead(book);
    let left = goalProgress(book.goal).remaining - stillToSave(book, now);
    if (left <= 0) return book.today;
    for (const {pay, amount} of steps) {
        left -= amount;
        if (left <= 0) return pay.start;
    }
    if (then <= 0) return null;
    const more = Math.ceil(left / then); // rounded up: 2.1 paydays of saving means you need 3
    if (more > TOO_FAR) return Infinity;
    const same = steps.length ? [] : book.coming; // the ones you know, and after that one a month
    if (more <= same.length) return same[more - 1].start;
    const last = book.coming.at(-1) ?? book.pay;
    return dayIn(addMonths(monthOf(last.end), more - same.length - 1), Number(last.start.slice(8)));
}

/** What you still plan to put away before payday, but no more than there is money for. */
export function stillToSave(book, now) {
    const planned = Math.max(0, book.goal.monthly - savedIn(book, book.pay));
    return isWaitingForPay(book) ? planned : Math.min(planned, Math.max(0, now.free));
}
