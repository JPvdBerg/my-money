// Everything together: your bank account, your savings and your credit card. Now, and at every payday
// you know of.
//
// Nothing is worked out twice in here. Every amount comes from where its own page gets it too, so
// they can't disagree. What you save or pay off on your card only moves from one of your accounts to
// another. So only what you earn, what you spend and the interest change the total.

import {isWaitingForPay} from './book.js';
import {cardAhead} from './card.js';
import {addDays} from './dates.js';
import {planFor, repaymentIn} from './engine.js';
import {sum} from './money.js';
import {incomesFor, thisTime} from './plan.js';
import {savedOn, savingsTotal, stillToSave} from './savings.js';

/** What is really yours now: all you have, minus what you owe. Money you have to pass on is not yours. */
export function allNow(book, now) {
    const cash = now.balance + now.added - now.toPassOn, {saved} = savingsTotal(book), owed = book.card?.owed ?? 0;
    return {cash, saved, owed, total: cash + saved - owed};
}

/**
 * The same on the last day before every payday to come, if you stick to your plan: every bill is
 * paid, every budget is used up, and you saved and paid off what you planned.
 *
 * Each one is {pay, date, cash, saved, owed, total} and what made the difference since the one before:
 * moneyIn, bills, budgets, spent (from savings), earned (interest on savings) and charged (interest
 * on your card). pay is the stretch that ends then. It stops where you have not planned any income,
 * because then there is nothing to say.
 */
export function allAhead(book, now) {
    const card = book.card ? cardAhead(book, null, now.forCard) : null, list = [];
    let before = allNow(book, now), so = {spent: 0, interest: 0}; // so far, for the savings
    for (const pay of [book.pay, ...book.coming]) {
        const isNow = pay === book.pay, plan = isNow ? thisStretch(book, now) : planFor(book, pay);
        if (!isNow && plan.moneyIn <= 0) break;
        const line = repaymentIn(book, pay), date = addDays(pay.end, -1);
        const planned = line && !line.skipped ? isNow ? line.left : line.limit : 0; // for your card, and that is no spending
        const repaid = card?.steps.find(step => step.pay === pay)?.amount ?? 0;

        const {moneyIn, inBills: bills, inSavings} = plan, budgets = plan.inBudgets - planned;
        const there = savedOn(book, now, date), owed = card?.line.findLast(point => point.date <= date)?.owed ?? before.owed;
        const cash = before.cash + moneyIn - bills - budgets - inSavings - repaid;
        const one = {pay, date, cash, saved: there.left, owed, total: cash + there.left - owed, moneyIn, bills, budgets,
            spent: there.spent - so.spent, earned: there.interest - so.interest, charged: owed - before.owed + repaid};
        list.push(one);
        before = one;
        so = there;
    }
    return list;
}

/** What is still to come before payday. Only a salary that is late still comes in. */
const thisStretch = (book, now) => ({
    moneyIn: isWaitingForPay(book) ? sum(incomesFor(book, book.pay), income => thisTime(income, book.pay).amount) : 0,
    inBills: now.billsTotal, inBudgets: now.setAside, inSavings: sum(stillToSave(book, now), item => item.left),
});
