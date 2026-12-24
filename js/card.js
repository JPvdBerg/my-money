// Your credit card: how the repayments you plan bring down what you owe.
//
// You say what you owe and what your limit is. From then on every repayment takes something off,
// see creditCard() in book.js. What comes after today is worked out here, the way FNB does it:
//
//   - Interest is counted every day over what you owe, and added once a month.
//   - Every month FNB asks at least 5% of what you owe, rounded up to a whole rand.
//
// What you will still buy with the card is not in here, because nobody knows that yet.

import {addMonths, daysBetween, monthOf} from './dates.js';
import {round, sum} from './money.js';
import {same} from './rules.js';
import {dayIn, daysIn} from './book.js';
import {budgetsFor, isShared} from './plan.js';
import {billsIn, everydayLine} from './engine.js';

export const USUAL_RATE = 21.25; // % a year: the most a bank may ask since November 2026
const LEAST = 0.05;              // the part FNB asks for every month
const MONTH = 28;                // days between two paydays that already count as a month
const SMALL = 5000;              // R50: a rest like that you pay all at once
const TOO_FAR = 600;             // paydays, so 50 years

/** What it costs to owe this much for some days. */
export const interestOver = ({rate}, owed, days) => round(owed * rate / 100 * days / 365);

/** The least FNB asks. If you are paid every week, that is a part of it each time. */
export const leastOf = (owed, days = MONTH) => owed <= SMALL ? owed : Math.ceil(owed * LEAST * Math.min(1, days / MONTH) / 100) * 100;

/** The budget or the bill in your plan that your repayments go under, if there is one. */
export const budgetOfCard = (book, pay) => budgetsFor(book, pay).find(budget => same(budget.category, book.card.category) && !isShared(budget));

/** What you still plan to pay off in this stretch. 0 if there is no plan, or you left it out. */
export function plannedOff(book, pay) {
    const budget = budgetOfCard(book, pay);
    if (!budget) return 0;
    if (!budget.fixed) return everydayLine(book, budget, pay).left;
    return sum(billsIn(book, pay).filter(bill => bill.budget.id === budget.id && !bill.skipped && !bill.paid), bill => bill.left);
}

/** The payday after this one. After the last one you filled in we count on one every month. */
const payAfter = (book, pay) => book.coming.find(other => other.start > pay.start)
    ?? {start: pay.end, end: dayIn(addMonths(monthOf(pay.end), 1), Number(pay.start.slice(8)))};

/**
 * What happens to your card at every payday from here, until it is paid off. If you planned
 * nothing for a payday it counts on the least FNB asks, because that has to be paid anyway.
 *
 * Each step is {pay, date, interest, planned, least, amount, owed}. amount is what goes off, and
 * owed is what is left after it. If the last one still has something left, it never ends.
 * @param every something else than your plan, the same at every payday, to try it out
 */
export function cardAhead(book, every = null) {
    const {card} = book;
    const steps = [];
    let owed = card.owed, since = card.from; // the interest from that day on is not in the number yet
    const payOff = (pay, date, planned) => {
        const interest = interestOver(card, owed, daysBetween(since, date));
        const due = owed + interest;
        const least = leastOf(due, daysIn(pay));
        const amount = Math.min(due, planned || least);
        owed = due - amount;
        since = date;
        steps.push({pay, date, interest, planned, least, amount, owed});
    };
    const now = plannedOff(book, book.pay);
    if (owed > 0 && now > 0) payOff(book.pay, book.today, now);
    for (let pay = payAfter(book, book.pay); owed > 0 && steps.length < TOO_FAR; pay = payAfter(book, pay)) {
        payOff(pay, pay.start, every ?? plannedOff(book, pay));
    }
    return steps;
}

/** The day you owe nothing any more, or null if that never comes. */
export const paidOffOn = steps => steps.at(-1)?.owed === 0 ? steps.at(-1).date : null;

/** What FNB will ask at a payday that you planned no repayment for. Your plan has to count on it. */
export function leastAt(book, pay) {
    const step = book.card && cardAhead(book).find(other => other.pay === pay);
    return step && !step.planned ? step.amount : 0;
}
