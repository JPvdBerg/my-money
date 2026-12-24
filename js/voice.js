// How the app talks. Three rules:
//
//   - It only says what is true. No cheering for days it knows nothing about.
//   - Good news may have a bit of character. Bad news is always plain.
//   - The rarer the moment, the more it may say. You add a payment every day, so that gets
//     two words. A new payday or a quarter of your goal gets a sentence.

import {about, whole, centsPart, shortBy} from './money.js';
import {addDays, day, daysBetween} from './dates.js';
import {forecast, goingOff, noSpendDays} from './engine.js';
import {daysIn, isWaitingForPay} from './book.js';
import {CARD} from './card.js';
import {findPot, goalProgress, INTEREST, isSavings, paidFrom} from './savings.js';
import {same} from './rules.js';
import {keptFor, warnings} from './warnings.js';

const OLD_STATEMENT = 7; // days
const SPECIAL = {
    '01-01': 'Happy new year.',
    '09-24': 'Heritage Day. The braai is worth it.',
    '12-25': 'Christmas Day. Money can wait.',
};

/** R25, or R24.99 if there are cents */
const exact = cents => whole(cents) + (cents % 100 ? centsPart(cents) : '');

/** "Your statement is 14 days old.", or nothing while it is new enough. */
export function oldStatement({today}, {statementDate}) {
    const age = statementDate ? daysBetween(statementDate, today) : 0;
    return age >= OLD_STATEMENT ? `Your statement is ${age} days old.` : '';
}

/** One thing worth knowing today, for the last line of Home. Most days there is nothing to say. */
export function remark(book, now) {
    const {pay, today} = book;
    const tomorrow = addDays(today, 1);
    // What you may have to do something about goes first, also on Christmas Day.
    const old = oldStatement(book, now);
    if (old && pay.start === today) return old;
    for (const [date, word] of [[today, 'today'], [tomorrow, 'tomorrow']]) {
        const bill = goingOff(book, now, date).find(other => other.due === date); // what is late is said elsewhere
        if (bill) return `${bill.name} goes off ${word}.`;
    }
    if (old) return old;
    if (SPECIAL[today.slice(5)]) return SPECIAL[today.slice(5)];
    if (isWaitingForPay(book)) return '';
    if (pay.start === today) return 'A fresh start.';
    if (pay.known && pay.end === tomorrow) return 'One more sleep to payday.';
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
    const [was, is] = [forecast(before), forecast(after)];
    if (is.afterBills < 0 && is.afterBills < was.afterBills) {
        return {text: `${row.text}, ${amount}. You are now ${shortBy(is.afterBills)} short for the bills before payday.`};
    }
    if (is.free < 0 && is.free < was.free) { // it comes out of money that already had a job
        return {text: `${row.text}, ${amount}. You are now ${shortBy(is.free)} short for ${keptFor(is)}.`};
    }
    if (isSavings(row)) return afterMoving(before, after, row, amount);
    if (after.card?.owed < before.card?.owed && row.amount < 0) {
        return after.card.owed ? {text: `${amount} off your card. ${about(after.card.owed)} to go.`} : {text: 'Your card is paid off. That is what vasbyt means.', big: true};
    }
    const from = findPot(after, paidFrom(row));
    if (row.amount > 0) return {text: from ? `Got it. ${amount} ${same(row.category, INTEREST) ? 'interest ' : ''}for ${from.name}.` : `Got it. ${row.text || 'Money in'}, ${amount}.`};

    const warning = warnings(after).find(w => same(w.category, row.category));
    if (warning) return {text: `${row.text}, ${amount}. ${warning.title}`};
    if (how === 'bill') {
        const open = is.toPay;
        const rest = open.find(bill => same(bill.budget.category, row.category) && bill.spent > 0);
        if (rest) return {text: `${row.text}, ${amount}. ${exact(rest.left)} is still open.`};
        return open.length ? {text: `${row.text} is paid.`} : {text: `${row.text} is paid. That was the last one before payday.`, big: true};
    }
    return {text: `Got it. ${row.text}, ${amount}${row.account === CARD ? ' on your card' : from ? ' from ' + from.name : ''}.`};
}

/** You put money away, took it back, or moved it from one of your savings to another. */
function afterMoving(before, after, row, amount) {
    const pot = findPot(after, row.pot), {name, target} = pot;
    if (row.amount > 0) return {text: `${amount} taken from ${name}.`};
    const was = findPot(before, row.pot), [from, to] = [was, pot].map(one => one ? goalProgress(one).percent : 0);
    const reached = target && QUARTERS.find(([percent]) => from < percent && to >= percent);
    if (reached) return {text: reached[1](name), big: true};
    if (row.account) return {text: `${amount} moved from ${findPot(after, row.account).name} to ${name}.`};
    return {text: target ? `${amount} closer to ${name}.` : `${amount} put away. ${whole(pot.saved)} in ${name} now.`};
}
