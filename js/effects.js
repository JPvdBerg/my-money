// What saving something would do, before you do it. The bar at the bottom of a drawer shows this
// while you fill it in: "this becomes that".
//
// It works the same for everything: make the change on a copy of your data, work out the whole
// app again with it, and see what is different. So it can never say something else than what you
// see after you saved it.
//
// A part is {says, name, was, is, over}. says is the same in a sentence. Without a name it can only
// be said as a sentence.

import {about, rand, shortBy, whole} from './money.js';
import {day, daysBetween, monthLong, monthOf, shortDay} from './dates.js';
import {billsIn, budgetsIn, dailyPlan, everydayLine, forecast, planFor, repaymentIn} from './engine.js';
import {inParts, isWaitingForPay, makeBook} from './book.js';
import {applied} from './changes.js';
import {endOf, startOf} from './paydays.js';
import {budgetsFor, covers, nameOf, thisTime, usualOn} from './plan.js';
import {keptFor} from './warnings.js';
import {dayOrMonth, FAR} from './pages.js';
import {cardAhead, isRepayment, nextMinimum} from './card.js';
import {enoughOn, findPot, firstShort, goalDate, isSavings, isTooEarly, neededFor, paidFrom, savedOn, stillToBuy} from './savings.js';
import {inMonths, monthOfGoal} from './savings-screens.js';
import {same} from './rules.js';

const effect = parts => ({text: parts.map(part => part.says).filter(Boolean).join(' '), rows: parts.filter(part => part.is || !part.name), over: parts.some(part => part.over)});

/** Says what a payment does to everything it touches, before you save it. changes: what saving it would change. */
export function effectOf({docs, book, now}, changes, row) {
    const after = makeBook(applied(docs, changes), book.today);
    const then = forecast(after);
    if (after.pay.start !== book.pay.start) {
        return effect([{says: `Payday. Everything starts over from ${shortDay(after.pay.start)}, and the money lasts until ${endOf(after.pay)}.`}]);
    }
    const saved = after.rows.find(other => other.id === row.id), budgets = new Map(); // of a payment that you split, every part has its own
    for (const part of saved ? inParts(saved) : [row]) {
        const budget = budgetsFor(after, after.pay).find(b => part.amount < 0 && covers(b, part.category) && !isRepayment(after, b));
        if (budget && !budgets.has(budget.id)) budgets.set(budget.id, whatBudget(after, budget, part));
    }
    const parts = [...savingsMove(book, after, row), ...cardMoves(book, after), ...[...budgets.values()].flat()];
    if (then.afterBills !== now.afterBills || then.free !== now.free) {
        parts.push(then.free < 0 ? {...goesTo(now, then), says: `That leaves you ${shortBy(then.free)} short${then.afterBills < 0 ? '' : ' for ' + keptFor(then)}.`, over: row.amount < 0}
            : {says: `Leaves ${whole(then.perDay)} a day until payday.`, name: 'A day until payday', was: now.free < 0 ? 'short' : whole(now.perDay), is: whole(then.perDay)});
    }
    return effect(parts);
}

/** The same when you split it: what is left for the category it had, and what the budgets do. */
export function effectOfPart(c, {changes, row, rest}) {
    const {rows, over} = effectOf(c, changes, row);
    return {rows: [{name: 'The rest, for ' + rest.category, is: rand(rest.amount)}, ...rows], over};
}

/** The same when you put something inside a budget. That is the same money, so often nothing changes, and then it says so. */
export function effectOfInside(c, {changes, plan, name, limit}) {
    const {rows, over} = effectOfPlan(c, changes, plan), budget = c.book.budgets.find(other => other.id === plan.id);
    return {rows: rows.length ? rows : [{says: `${nameOf(budget)} stays ${whole(budget.perDay ? thisTime(budget, c.book.pay).amount : limit)}${budget.perDay ? ' a day' : ''}, and ${name} comes out of it.`}], over};
}

/** What becomes of the budget or the bill that this went to. */
function whatBudget(after, budget, row) {
    const parts = [];
    if (!budget.fixed && paidFrom(row)) {
        parts.push({says: `${nameOf(budget)} stays the same, because this was saved for it.`, name: nameOf(budget), is: 'Stays the same'});
    } else if (!budget.fixed) {
        const name = nameOf(budget);
        const line = everydayLine(after, budget, after.pay);
        if (line.byDay && line.begun) {
            const spent = dailyPlan(after, line).list.find(d => d.date === row.date)?.spent ?? 0, when = row.date === after.today ? 'today' : 'that day';
            const is = `${about(spent)} of ${whole(line.aDay)}`;
            parts.push({says: `${name}: ${is} ${when}.`, name: `${name} ${when}`, is, over: spent > line.aDay});
        } else if (!line.skipped && !line.byDay) {
            const over = line.over > 0;
            parts.push(over ? {says: `${name}: ${about(line.over)} over the ${whole(line.limit)}.`, name, is: about(line.over) + ' over', over}
                : {says: `${name}: ${whole(line.left)} of ${whole(line.limit)} left.`, name, is: `${whole(line.left)} of ${whole(line.limit)} left`});
        }
        const part = !line.skipped && line.parts.find(part => part.most && same(part.category, row.category)); // hair products, inside your groceries
        if (part) parts.push(part.over ? {says: `${part.category}: ${about(part.over)} over the ${whole(part.most)}.`, name: part.category, is: about(part.over) + ' over', over: true}
            : {says: `${part.category}: ${whole(part.most - part.spent)} of ${whole(part.most)} left.`, name: part.category, is: `${whole(part.most - part.spent)} of ${whole(part.most)} left`});
    } else {
        const bill = billsIn(after, after.pay).find(b => b.budget.id === budget.id && b.paidOn === row.date), name = budget.category;
        if (bill) parts.push(bill.paid ? {says: `This pays ${name}.`, name, is: 'Paid'} : {says: `${name}: ${about(bill.left)} still to pay.`, name, is: about(bill.left) + ' still to pay'});
    }
    return parts;
}

/** Every one of your savings that is not the same after it. What was in the balance you gave already is not taken twice. */
function savingsMove(book, after, row) {
    const parts = after.pots.filter(pot => pot.saved !== findPot(book, pot.id)?.saved).map(({id, name, saved, target}) => {
        const of = target ? ' of ' + whole(target) : '';
        return {says: `${name}: ${whole(saved)}${of || ' saved'}.`, name, was: whole(findPot(book, id)?.saved ?? 0), is: whole(saved) + of};
    });
    const out = after.pots.find(pot => pot.id === (row.amount > 0 ? row.pot : row.account)), into = isSavings(row) && row.amount < 0 && findPot(after, row.pot);
    if (out && isTooEarly(out, row.date)) parts.push({says: `${out.name} is fixed until ${shortDay(out.until)}. Your bank may charge you for this.`});
    for (const pot of [out, into]) if (pot && row.date < pot.from) parts.push({says: `You said what is in ${pot.name} after that day, so that stays the same.`});
    return parts;
}

/** Your card: more owed or less, and what that means for the minimum. */
function cardMoves(book, after) {
    const [before, card] = [book.card, after.card];
    if (!card || card.owed === before.owed) return [];
    const was = about(before.owed), over = card.owed - card.limit;
    if (card.owed > before.owed) return [over > 0 ? {says: `Your card: ${shortBy(over)} over your limit.`, name: 'Your card', was, is: about(over) + ' over the limit', over: true}
        : {says: `Your card: ${about(card.owed)} owed.`, name: 'Your card', was, is: about(card.owed) + ' owed'}];
    const parts = [{says: card.owed ? `Your card: ${about(card.owed)} to go.` : 'That pays off your card.', name: 'Your card', was, is: card.owed ? about(card.owed) + ' to go' : 'Paid off'}];
    const [old, next] = [book, after].map(nextMinimum);
    if (old && (!next || next.due !== old.due || next.left < old.left)) {
        const paid = !next || next.due !== old.due;
        parts.push({says: paid ? 'That is the minimum for this month too.' : `Of the minimum, ${about(next.left)} is still open.`, name: 'The minimum', was: about(old.left), is: paid ? 'Paid' : about(next.left)});
    }
    return parts;
}

/** What you can spend, before and after. */
const goesTo = (now, then) => {
    const say = ({free}) => free < 0 ? shortBy(free) + ' short' : whole(free);
    return {name: 'To spend', was: say(now), is: say(then)};
};

/**
 * Says what a budget does to what you have left, before you save it. A budget keeps money
 * aside, but only the part that you have not spent yet.
 * @param id the budget you are changing, if there is one already
 */
export function effectOfPlan({docs, book, now}, changes, {pay, category, id}) {
    const after = makeBook(applied(docs, changes), book.today);
    // Budgets of its own that a category gives up to share this one.
    const replaced = book.budgets.filter(budget => budget.id !== id && changes.some(change => change.doc === 'budgets' && change.id === budget.id
        && (change.value === null || (change.value.ends === pay.start && budget.ends !== pay.start))))
        .map(budget => ({says: `This replaces the ${whole(usualOn(budget, budget.begins > pay.start ? budget.begins : pay.start))}${budget.perDay ? ' a day' : ''} you had for ${nameOf(budget)}${budget.begins > pay.start ? ' from ' + shortDay(budget.begins) : ''}.`}));
    const [was, is] = [[book, now], [after, forecast(after)]].map(([one, now]) => one.card?.owed && same(one.card.category, category) ? cardEnds(one, now) : null);
    return effect([...replaced, ...(is ? onTopOfMinimum(book, after, pay) : []), ...whatItDoes({book, now}, after, pay, category),
        ...(findPot(book, id) ? potParts({book, now}, after, id) : []),
        ...(is && is.says !== was?.says ? [{says: `Your card is then ${is.says}.`, name: 'Card paid off', was: was?.short, is: is.short}] : [])]);
}

/** The minimum is in what you pay off on your card, so another amount only changes the rest of it. */
function onTopOfMinimum(book, after, pay) {
    const [was, is] = [repaymentIn(book, pay), repaymentIn(after, after.pay.start === pay.start ? after.pay : after.coming.find(other => other.start === pay.start))];
    if (!is?.least) return [];
    const [before, onTop] = [was, is].map(line => line?.cost > line?.least ? about(line.cost - line.least) : 'Nothing');
    return before === onTop ? [] : [{says: `${about(is.least)} of it is the minimum.`, name: 'On top of the minimum', was: before, is: onTop}];
}

/** When your card is paid off: to use in a sentence, and short. */
function cardEnds(book, now) {
    const {date} = cardAhead(book, null, now.forCard);
    if (!date) return {says: 'never paid off', short: 'Never'};
    const soon = daysBetween(book.today, date) < FAR;
    return {says: 'paid off ' + (soon ? 'on ' + day(date, book.today) : 'in ' + monthLong(monthOf(date))), short: soon ? shortDay(date) : monthLong(monthOf(date))};
}

/** The same while you fill in your card. */
export function effectOfCard({docs, book}, changes) {
    const after = makeBook(applied(docs, changes), book.today);
    if (!after.card.owed) return effect([]);
    const {says, short} = cardEnds(after, forecast(after));
    return effect([{says: `With what you plan now it is ${says}.`, name: 'Paid off with your plan', is: short}]);
}

/** What becomes of one of your savings: when you reach its goal, and what is in it a year from now. */
function potParts({book, now}, after, id) {
    const then = forecast(after), pot = findPot(after, id), year = inMonths(book.today, 12);
    const [was, is] = [[book, now], [after, then]].map(([book, now]) => {
        const pot = findPot(book, id);
        return pot && {there: pot.target > pot.reached ? monthOfGoal(goalDate(book, now, pot)) : null, later: savedOn(book, now, year, [pot])};
    });
    const parts = [], isSpent = pot.by && !pot.keep, short = firstShort(after, then, pot);
    if (is.there && !(isSpent && !short)) parts.push({says: `${pot.name}: ${is.there}.`, name: 'There by', was: was?.there ?? '', is: is.there, over: Boolean(short)});
    if (short) {
        const needed = isSpent && !short.item && neededFor(after, then, pot);
        parts.push({says: `On ${shortDay(short.date)} you are ${shortBy(short.short)} short${short.item ? ' for ' + short.item.text : ''}.`, name: 'Short on ' + shortDay(short.date), is: shortBy(short.short), over: true},
            ...(needed ? [{says: `It takes ${whole(needed)} every payday to have it in time.`}] : []));
    } else if (isSpent) parts.push({says: `You have it by ${shortDay(pot.by)}.`, name: 'By ' + dayOrMonth(after, pot.by), is: 'You have it'});
    if (!isSpent || pot.by > year) {
        parts.push({says: `In a year there is ${whole(is.later.left)} in ${pot.name}.`, name: 'In it in a year', was: was ? whole(was.later.left) : '', is: whole(is.later.left)});
        if (is.later.interest >= 100) parts.push({says: `${whole(is.later.interest)} of that is interest.`, name: 'Interest in that year', was: was ? whole(was.later.interest) : '', is: whole(is.later.interest)});
    }
    return parts;
}

/** The same while you fill in one of your savings. id is empty for new ones, and then it is the one that comes. */
export function effectOfPot({docs, book, now}, changes, id) {
    const after = makeBook(applied(docs, changes), book.today), then = forecast(after);
    return effect([...potParts({book, now}, after, id), ...(then.free !== now.free ? [{...goesTo(now, then), over: then.free < 0}] : [])]);
}

/** And while you plan to buy something from them. Without a day it changes nothing yet, but you want to know when there is enough. */
export function effectOfSpend({docs, book}, changes, potId, {date, amount}) {
    const after = makeBook(applied(docs, changes), book.today), then = forecast(after), pot = findPot(after, potId), short = firstShort(after, then, pot);
    if (!date) {
        const enough = enoughOn(after, then, pot, amount), when = enough === book.today ? 'Now' : monthOfGoal(enough);
        const [was, {cost, leaves}] = [findPot(book, potId), pot].map(stillToBuy);
        return effect([{says: `There is enough for just this: ${when}.`, name: 'Enough for just this', is: when},
            {says: `Your list is ${about(cost)} then.`, name: 'All on your list', was: was.cost === cost ? '' : about(was.cost), is: about(cost)},
            ...(leaves < 0 ? [{says: `That is ${shortBy(leaves)} more than your goal.`, name: 'More than your goal', is: shortBy(leaves), over: true}] : [])]);
    }
    const year = inMonths(book.today, 12), left = savedOn(after, then, date, [pot]).left;
    return effect([short ? {says: `On ${shortDay(short.date)} you are ${shortBy(short.short)} short.`, name: 'Short on ' + shortDay(short.date), is: shortBy(short.short), over: true}
        : {says: `Then ${whole(left)} is left in ${pot.name}.`, name: `Left on ${shortDay(date)}`, is: whole(left)},
    {says: `In a year you have ${whole(savedOn(after, then, year).left)} in all.`, name: 'All savings in a year', was: whole(savedOn(book, forecast(book), year).left), is: whole(savedOn(after, then, year).left)}]);
}

/** @return the parts, see effect() */
function whatItDoes({book, now}, after, pay, category) {
    if (pay.start !== book.pay.start) {
        const [was, is] = [planFor(book, pay).left, planFor(after, after.coming.find(other => other.start === pay.start)).left];
        if (was === is) return [];
        const say = left => left < 0 ? shortBy(left) + ' too much' : whole(left) + ' not planned';
        return [{says: `That makes the plan from ${startOf(pay)} ${say(is)}. It is ${say(was)} now.`, name: 'Plan from ' + startOf(pay),
            was: was < 0 === is < 0 ? (was < 0 ? shortBy(was) : whole(was)) : say(was), is: say(is), over: is < 0}];
    }
    const lineOf = book => budgetsIn(book, book.pay).everyday.find(line => covers(line.budget, category) && !line.skipped);
    const [before, line] = [lineOf(book), lineOf(after)];
    const then = forecast(after);
    if (then.free === now.free && before?.limit === line?.limit) return [];
    const parts = [], until = endOf(book.pay);
    if (line?.over) parts.push({says: `You already spent ${about(line.spent)}, so this is ${about(line.over)} over.`, name: 'Spent already', is: `${about(line.spent)}, ${about(line.over)} over`, over: true});
    else if (line?.left || before?.left) parts.push({says: `${line.spent > 0 ? `You ${line.repays ? 'paid' : 'spent'} ${about(line.spent)} of it. The other ` : ''}${whole(line.left)} is set aside until ${until}.`, name: 'Kept until ' + until, was: before && !before.over ? whole(before.left) : '', is: whole(line.left)});
    const say = ({free}) => free < 0 ? shortBy(free) + ' short' : whole(free) + ' to spend';
    if (!isWaitingForPay(book)) parts.push(then.free === now.free ? {says: 'What you have left stays the same.', name: 'To spend', is: 'Stays the same'}
        : {...goesTo(now, then), says: `You go from ${say(now)} to ${say(then)}.`, over: then.free < 0 && then.free < now.free});
    return parts;
}
