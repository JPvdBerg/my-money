// Your savings: one account or ten. Each has its own balance, payments, plan and interest.
//
// In the code one of them is called a pot. What is in it is what you said, plus everything that
// went in or out since, plus the interest. A payment can touch a pot in three ways:
//
//     category Savings, pot: P     moved between your current account and P
//     account: P                   paid from P, or received in it
//     both                         from one pot to another. account is where it came from
//
// outOf: P is money from P that went over your current account. The move to there is a payment of
// its own, so this one does not change P again.
//
// A pot is money to keep, or money to spend. What you keep stays. What you want to spend is gone on
// the day you said, and every purchase you plan goes off on its own day. So the app can say what
// you will really have on any day, and not only what you will have put away. A purchase without a
// day is only on your list: nobody knows when it goes off, so the app says that it did not.
//
// Interest goes the way South African banks do it: counted every day over what is in the pot, and
// added once a month, on the day your bank does that. The rate is the nominal one, because that is
// what a bank counts with, and it can go up in steps when there is more in it. If you type in what
// you really got, that takes the place of what the app worked out, and it grows again from that day.

import {CARD, payAfter} from './card.js';
import {isIn, isWaitingForPay} from './book.js';
import {addDays, addMonths, dayIn, daysBetween, monthOf} from './dates.js';
import {round, sum} from './money.js';
import {thisTime, usualOn} from './plan.js';
import {same, SAVINGS} from './rules.js';

const TOO_FAR = 1200;     // paydays, so a hundred years
const LATE = 5;           // days: interest that comes this soon after the day it should, is still that one
/** What to put the interest under that you type in yourself. */
export const INTEREST = 'Interest';
/** Interest a year that you pay no tax on, if you are under 65. From SARS. */
export const UNTAXED = 2380000;
/** What you may put in tax-free savings in a tax year, and from which one on. The newest first. */
const TAX_FREE = [['2026-03-01', 4600000], ['2020-03-01', 3600000]];

/** The first pot. It is saved as settings/goal, from the time when there could be only one. */
export const FIRST = 'saving';
export const savedAs = id => id === FIRST ? 'goal' : id;
/** Money went to savings, but you never said what it is for. */
const GUESS = {id: FIRST, order: 0, name: SAVINGS, keep: true, isGuess: true};

export const isSavings = row => same(row.category, SAVINGS);

/** What a payment does to what is in this pot. */
export const changeIn = (pot, row) => (isSavings(row) && row.pot === pot.id ? -row.amount : 0) + (row.account === pot.id ? row.amount : 0);

/** Paid with money from savings: straight from a pot, or over your current account (outOf). */
export const paidFrom = row => isSavings(row) ? null : row.outOf ?? (row.account && row.account !== CARD ? row.account : null);

const isInterest = row => row.amount > 0 && same(row.category, INTEREST);
/** The soonest first. What has no day yet comes after that, in the order you added it. */
const byDate = ({date: a = '9999'}, {date: b = '9999'}) => a < b ? -1 : a > b ? 1 : 0;

// ---------- Interest ----------

/** Since when the rate of this day counts. Nobody knows yet what a fixed account does after its last day. */
const rateSince = ({rates, kind, until}, date) => kind === 'fixed' && until && date >= until ? '' : Object.keys(rates).filter(day => day <= date).sort().at(-1) ?? '';

/** The steps in the rate on this day: from this many cents in it on, it is this rate. The lowest first. */
export const stepsOn = (pot, date) => Object.entries(pot.steps?.[rateSince(pot, date)] ?? {}).map(([from, rate]) => ({from: Number(from), rate})).sort((a, b) => a.from - b.from);

/**
 * The interest in % a year on this day, with this much in it. A higher rate counts for all of it.
 * Without an amount it is the rate that it starts with.
 */
export const rateOn = (pot, date, amount = 0) => stepsOn(pot, date).findLast(step => step.from <= amount)?.rate ?? pot.rates[rateSince(pot, date)] ?? 0;

/** Whether this is what counts on this day: the rate it starts with, and the steps after it. */
export const isRateOn = (pot, date, {rate, higher}) => rate === rateOn(pot, date) && JSON.stringify(higher) === JSON.stringify(stepsOn(pot, date));

/** Whether it earns anything, now or once there is more in it. */
export const earns = (pot, date) => rateOn(pot, date) > 0 || stepsOn(pot, date).length > 0;

/** What this much earns from one day to another. Not rounded, because that is only done when it is added. */
function earned(pot, amount, from, to) {
    let total = 0;
    for (const end of [...[...Object.keys(pot.rates), pot.until].filter(day => day > from && day < to).sort(), to]) {
        total += Math.max(0, amount) * rateOn(pot, from, amount) / 100 * daysBetween(from, end) / 365;
        from = end;
    }
    return total;
}

/** Follows what is in one pot through time. since is the last day it was counted to, and grown the interest that is not added yet. */
class Counter {
    constructor(pot, left, since, grown = 0) {
        Object.assign(this, {pot, left, since, grown});
    }
    change(date, amount) {
        this.grown += earned(this.pot, this.left, this.since, date);
        this.since = date;
        this.left += amount;
    }
    /** On the day of the bank, all of it is added. Unless you typed in what you got: then that is in it already. */
    addInterest(date) {
        this.change(date, 0);
        if (this.pot.told.has(date)) return 0;
        const amount = round(this.grown);
        this.grown = 0;
        this.left += amount;
        return amount;
    }
}

/** The next day that your bank adds the interest, after this one. Day 31 is the last day of a shorter month. */
export const nextInterest = ({interestDay}, after) => [monthOf(after), addMonths(monthOf(after), 1)].map(month => dayIn(month, interestDay)).find(day => day > after);

/** All those days, after one day and before another. */
function interestDays(pot, after, before) {
    const days = [];
    for (let day = nextInterest(pot, after); day < before; day = nextInterest(pot, day)) days.push(day);
    return days;
}

// ---------- What is in them ----------

/** All your pots, also the closed ones. Payments to savings without a pot belong to the first. */
export function savingsPots(book, settings = {}) {
    const records = Object.entries(settings).filter(([id]) => id === 'goal' || id.startsWith('pot'))
        .map(([id, record]) => ({order: 0, ...record, id: id === 'goal' ? FIRST : id})).sort((a, b) => a.order - b.order);
    const moves = book.rows.filter(isSavings);
    if (!records.length && moves.length) records.push({...GUESS, from: moves.at(-1).date});
    const first = records.find(record => record.id === FIRST) ?? records[0];
    for (const row of moves) if (!records.some(record => record.id === row.pot)) row.pot = first.id;
    return records.map(record => withBalance(book, record));
}

/**
 * One pot, with what is worked out about it. It is also a record of the plan, see plan.js: amount is
 * what you put away every payday.
 *
 * before    what you said is in it on the day from. The app follows it since began
 * saved     what is in it now
 * interest  how much of that is interest, and added is the list of what the app worked out itself
 * grown     the interest since the last time, which is not in it yet
 * told      the days on which nothing is added, because you typed in what you got
 * spent     what you bought from it for this goal
 * reached   how far you are: for something you spend, what you already bought counts too
 * monthly   what you plan to put away before the next payday, and usually after everything you planned
 */
function withBalance(book, {name = 'My goal', target = 0, monthly = 0, before = 0, from = book.today, began = from, keep = false, by = null, closed = null,
    kind = 'normal', notice = null, until = null, rates = {}, steps = {}, interestDay = 1, spends = [], ...record}) {
    const pot = {...record, name, target, before, from, began, keep, by, closed, kind, notice, until, rates, steps, interestDay, amount: monthly, category: /savings/i.test(name) ? name : 'Savings for ' + name};
    const rows = book.rows.filter(row => row.date >= from && changeIn(pot, row) !== 0).toReversed(); // the oldest first
    const typedIn = rows.filter(row => row.account === pot.id && isInterest(row));
    pot.told = new Set(typedIn.map(row => nextInterest(pot, addDays(row.date, -LATE))));

    const counter = new Counter(pot, before, from);
    pot.added = [];
    const days = interestDays(pot, from, addDays(book.today, 1));
    const addUntil = date => {
        while (days[0] <= date) {
            const day = days.shift(), amount = counter.addInterest(day);
            if (amount) pot.added.unshift({date: day, amount});
        }
    };
    for (const row of rows) {
        addUntil(row.date);
        counter.change(row.date, changeIn(pot, row));
        if (typedIn.includes(row)) counter.grown = 0; // this was all of it, up to this day
    }
    addUntil(book.today);
    counter.change(book.today, 0);
    pot.saved = Math.max(0, counter.left);
    pot.grown = counter.grown;
    pot.interest = sum([...pot.added, ...typedIn], one => one.amount);

    pot.spent = -sum(book.rows.filter(row => row.amount < 0 && paidFrom(row) === pot.id && row.date >= (record.since ?? began)), row => row.amount);
    pot.reached = keep ? pot.saved : pot.saved + pot.spent;
    // A planned purchase is done once there is a payment for it, however you paid that.
    pot.spends = spends.map(item => ({...item, bought: book.rows.find(row => row.plan === item.id) ?? null})).sort(byDate);
    pot.usually = usualOn(pot, '9999');
    pot.monthly = thisTime(pot, book.pay).amount;
    return pot;
}

export const openPots = book => book.pots.filter(pot => !pot.closed);
/** The ones you can move money to. There is always one, also before you set up any. */
export const potsToPick = book => book.pots.length ? openPots(book) : [{...GUESS, saved: 0, from: ''}];
export const findPot = (book, id) => book.pots.find(pot => pot.id === id) ?? null;
/** Every payment that touched this pot. */
export const paymentsOf = (book, pot) => book.rows.filter(row => row.date >= pot.began && (changeIn(pot, row) !== 0 || paidFrom(row) === pot.id));

/** How far you are with a goal. Rounded down, so you only see 100% when you have really made it. */
export function goalProgress({target, reached}) {
    return {remaining: Math.max(0, target - reached), percent: target ? Math.min(100, Math.floor(reached * 100 / target)) : 0};
}

/** Everything together: what you really have, and how far you are with the ones that have a goal. */
export function savingsTotal(book) {
    const pots = openPots(book), goals = pots.filter(pot => pot.target > 0);
    return {saved: sum(pots, pot => pot.saved), goals, target: sum(goals, pot => pot.target),
        reached: sum(goals, pot => Math.min(pot.target, pot.reached))}; // too much in one does not pay for another
}

// ---------- What you plan to put away ----------

/** What you put away from your current account since this payday. From one pot to another is no saving, also if the bank does it over your account. */
const putAway = (book, pot) => -sum(book.cash.filter(row => row.amount < 0 && !row.outOf && isIn(book.pay, row.date) && isSavings(row) && row.pot === pot.id), row => row.amount);

/** What every pot still gets before payday, if you follow your plan. */
const stillPlanned = book => openPots(book).map(pot => ({pot, left: pot.monthly - putAway(book, pot)})).filter(item => item.left > 0);

/** The same, but no more than there is money for. That is kept aside, see forecast() in engine.js. */
export function keptForSavings(book, money) {
    let rest = Math.max(0, money);
    return stillPlanned(book).map(({pot, left}) => {
        const part = Math.min(left, rest);
        rest -= part;
        return {pot, left: part};
    }).filter(item => item.left > 0);
}

/** What you will still put away before payday. Until your salary is in, we go by your plan. */
export const stillToSave = (book, now) => isWaitingForPay(book) ? stillPlanned(book) : now.savings;

/**
 * What you plan to put in a pot on the paydays to come. If they are all the same, that is one
 * amount and steps is empty. Otherwise steps has every payday you are sure of, and the ones after that up
 * to the last that is different. then is for all after it.
 */
export function savingAhead({coming}, pot) {
    const all = coming.map(pay => ({pay, ...thisTime(pot, pay)})), last = all.findLastIndex(step => step.amount !== pot.usually);
    return {steps: last < 0 ? [] : all.filter(({pay}, i) => i <= last || !pay.guessed), then: pot.usually};
}

// ---------- From here on ----------

/**
 * What happens to your savings from today on, one thing at a time, in the order of the days:
 *
 *     {date, pot, kind, amount, short, left, reached, item}
 *
 * kind is interest, put (what you planned for that payday), buy (a planned purchase) or spend (the
 * rest, on the day you want to have spent it). left is what is in the pot after it. short is what
 * was missing: a pot can't go below zero. What is late happens today.
 *
 * @param until the last day you want to know about
 * @param then  something else than your plan for the paydays that are all the same, to try it out
 * @param every the same for all paydays, also the ones you planned one by one
 */
function* calendar(book, now, {pots = openPots(book), until = '9999', then = null, every = null} = {}) {
    const {today} = book, notBefore = date => date < today ? today : date;
    const all = pots.map(pot => {
        const {steps, then: usually} = savingAhead(book, pot);
        return {
            pot, counter: new Counter(pot, pot.saved, today, pot.grown), used: pot.spent,
            putOn: pay => every ?? steps.find(step => step.pay === pay)?.amount ?? then ?? usually,
            todo: [...pot.spends.filter(item => item.date && !item.bought).map(item => ({kind: 'buy', date: notBefore(item.date), item})),
                ...(pot.by && !pot.keep ? [{kind: 'spend', date: notBefore(pot.by), item: null}] : [])],
        };
    });
    const ORDER = ['interest', 'put', 'buy', 'spend']; // on the same day
    const still = stillToSave(book, now);
    let start = today, putOf = one => still.find(item => item.pot.id === one.pot.id)?.left ?? 0;
    for (let i = 0, next = payAfter(book, book.pay); i <= TOO_FAR && start <= until; i++, next = payAfter(book, next)) {
        const after = addDays(start, start === today ? 0 : -1); // what is added today is in it already
        const happens = all.flatMap(one => [
            {one, kind: 'put', date: start, wanted: putOf(one)},
            ...interestDays(one.pot, after, next.start).map(date => ({one, kind: 'interest', date})),
            ...one.todo.filter(({date}) => date >= start && date < next.start).map(what => ({one, ...what})),
        ]).filter(({date}) => date <= until).sort((a, b) => byDate(a, b) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
        for (const {one, kind, date, item = null, wanted = 0} of happens) {
            const {counter, pot} = one, event = {date, pot, kind, amount: 0, short: 0, item};
            if (kind === 'interest') event.amount = counter.addInterest(date);
            else if (kind === 'put') counter.change(date, event.amount = wanted);
            else {
                const asked = item ? item.amount : pot.target ? Math.max(0, pot.target - one.used) : counter.left;
                event.amount = Math.min(counter.left, asked);
                event.short = asked - event.amount;
                counter.change(date, -event.amount);
                one.used += event.amount;
            }
            if (event.amount || event.short) yield {...event, left: counter.left, reached: pot.keep ? counter.left : counter.left + one.used};
        }
        const pay = next;
        start = pay.start;
        putOf = one => one.putOn(pay);
    }
}

/**
 * The day you reach a goal, if every payday brings what you planned for it. Null is never, and
 * Infinity is more than a hundred years.
 */
export function goalDate(book, now, pot, then = pot.usually) {
    if (pot.reached >= pot.target) return book.today;
    for (const {date, reached} of calendar(book, now, {pots: [pot], then})) if (reached >= pot.target) return date;
    return then > 0 || earns(pot, book.today) ? Infinity : null;
}

/** What happens to your savings is one of three things: put, interest or spent. */
const partOf = kind => kind === 'buy' || kind === 'spend' ? 'spent' : kind;

/** What you will have on this day, in every pot and together, and what happens until then. */
export function savedOn(book, now, date, pots = openPots(book)) {
    const list = pots.map(pot => ({pot, put: 0, interest: 0, spent: 0, short: 0, left: pot.saved}));
    for (const {pot, kind, amount, short, left} of calendar(book, now, {pots, until: date})) {
        const one = list.find(other => other.pot === pot);
        one[partOf(kind)] += amount;
        one.short += short;
        one.left = left;
    }
    const all = name => sum(list, one => one[name]);
    return {pots: list, put: all('put'), interest: all('interest'), spent: all('spent'), short: all('short'), left: all('left')};
}

/**
 * The same as a line for a chart: what you have together now, and after every day that something
 * happens, with how much you put away, earned and spent from now until then.
 */
export function savingsLine(book, now, until, pots = openPots(book)) {
    const left = new Map(pots.map(pot => [pot, pot.saved])), so = {put: 0, interest: 0, spent: 0};
    const points = [{date: book.today, total: sum(pots, pot => pot.saved), ...so}];
    for (const event of calendar(book, now, {pots, until})) {
        left.set(event.pot, event.left);
        so[partOf(event.kind)] += event.amount;
        const point = {date: event.date, total: sum([...left.values()]), ...so};
        if (points.length > 1 && points.at(-1).date === event.date) points.pop();
        points.push(point);
    }
    return points;
}

/** The first day that there is this much in a pot. Null if your plan never gets there. */
export function enoughOn(book, now, pot, amount) {
    if (pot.saved >= amount) return book.today;
    for (const {date, left} of calendar(book, now, {pots: [pot]})) if (left >= amount) return date;
    return null;
}

/** What a pot can't pay for: the first planned purchase, or the last day, that comes too early. Or null. */
export function firstShort(book, now, pot) {
    const last = [pot.by, ...pot.spends.map(item => item.date)].filter(Boolean).sort().at(-1);
    for (const event of calendar(book, now, {pots: [pot], until: last > book.today ? last : book.today})) if (event.short > 0) return event;
    return null;
}

/**
 * What you have to put away at every payday to have it all by the day you want to spend it: the same
 * amount each time, in whole rands. 0 if you have enough, and null if there is no payday before it.
 */
export function neededFor(book, now, pot) {
    if (!pot.by || !pot.target) return null;
    const isEnough = every => {
        let reached = pot.reached;
        for (const event of calendar(book, now, {pots: [pot], until: pot.by, every})) reached = event.reached;
        return reached >= pot.target;
    };
    if (isEnough(0)) return 0;
    if (payAfter(book, book.pay).start > pot.by) return null;
    let [low, high] = [0, Math.ceil(pot.target / 100)]; // in rands: too little, and enough
    while (high - low > 1) {
        const middle = Math.floor((low + high) / 2);
        if (isEnough(middle * 100)) high = middle;
        else low = middle;
    }
    return high * 100;
}

// ---------- What you will buy ----------

/** What you put together on your list, such as everything for the garden. Only the names. */
export const groupsOf = pot => [...new Set(pot.spends.map(item => item.group).filter(Boolean))];

/** What you did not buy yet, what that costs, and what it leaves of your goal. That is null if there is no goal to spend. */
export function stillToBuy(pot) {
    const items = pot.spends.filter(item => !item.bought), cost = sum(items, item => item.amount);
    return {items, cost, leaves: pot.target > 0 && !pot.keep ? pot.target - pot.spent - cost : null};
}

/** What is on your lists without a day. If a pot has a last day, then it goes off on that one, with the rest. */
export const withoutDay = pots => pots.filter(pot => !pot.by || pot.keep).flatMap(pot => pot.spends.filter(item => !item.date && !item.bought));

// ---------- The rules of your bank, and of SARS ----------

/** With a notice account you say it this long before you need the money. Null for the others. */
export const askBy = (pot, date) => pot.kind === 'notice' && pot.notice ? addDays(date, -pot.notice) : null;

/** Money in a fixed account that you want before it is free. */
export const isTooEarly = (pot, date) => pot.kind === 'fixed' && Boolean(pot.until) && date < pot.until;

/** What you will take out of a pot, soonest first: every planned purchase with a day, and the rest on the last day. */
export const takenOut = pot => [...pot.spends.filter(item => item.date && !item.bought), ...(pot.by && !pot.keep ? [{id: 'rest', text: pot.name, amount: null, date: pot.by, asked: pot.asked}] : [])].sort(byDate);

/** Notice you have to give within some days, or should have given. The soonest first. */
export const noticesDue = (book, days) => openPots(book).flatMap(pot => takenOut(pot).filter(item => !item.asked && item.date > book.today)
    .map(item => ({pot, item, date: askBy(pot, item.date)}))).filter(({date}) => date && date <= addDays(book.today, days)).sort(byDate);

/** A tax year starts on 1 March. */
export const taxYearOf = date => (date.slice(5) >= '03-01' ? date.slice(0, 4) : Number(date.slice(0, 4)) - 1) + '-03-01';
const yearAfter = year => Number(year.slice(0, 4)) + 1 + '-03-01';

/**
 * What you put in tax-free savings in one tax year. Interest does not count, taking money out gives
 * no room back, and from one tax-free pot to another it is no new money.
 */
export const putInSince = (book, pot, year) => (pot.putIn?.year === year ? pot.putIn.amount : 0)
    + sum(book.rows.filter(row => row.date >= pot.began && taxYearOf(row.date) === year && !isInterest(row)
        && !(isSavings(row) && book.pots.some(other => other.kind === 'tax-free' && other.id === row.account))), row => Math.max(0, changeIn(pot, row)));

/** What you may put in tax-free savings in this tax year. */
export const taxFreeRoom = year => (TAX_FREE.find(([from]) => from <= year) ?? TAX_FREE.at(-1))[1];

/** All your tax-free savings this tax year and the next: what you put in, what your plan still adds, and what SARS allows. */
export function taxFreeYears(book, now) {
    const pots = book.pots.filter(pot => pot.kind === 'tax-free'), first = taxYearOf(book.today), second = yearAfter(first);
    const puts = [...calendar(book, now, {pots: pots.filter(pot => !pot.closed), until: addDays(yearAfter(second), -1)})].filter(event => event.kind === 'put');
    return [first, second].map(year => {
        const used = sum(pots, pot => putInSince(book, pot, year)), planned = sum(puts.filter(({date}) => taxYearOf(date) === year), event => event.amount);
        const limit = taxFreeRoom(year);
        return {year, used, planned, limit, over: Math.max(0, used + planned - limit)};
    });
}

/** The first tax year until this day in which you earn more interest than is free of tax. Or null. */
export function taxedInterest(book, now, until) {
    const pots = book.pots.filter(pot => pot.kind !== 'tax-free'), years = new Map();
    const count = ({date, amount}) => years.set(taxYearOf(date), (years.get(taxYearOf(date)) ?? 0) + amount);
    pots.forEach(pot => pot.added.forEach(count));
    book.rows.filter(row => isInterest(row) && pots.some(pot => pot.id === row.account)).forEach(count);
    for (const event of calendar(book, now, {pots: pots.filter(pot => !pot.closed), until})) if (event.kind === 'interest') count(event);
    const found = [...years].filter(([year, amount]) => year >= taxYearOf(book.today) && amount > UNTAXED).sort()[0];
    return found ? {year: found[0], amount: found[1]} : null;
}
