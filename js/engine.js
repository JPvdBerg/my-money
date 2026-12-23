// The sums behind the pages. Nothing here touches the screen or the saved data: every
// function takes the book (see book.js) and gives back an answer, which makes it easy to test.

import {addDays, addMonths, daysBetween, monthOf} from './dates.js';
import {perDay, round, roundRand, sum} from './money.js';
import {same, SAVINGS, suggestKeyword, UNSORTED} from './rules.js';
import {dayIn, daysIn, isIn} from './book.js';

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
 * The bills that belong to one stretch between paydays. A bill on a fixed day can fall in it
 * twice when the stretch is long. A bill without a day is expected once, right after payday.
 */
export function billsIn(book, pay) {
    const bills = [];
    for (const budget of book.budgets.filter(b => b.fixed)) {
        const payments = book.rows.filter(row => isOut(row) && same(row.category, budget.category));
        const dates = budget.dueDay ? dueDates(budget, pay.start, pay.end) : [null];
        // One that should have gone off just before payday may still be on its way.
        if (budget.dueDay && pay === book.pay && payments.length) {
            dates.unshift(...dueDates(budget, addDays(pay.start, -7), pay.start)
                .filter(due => !isPaid(budget, sum(paymentsFor(book, budget, payments, due, pay), cost))));
        }
        for (const due of dates) {
            const paidRows = paymentsFor(book, budget, payments, due, pay);
            const spent = sum(paidRows, cost);
            const before = lastTime(book, budget, payments, due, pay);
            // Go by last time only if it is near the budget: a double or a half payment
            // would otherwise throw the prediction off.
            const byLastTime = Math.abs(before - budget.amount) <= budget.amount * CLOSE_ENOUGH;
            const expected = byLastTime ? before : budget.amount;
            bills.push({
                budget, due, spent, expected,
                key: monthOf(due ?? pay.start), // what "leave it out" remembers
                skipped: isSkipped(budget, due ?? pay.start),
                paid: isPaid(budget, spent),
                paidOn: paidRows[0]?.date ?? null,
                left: Math.max(0, expected - spent),
            });
        }
    }
    return bills;
}

const isPaid = (budget, spent) => spent >= budget.amount * PAID_FROM;
export const isSkipped = (budget, date) => (budget.skipped ?? []).includes(monthOf(date));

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

/** What this bill cost the last time, or the time before that. 0 if we don't know. */
function lastTime(book, budget, payments, due, pay) {
    for (const back of [1, 2]) {
        let rows = [];
        if (due) {
            rows = paymentsFor(book, budget, payments, dayIn(addMonths(monthOf(due), -back), budget.dueDay), pay);
        } else {
            const earlier = book.pays[book.pays.indexOf(pay) - back];
            if (earlier) rows = payments.filter(row => isIn(earlier, row.date));
        }
        if (rows.length) return sum(rows, cost);
    }
    return 0;
}

// ---------- Everyday budgets ----------

/** The amount you gave a budget for one stretch only, or null. It is kept by its first day. */
export const onceIn = (budget, pay) => Object.entries(budget.once ?? {}).find(([date]) => isIn(pay, date))?.[1] ?? null;

/**
 * One everyday budget in one stretch. A budget with a daily amount is that amount times the
 * days. It normally starts on payday, but you can let it start later once (startsOn).
 */
export function everydayLine(book, budget, pay) {
    const byDay = Boolean(budget.perDay);
    const later = byDay && budget.startsOn && isIn(pay, budget.startsOn);
    const from = later ? budget.startsOn : pay.start;
    const days = daysBetween(from, pay.end);
    const limit = byDay ? budget.perDay * days : onceIn(budget, pay) ?? budget.amount;

    const all = book.rows.filter(row => isOut(row) && book.counts(row) && isIn(pay, row.date) && same(row.category, budget.category));
    const rows = all.filter(row => row.date >= from);
    const isSmall = row => !byDay && budget.ignoreUnder && cost(row) < budget.ignoreUnder;
    const spent = sum(rows.filter(row => !isSmall(row)), cost);
    const skipped = isSkipped(budget, pay.start);
    const current = pay === book.pay;
    const gone = Math.max(0, Math.min(days, daysBetween(from, book.today) + 1));
    return {
        budget, byDay, from, days, limit, rows, spent, skipped,
        begun: from <= book.today,
        earlier: sum(all, cost) - sum(rows, cost),
        small: rows.filter(isSmall),
        left: skipped ? 0 : Math.max(0, limit - spent),
        over: skipped ? 0 : Math.max(0, spent - limit),
        percent: Math.min(100, Math.floor(spent * 100 / limit)),
        timePercent: Math.floor(gone * 100 / days),
        tooFast: !skipped && current && gone > 0 && isTooFast(spent, limit, gone, days),
    };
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
        list.push({date, spent: thatDay, soFar: thatDay === null ? null : spent, plan: line.budget.perDay * (i + 1)});
    }
    const counted = list.filter(day => day.spent !== null).length;
    const daysLeft = line.days - counted;
    const remaining = Math.max(0, line.limit - spent);
    return {
        line, list, counted, daysLeft, spent, remaining,
        countedTo: counted ? list[counted - 1].date : null,
        planSoFar: line.budget.perDay * counted,
        ahead: line.budget.perDay * counted - spent, // below zero: you spent more than planned
        fromHere: daysLeft ? perDay(remaining, daysLeft) : 0,
    };
}

/** Everything the Budget page shows about one stretch. */
export function budgetsIn(book, pay) {
    const everyday = book.budgets.filter(b => !b.fixed).map(b => everydayLine(book, b, pay))
        .sort((a, b) => Number(b.byDay) - Number(a.byDay) || b.limit - a.limit);
    const bills = billsIn(book, pay)
        .sort((a, b) => (a.due ?? '') < (b.due ?? '') ? -1 : (a.due ?? '') > (b.due ?? '') ? 1 : b.expected - a.expected);

    const outside = new Map();
    let moneyIn = 0;
    for (const row of book.rows) {
        if (!isIn(pay, row.date) || !book.counts(row)) continue;
        if (!isOut(row)) moneyIn += row.amount;
        else if (!book.budgets.some(b => same(b.category, row.category))) {
            outside.set(row.category, (outside.get(row.category) ?? 0) + cost(row));
        }
    }
    const unbudgeted = [...outside].map(([category, spent]) => ({category, spent})).sort((a, b) => b.spent - a.spent);
    const planned = sum(everyday.filter(line => !line.skipped), line => line.limit)
        + sum(bills.filter(bill => !bill.skipped), bill => Math.max(bill.expected, bill.spent));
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

/**
 * Where you stand: the real balance, what still has to be paid from it, and what that
 * leaves you until payday.
 */
export function forecast(book) {
    const fromBank = book.rows.filter(row => !row.typed);
    const statementDate = fromBank[0]?.date ?? null;
    const typed = book.rows.filter(row => row.typed && !isInBalance(row, statementDate));
    const balance = closingBalance(fromBank);
    const added = sum(typed, row => row.amount);

    const bills = billsIn(book, book.pay);
    const toPay = bills.filter(bill => !bill.skipped && !bill.paid)
        .sort((a, b) => (a.due ?? '') < (b.due ?? '') ? -1 : 1); // the ones without a day first
    const billsTotal = sum(toPay, bill => bill.left);
    const toPassOn = statementDate ? moneyToPassOn(book, statementDate) : 0;
    const afterBills = balance + added - billsTotal - toPassOn;

    const lines = book.budgets.filter(b => !b.fixed).map(b => everydayLine(book, b, book.pay));
    // Money for a budget already has a job. Calling it free would promise it twice.
    const kept = lines.filter(line => line.left > 0).map(line => ({category: line.budget.category, left: line.left}));
    const setAside = sum(kept, item => item.left);
    const free = afterBills - setAside;

    const news = [statementDate, typed[0]?.date].filter(Boolean).sort().at(-1) ?? null;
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
function moneyToPassOn(book, statementDate) {
    return sum(book.leftOut, name => {
        const rows = book.rows.filter(row => same(row.category, name));
        if (!rows.some(isOut) || !rows.some(row => row.amount > 0)) return 0;
        return rows.filter(row => row.date >= addDays(statementDate, -DAYS_TO_PASS_ON))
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
    const everyday = recent.filter(row => cost(row) < ONCE_OFF && !book.budgets.some(b => same(b.category, row.category)));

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
        && !book.budgets.some(b => b.fixed && same(b.category, row.category))).map(row => row.date));
    const days = [];
    // Today is not over.
    for (let date = pay.start; date < pay.end && date < book.today && date <= news; date = addDays(date, 1)) {
        if (!bought.has(date)) days.push(date);
    }
    return days;
}

// ---------- The days between two paydays ----------

/** Every day from payday up to and including the next one, for the ruler on Home. */
export function daysUntilPay(book, now) {
    const {pay, today} = book;
    // A late bill sits at today, because that is when it can still go off.
    const due = new Set(now.toPay.filter(bill => bill.due).map(bill => bill.due < today ? today : bill.due));
    return Array.from({length: daysIn(pay) + 1}, (_, i) => {
        const date = addDays(pay.start, i);
        return {date, when: date < today ? 'past' : date === today ? 'today' : 'coming', due: due.has(date), payday: date === pay.start || date === pay.end};
    });
}

// ---------- To sort ----------

/** Payments without a category that look alike, so you decide once instead of eight times. */
export function unsorted(book) {
    const groups = new Map();
    for (const row of book.rows) {
        if (row.category !== UNSORTED || row.typed) continue; // yours is soon replaced
        const words = suggestKeyword(row.text);
        if (!groups.has(words)) groups.set(words, []);
        groups.get(words).push(row);
    }
    return [...groups.values()]
        .map(rows => ({newest: rows[0], count: rows.length, total: sum(rows, row => Math.abs(row.amount))}))
        .sort((a, b) => b.total - a.total);
}

// ---------- Looking back ----------

const STRETCHES = 8; // how many paydays the charts look back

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
        history: book.pays.slice(-STRETCHES).map(p => ({pay: p, ...inAndOut(own.filter(row => isIn(p, row.date)))})),
    };
}

/** One category through time: what it came to in every stretch. */
export function historyOf(book, category, income) {
    const rows = book.rows.filter(row => same(row.category, category));
    return book.pays.slice(-STRETCHES).map(pay => {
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
        // Rounded up: 2.1 months of saving means you need 3. Null is never, at this rate.
        months: remaining === 0 ? 0 : goal.monthly > 0 ? Math.ceil(remaining / goal.monthly) : null,
        perDay: round(goal.monthly * 12 / 365 / 100) * 100,
    };
}
