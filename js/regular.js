// What goes off every month by itself: a subscription, an insurance, the gym. You signed up for it
// once and stopped seeing it. The bank writes the same words every time, so the app can find it.

import {addMonths, dayIn, daysBetween, monthOf} from './dates.js';
import {sum} from './money.js';
import {normalise, same, shortName, suggestKeyword, UNSORTED} from './rules.js';
import {budgetsFor, covers, plannedLater} from './plan.js';
import {CARD} from './card.js';

const ENOUGH = 3;             // times in a row before it is no accident
const MONTH = [24, 38];       // days between two of them: months differ, and so do weekends
const ABOUT_AS_MUCH = 0.25;   // a price can go up, but not by more than this
const THE_SAME = 0.05;        // a smaller difference is only the exchange rate
const FEE = '#INT PYMT FEE-'; // what FNB takes when you pay in another country, on a line of its own
const FEE_WITHIN = 4;         // days

/**
 * Everything that goes off every month, the most expensive first. Each one is
 *
 *     words, name    what the bank writes, and how you read it
 *     rows           the payments, the newest first
 *     price, fee     what it cost the last time, and what the bank took for it. cost is both
 *     up             how much more that is than the time before
 *     day, next      the day of the month, and when it goes off again
 *     budget         the budget or bill that has the money for it, or nothing
 *
 * If you stopped with it in your plan, it only comes back once it goes off again.
 */
export function regularIn(book) {
    const news = book.rows.find(row => !row.typed)?.date ?? book.today;
    const out = book.rows.filter(row => row.amount < 0 && book.counts(row) && (!row.typed || row.account === CARD));
    const fees = out.filter(isFee);
    return [...Map.groupBy(out.filter(row => !isFee(row)), row => suggestKeyword(row.text))]
        .map(([words, rows]) => ({words, rows: inARow(rows)}))
        .filter(({rows}) => rows.length >= ENOUGH && isSteady(rows) && daysBetween(rows[0].date, news) <= MONTH[1] && !isStopped(book, rows[0]))
        .map(({words, rows}) => ({words, rows, ...whatItIs(book, words, rows, fees)}))
        .sort((a, b) => b.cost - a.cost);
}

/** Those that are not a bill yet. Your bills have their own page. */
export const besidesBills = book => regularIn(book).filter(one => !one.budget?.fixed);
export const notPlanned = book => regularIn(book).filter(one => !one.budget);

/** From the newest one back, for as long as they are a month apart and cost about the same. */
function inARow(rows) {
    const end = rows.findIndex((row, i) => i > 0 && !isMonthBefore(row, rows[i - 1]));
    return end < 0 ? rows : rows.slice(0, end);
}
function isMonthBefore(row, next) {
    const days = daysBetween(row.date, next.date);
    return days >= MONTH[0] && days <= MONTH[1] && isNear(row, next, ABOUT_AS_MUCH);
}
const isNear = (row, next, margin) => Math.abs(row.amount - next.amount) <= Math.abs(next.amount) * margin;

/** A price changes now and then. If it does every time, you only happen to buy something there once a month. */
const isSteady = rows => rows.slice(1, ENOUGH).some((row, i) => isNear(row, rows[i], THE_SAME));

const isStopped = (book, {category, date}) => book.budgets.some(budget => covers(budget, category) && budget.ends && budget.ends <= book.pay.start && date < budget.ends)
    && !budgetsFor(book, book.pay).some(budget => covers(budget, category));

function whatItIs(book, words, rows, fees) {
    const [newest, before] = rows, {category} = newest;
    const price = -newest.amount;
    const fee = sum(fees.filter(row => words.startsWith(paidTo(row)) && Math.abs(daysBetween(row.date, newest.date)) <= FEE_WITHIN).slice(0, 1), row => -row.amount);
    const day = usualDay(rows);
    return {name: shortName(newest.text), category, price, fee, cost: price + fee, up: isNear(before, newest, THE_SAME) ? 0 : Math.max(0, price + before.amount), day, next: dayIn(addMonths(monthOf(newest.date), 1), day),
        budget: budgetsFor(book, book.pay).find(budget => covers(budget, category)) ?? plannedLater(book.budgets, category, book.pay)};
}

const isFee = row => normalise(row.text).startsWith(FEE);
/** The bank cuts the name of the shop short here, so it is only the start of it. */
const paidTo = row => suggestKeyword(row.text).slice(FEE.length).trim();

/** The day it goes off most often. A weekend moves it, so one time says little. */
function usualDay(rows) {
    const days = rows.map(row => Number(row.date.slice(8))), times = day => days.filter(other => other === day).length;
    return days.reduce((best, day) => times(day) > times(best) ? day : best);
}

/** What to call the bill: the category, if there is nothing else in it. Or else the name of the shop. */
export function nameForBill(book, {words, name, category}) {
    const isOnlyThis = book.parts.every(row => row.amount > 0 || !same(row.category, category) || suggestKeyword(row.text) === words);
    return isOnlyThis && category !== UNSORTED ? category : name;
}
