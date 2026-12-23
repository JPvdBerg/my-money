// How the app talks. Three rules:
//
//   - It only says what is true. No cheering for days it knows nothing about.
//   - Good news may have a bit of character. Bad news is always plain.
//   - The rarer the moment, the more it may say. You add a payment every day, so that gets
//     two words. A new payday or a quarter of your goal gets a sentence.

import {whole, centsPart} from './money.js';
import {addDays, day, daysBetween} from './dates.js';
import {forecast, goalProgress, noSpendDays} from './engine.js';
import {daysIn, isWaitingForPay} from './book.js';
import {same, SAVINGS} from './rules.js';
import {warnings} from './warnings.js';

const OLD_STATEMENT = 7; // days
const SPECIAL = {
    '01-01': 'Happy new year.',
    '09-24': 'Heritage Day. The braai is worth it.',
    '12-25': 'Christmas Day. Money can wait.',
};

/** R25, or R24.99 if there are cents */
const exact = cents => whole(cents) + (cents % 100 ? centsPart(cents) : '');

/** One thing worth knowing today, for the top of Home. Most days there is nothing to say. */
export function remark(book, now) {
    const {pay, today} = book;
    const special = SPECIAL[today.slice(5)];
    if (special) return special;
    if (isWaitingForPay(book)) return '';
    const tomorrow = addDays(today, 1);
    if (pay.start === today) return 'A fresh start.';
    if (pay.known && pay.end === tomorrow) return 'One more sleep to payday.';
    for (const [date, word] of [[today, 'today'], [tomorrow, 'tomorrow']]) {
        const bill = now.toPay.find(other => other.due === date);
        if (bill) return `${bill.budget.category} goes off ${word}.`;
    }
    const age = now.statementDate ? daysBetween(now.statementDate, today) : 0;
    if (age >= OLD_STATEMENT) return `Your statement is ${age} days old.`;
    const calm = calmDays(book, now);
    if (calm > 1) return `${calm} days in a row without spending.`;
    if (calm === 1) return 'Nothing spent yesterday.';
    if (daysBetween(pay.start, today) === Math.floor(daysIn(pay) / 2)) return 'Halfway to payday.';
    return '';
}

/** How many days in a row, up to yesterday, you spent nothing. */
function calmDays(book, now) {
    const days = new Set(noSpendDays(book)); // knows which days we can say this about
    let count = 0;
    while (days.has(addDays(book.today, -1 - count))) count++;
    return count;
}

const QUARTERS = [[100, name => `You made it. ${name} is yours.`], [75, name => `Three quarters of the way to ${name}.`],
    [50, name => `Halfway to ${name}.`], [25, name => `A quarter of the way to ${name}.`]];

/**
 * What you hear after adding a payment.
 * @param before the book without it, after: the book with it
 * @param how    'new', 'changed', 'bill' or 'payday'
 * @returns {text, big} big is for the rare moments, see feel.js
 */
export function afterEntry(before, after, row, how) {
    const amount = exact(Math.abs(row.amount));
    if (how === 'payday') return {text: `Payday! A fresh start, until ${day(after.pay.end, after.today)}.`, big: true};
    if (how === 'changed') return {text: `Changed: ${row.text}, ${amount}.`};
    // The best moment to hear that you spend too much is right after spending it. No "got it" here.
    const short = -forecast(after).afterBills;
    if (short > 0 && short > -forecast(before).afterBills) {
        return {text: `${row.text}, ${amount}. You are now ${whole(short)} short for the bills before payday.`};
    }
    if (same(row.category, SAVINGS)) {
        const {name, target} = after.goal;
        if (row.amount > 0) return {text: `${amount} taken from ${name}.`};
        const [was, is] = [before, after].map(book => goalProgress(book.goal).percent);
        const reached = target && QUARTERS.find(([percent]) => was < percent && is >= percent);
        return reached ? {text: reached[1](name), big: true} : {text: `${amount} closer to ${name}.`};
    }
    if (row.amount > 0) return {text: `Got it. ${row.text || 'Money in'}, ${amount}.`};

    const warning = warnings(after).find(w => same(w.category, row.category));
    if (warning) return {text: `${row.text}, ${amount}. ${warning.title}`};
    if (how === 'bill') {
        const open = forecast(after).toPay;
        const rest = open.find(bill => same(bill.budget.category, row.category) && bill.spent > 0);
        if (rest) return {text: `${row.text}, ${amount}. ${exact(rest.left)} is still open.`};
        return open.length ? {text: `${row.text} is paid.`} : {text: `${row.text} is paid. That was the last one before payday.`, big: true};
    }
    return {text: `Got it. ${row.text}, ${amount}.`};
}
