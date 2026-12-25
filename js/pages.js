// The pages. Each one takes c (the "context": the book and what goes with it, see app.js)
// and returns a piece of HTML.
//
// You go from the outside in. Every tab asks one question, and answers it with one number, one
// picture and a few rows. Everything else is behind those rows:
//
//   Home      Am I OK?              ->  Bills, the Budget tab, what is on your account
//   Spending  Where did it go?      ->  a category, in and out, every payment
//   Budget    What is left of it?   ->  a budget, Bills, what has no budget, the next paydays
//   Savings   What do I have?       ->  one of them, and what you will have. See savings-screens.js
//
// A credit card, if you have one, is behind a row on Home and on the Budget tab.
//
// The same three rules everywhere:
//   - The number you tap is the big number on the page it opens.
//   - A list shows the first few. The rest is one tap away.
//   - A tap on a row shows more. Changing something is always a button.
//
// What a page is made of (blocks, rows, buttons) is in blocks.js.

import {gear, html, icon, ICONS} from './html.js';
import {add, block, buttons, doRow, edit, field, fields, amountInput, fold, foldRow, gauge, goRow, heading, headline, headlines, lead, notice, nothing, openRow, pill, rest, small, strip, switcher, top, withWord} from './blocks.js';
import {about, floorRand, isAmount, payment, readAmount, rand, roundRand, shortBy, sum, THOUSANDS, whole} from './money.js';
import {addDays, day, daysBetween, monthLong, monthOf, monthShort, shortDay, when} from './dates.js';
import {billsIn, budgetsIn, changesIn, DAYS_FOR_THE_BANK, dailyPlan, everydayIn, everydayLine, flowIn, historyOf, inAndOut, leftOf, nextToLast, noSpendDays, planFor, savedIn, spendingIn, unsorted, usualSpending} from './engine.js';
import {endOf, startOf, stretch} from './paydays.js';
import {budgetsFor, covers, isShared, listOf, membersOf, nameOf, thisTime} from './plan.js';
import {categoryNames, existingSpelling, inParts, isIn, isWaitingForPay, possiblePay} from './book.js';
import {face, faceOf, place} from './faces.js';
import {KNOWN_SHOPS, normalise, SAVINGS, same, shortName, UNSORTED} from './rules.js';
import {warnings} from './warnings.js';
import {bars, claims, moneyBar, pace, race, ruler, seesaw, stairs} from './charts.js';
import {askedIn, budgetOfCard, CARD, cardAhead, hasMinimum, interestOver, isPaidOff, nextMinimum, plannedOff} from './card.js';
import {findPot, INTEREST, isSavings, noticesDue, openPots, paidFrom} from './savings.js';
import {noticeToGive} from './savings-screens.js';
import {allAhead, allNow} from './together.js';
import {oldStatement, remark} from './voice.js';
import {besidesBills, notPlanned, regularIn} from './regular.js';

const NEW_PAY_DAYS = 7; // how long Home looks back at the stretch before
const NOTICE = 7;       // days: how long before you have to tell your bank Home says so

/** An address in the app, such as #/spending?pay=2026-06-12 */
export function link(page, params = {}) {
    const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();
    return '#/' + page + (query ? '?' + query : '');
}

/**
 * Wherever you see a category, it leads to the same place.
 * @param show 'spent' or 'in' if that is the number you tap, 'own' for what you spent without your
 *        savings, and 'paid' for everything you paid off on your card. Without it the page opens with
 *        what is left of a budget, or still to pay of a bill
 */
export const toCategory = (name, pay, show) => name === UNSORTED ? '#/sort' : link('category', {name, pay: pay?.start, show});

export const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');
const findPay = (book, start) => book.pays.find(pay => pay.start === start) ?? book.pay;
const potName = (book, id) => findPot(book, id)?.name ?? SAVINGS;
/** Your own words for what you typed in, a readable name for what the bank wrote. Money you moved says from where to where. */
const title = (book, row) => !row.typed ? shortName(row.text) : !isSavings(row) ? row.text : row.amount > 0 ? 'From ' + potName(book, row.pot)
    : row.account ? `${potName(book, row.account)} to ${potName(book, row.pot)}` : 'To ' + potName(book, row.pot);
/** Which of your accounts it was, if it was not your current account, and whether it counts. */
const aside = (book, row) => [row.whole && 'part of ' + about(-row.whole.amount), row.typed && 'added by you',
    row.account === CARD ? 'with your card' : paidFrom(row) && (row.amount > 0 ? 'into ' : 'from ') + potName(book, paidFrom(row)),
    isPaidOff(book, row) ? 'paid off' : !book.counts(row) && !isSavings(row) && 'not counted'];
/** What it was for. A payment that you split has more than one. */
const categoryLabel = row => listOf(inParts(row).map(part => part.category === UNSORTED ? 'To sort' : part.category));
const isOut = (book, name) => book.leftOut.some(other => same(other, name));

// ---------- Pieces that more than one page uses ----------

/** A budget has a mark for today: if the bar is past it, you spend faster than the days go by. */
const hasToday = (line, current) => current && line.begun && !line.over && !line.repays;

/**
 * How much of a budget is gone.
 * @param name lets feel.js recognise the bar, so it can glide to its new length
 */
const meter = (line, name, current) => html`<span class="meter ${line.over ? 'is-over' : ''}">${line.parts.length ? line.parts.filter(part => part.spent).map(part =>
        html`<span data-bar="${name} ${part.category}" style="width:${part.spent * 100 / Math.max(line.limit, line.spent)}%"></span>`) : html`<span data-bar="${name}" style="width:${line.percent}%"></span>`}
    ${hasToday(line, current) && html`<i style="left:${line.timePercent}%"></i>`}</span>`;

/** The bar in a row. plain: only next to the other rows it says something, so it has no end. */
const gone = (percent, name, plain = false) => html`<span class="meter ${plain ? 'plain' : ''}"><span data-bar="${name}" style="width:${percent}%"></span></span>`;

/** @param amount on the page of one of your savings: what it did to that one */
export const paymentLine = (c, row, note, amount = row.amount, before = '') => html`
    <button type="button" class="line go ${c.fresh === row.id ? 'fresh' : ''}" data-open="${row.typed ? 'entry' : 'payment'}" data-id="${row.id}">
        ${before}<span class="line-main"><span class="line-name">${title(c.book, row)}</span>
            <span class="line-note">${[note, ...aside(c.book, row)].filter(Boolean).join(' · ')}</span></span>
        <span class="line-amount ${amount > 0 ? 'money-in' : ''}">${payment(amount)}</span></button>`;

/** In a list with all kinds of payments: with the face of its category. */
export const anyPayment = (c, row, note = '') => paymentLine(c, row, [note, categoryLabel(row)].filter(Boolean).join(' \u00b7 '), row.amount, face(row.category));

/** Next to a name: this amount is not the usual one. */
const thisOnce = html` <small class="once">this time</small>`;

const isOpen = bill => !bill.paid && !bill.skipped && bill.left > 0;

/** A bill: the circle is to say you paid it, the rest of the row shows the category. */
function billLine(c, pay, bill, going = false) {
    const {category, id} = bill.budget;
    const canPay = pay === c.book.pay && isOpen(bill);
    return html`<div class="line bill ${bill.paid && !bill.skipped ? 'done' : ''} ${going ? 'going' : ''}">
        <button type="button" class="tick-box" ${canPay ? html`data-open="entry" data-bill="${id}" data-due="${bill.due ?? ''}"` : html`disabled`}
            aria-label="${category}: ${bill.paid ? 'paid' : 'I paid this'}">${icon(ICONS.tick)}</button>
        ${goRow(toCategory(category, pay), html`${category}${bill.once !== null && !bill.skipped && thisOnce}`, soon(c.book, pay, bill), about(bill.paid ? bill.spent : bill.left))}</div>`;
}

/** What there is to know about a bill, in as few words as possible. */
function soon({pay: now, today}, pay, bill) {
    if (bill.skipped) return 'Left out';
    if (bill.paid) return bill.paidOn ? shortDay(bill.paidOn) : 'Paid';
    if (pay !== now) return 'Not paid';
    if (bill.spent) return 'Part paid';
    if (!bill.due) return '';
    return bill.due < today ? 'Late' : daysBetween(today, bill.due) <= 1 ? when(bill.due, today) : shortDay(bill.due);
}

/** The page of a budget. One that is shared has a page for all its categories together. */
const toBudget = (budget, pay) => isShared(budget) ? link('category', {name: budget.category, together: 'yes', pay: pay.start}) : toCategory(budget.category, pay);

/**
 * An everyday budget. For now: what is left of it. For an earlier payday: what went to it. Words
 * only when something is wrong.
 */
function budgetLine(c, pay, line) {
    const {category} = line.budget;
    const current = pay === c.book.pay;
    const later = current && !line.begun && !line.skipped;
    const over = line.over > 0 && html`<strong class="over">${about(line.over)} over</strong>`;
    const amount = line.skipped ? small('Left out')
        : line.repays && (current || !line.limit) ? withWord(...toPayOff(line))
        : !current ? html`${about(line.spent)} ${small('of ' + whole(line.limit))}`
        : over || html`${line.tooFast && html`<strong class="over">Too fast</strong> `}${withWord(whole(line.left), 'left')}`;
    const shares = line.parts.filter(part => part.spent && !(line.budget.inside && same(part.category, category))).map(part => html`${part.category} ${howMuch(part)}`);
    return html`<a class="line" href="${toBudget(line.budget, pay)}">${face(category)}<span class="line-main">
        <span class="line-top"><span class="line-name">${line.name}${later ? html` <small class="once">from ${shortDay(line.from)}</small>` : line.once !== null && !line.skipped && thisOnce}</span><span class="line-amount">${amount}</span></span>
        ${line.skipped || later ? gone(0, category) : html`${meter(line, category, current)}${shares.length > 0 && html`<span class="line-note">${shares.map((share, i) => html`${i > 0 && ' \u00b7 '}${share}`)}</span>`}
            ${line.repays && current && deadline(c.book, line.left)}`}</span></a>`;
}

/** What one part of a budget used, and how much it can use if you said so. */
const howMuch = ({spent, most, over}) => over > 0 ? html`<strong class="over">${about(over)} over</strong>` : most ? `${about(spent)} of ${whole(most)}` : about(spent);

// ---------- What you pay off on your card ----------
//
// It is one amount, with the minimum in it. What that is made of you see when you tap it.

/** What is still to pay off, or what you paid if that was all. */
const toPayOff = line => line.left > 0 ? [about(line.left), 'to pay'] : [about(line.spent), 'paid'];

/** Until when the minimum of your card can wait, if you still have to pay it before payday. of is the amount it is a part of. */
function deadline(book, of = 0) {
    const bill = askedIn(book, book.pay).find(bill => bill.due && bill.left > 0);
    if (!bill) return '';
    return bill.due < book.today ? html`<span class="line-note over">The minimum is late</span>`
        : html`<span class="line-note">${bill.left < of ? about(bill.left) + ' of it' : of ? 'Only the minimum' : 'Minimum ' + about(bill.left)} by ${shortDay(bill.due)}</span>`;
}

/** The two parts of it. The minimum has a drawer that says how the bank gets there. */
function partsOf(book, pay, line) {
    const isOpen = pay === book.pay && line.left > 0;
    const onTop = Math.max(0, isOpen ? line.left - sum(line.asked, bill => bill.left) : line.spent - line.least);
    return line.asked.length > 0 && html`
        ${line.asked.map(bill => minimumRow(pay, bill, bill.paid ? bill.spent : bill.left))}
        ${openRow(toRepay(book, pay), 'On top of it', '', about(onTop))}`;
}
export const minimumRow = (pay, bill, amount, name = 'The minimum') => openRow(toMinimum(pay, bill), name,
    bill.paid ? 'Paid ' + shortDay(bill.paidOn) : bill.due ? 'By ' + shortDay(bill.due) : 'At your payday', about(amount));
export const toMinimum = (pay, bill) => html`data-open="minimum" data-pay="${pay.start}" data-due="${bill.due ?? ''}"`;

/** The number, the sentence and the bar of its page. It opens with what you paid if that is the number you tapped. */
function topOfCard({book, params}, pay, line) {
    const {spent, limit, left, once, usual, skipped} = line, isOpen = pay === book.pay && left > 0, isPaid = !isOpen || ['spent', 'paid'].includes(params.show);
    // Before the app followed your card, paying it off was all it knew of what you spent. So only that is in your spending.
    const counted = params.show === 'spent' ? sum(line.rows.filter(book.counts), row => -row.amount) : 0;
    if (counted > 0 && counted !== spent) return html`${headline(about(counted), 'spent')}${lead(`Paid off before the app knew what you buy with it. ${about(spent)} in all.`)}`;
    const says = skipped ? 'Left out this time.' : isPaid && isOpen ? `${about(left)} of ${whole(limit)} still to pay.` : !spent ? 'Nothing paid yet.'
        : isOpen ? `${about(spent)} of ${whole(limit)} is paid.` : spent !== limit && limit > line.least ? `You planned ${whole(limit)}.` : '';
    return html`${isPaid ? headline(about(spent), 'paid') : headline(about(left), 'to pay')}
        ${lead(says + (isOpen && !skipped && once !== null ? ` Just this time, usually ${whole(usual)}.` : ''))}
        ${!skipped && html`<div class="gauge">${meter(line, line.budget.category, false)}</div>`}
        ${isOpen && buttons(html`${iPaidSome}<button type="button" class="quiet" ${toRepay(book, pay)}>Change the amount</button>`)}`;
}

export const iPaidSome = html`<button type="button" data-open="entry" data-kind="move" data-to="${CARD}">I paid some</button>`;

/** Step from payday to payday. After the last one of the Budget tab come the ones you can plan. */
const stepper = (book, pay, page, more = {}) => {
    const plans = page === 'budget' || page === 'planning';
    const all = plans ? [...book.pays, ...book.coming] : book.pays;
    const at = all.indexOf(pay);
    const step = (other, label, path) => {
        if (!other) return html`<span class="round step"></span>`;
        const to = !plans ? page : book.coming.includes(other) ? 'planning' : 'budget';
        return html`<a class="round step" href="${link(to, {...more, pay: other.start})}" ${to === page && html`data-replace`} aria-label="${label}">${icon(path)}</a>`;
    };
    return html`<div class="strip stepper">${step(all[at - 1], 'The payday before', ICONS.earlier)}<span>${stretch(pay)}</span>${step(all[at + 1], 'The payday after', ICONS.later)}</div>`;
};

const nothingHere = nothing('Nothing in these days.');
const stillWaiting = 'Your new salary is not in yet.';

const isNew = book => !book.hasStatement && !book.start;

/** The way to your credit card, as long as there is something to pay off. */
const cardRow = ({card}, says = '') => card?.owed > 0 && goRow('#/card', 'Credit card', says, withWord(about(card.owed), 'owed'), place('card'));

/** What you have minus what you owe, in words. */
export const inAll = total => total < 0 ? [shortBy(total), 'in the red'] : [whole(total), 'yours'];

/** The way to the whole picture, as soon as there is more in it than your bank account. */
function togetherRow({book, now}) {
    const {saved, owed, total} = allNow(book, now);
    return (saved > 0 || owed > 0) && goRow('#/together', 'All together', '', withWord(...inAll(total)), place('together'));
}

/** The first screen. Three questions are enough to begin, and a statement can come any time. */
const welcome = ({book}) => html`<section class="block empty"><h1>What do you have until payday?</h1>
    <form class="form" data-form="start">
        ${field('On your account now (R)', amountInput('amount', '', 'required'))}
        ${field('Your next payday', html`<input type="date" name="payday" min="${addDays(book.today, 1)}" required>`)}
        ${field('What you get paid (R)', amountInput('salary', ''), 'You can skip this. It is for planning your next payday.')}
        <button type="submit">Start</button></form></section>
    ${block([openRow(html`data-open="import"`, 'Start with my FNB statement'), openRow(html`data-open="backup"`, 'Put a backup back')])}`;

/** Someone who just started still has to say what goes off, and what is for what. A statement knows the first by itself. */
function nextSteps(book) {
    const plan = budgetsFor(book, book.pay);
    if (book.hasStatement && !plan.some(budget => budget.fixed)) {
        const found = notPlanned(book).length;
        return found ? [goRow('#/regular', 'Add your bills', '', small(found + ' found'), place('bills'))] : [];
    }
    if (!book.start || !book.pay.cut) return [];
    return [!plan.some(budget => budget.fixed) && openRow(html`data-open="budget" data-kind="bill"`, 'Add your bills', '', small('rent, medical aid'), place('bills')),
        !plan.some(budget => !budget.fixed) && openRow(html`data-open="budget" data-kind="everyday"`, 'Add a budget', '', small('groceries, fuel'), place('budgets'))];
}

// ---------- Home: am I OK? ----------

export function home(c) {
    const {book} = c;
    if (isNew(book)) return welcome(c);
    const early = possiblePay(book);
    const toSort = unsorted(book);
    const more = [...nextSteps(book), lastTime(c), cardRow(book, deadline(book)), togetherRow(c), toSort.length > 0 && goRow('#/sort', 'To sort', '', plural(toSort.length, 'payment'), face(UNSORTED))].filter(Boolean);
    return html`${standing(c)}
        ${early && block(buttons(html`<button type="button" class="quiet" data-do="not-pay" data-id="${early.id}">No</button>
            <button type="button" data-do="paid-early" data-date="${early.date}">Yes, start over</button>`), 'Were you paid early?', '', `${rand(early.amount)} came in on ${day(early.date, book.today)}.`)}
        ${block(more)}
        ${closing(c)}`;
}

/**
 * The one number that matters: what you can spend, or how much you are short. Everything that
 * already has a job is taken off first. The bar is the same as a picture, and a tap on it shows
 * the whole sum. The rows say what its colours are, and take you there.
 */
function standing(c) {
    const {book, now} = c;
    const {pay, today} = book;
    const page = (button, content) => html`<h1 class="hidden">Home</h1>${strip(html`<span>${day(today)}</span>`, button)}${top(content)}`;

    if (isWaitingForPay(book)) {
        const has = now.balance + now.added;
        const count = html`data-count="${floorRand(has)}" data-part="waiting"`;
        return page('', html`${has < 0 ? headline(shortBy(has), 'overdrawn', 'over', count) : headline(whole(has), 'on hand', '', count)}
            ${lead(pay.guessed ? `You were likely paid ${pay.start === today ? 'today' : 'around ' + shortDay(pay.start)}. This is without your new salary.` : `${pay.start === today ? 'It is payday' : 'It was payday on ' + day(pay.start, today)}. This is without your new salary.`)}
            ${iWasPaid}${claimRows(c)}`);
    }
    return page(pill(html`data-open="paydays"`, `${pay.known ? '' : 'about '}${plural(daysBetween(today, pay.end), 'day')} to payday`),
        html`${freeOrShort(c)}${attention(c)}${claims(now)}${claimRows(c)}`);
}

const iWasPaid = buttons(html`<button type="button" data-open="entry" data-kind="payday">I was paid</button>`);

/**
 * The same money at three moments: with every budget set aside, as it is now, and after the
 * bills. Two that are the same number would only be a tap for nothing, so those are left out.
 */
export function standings({balance, added, afterBills, free, setAside, perDay}) {
    const cash = balance + added, before = 'before ' + (setAside > 0 ? 'your budgets' : 'what is kept aside');
    const all = [{amount: free, word: 'to spend',
        note: free >= 0 ? (perDay > 0 ? whole(perDay) + ' a day' : 'until payday') : afterBills >= 0 ? 'if you use up every budget' : setAside > 0 ? 'for your bills and budgets' : 'for your bills'}];
    if (cash !== free) all.push({amount: cash, word: 'on hand',
        note: afterBills === cash ? before : afterBills === free ? 'before your bills' : 'before bills and budgets'});
    if (afterBills !== free && afterBills !== cash) all.push({amount: afterBills, word: 'after bills', note: afterBills < 0 ? 'for your bills' : before});
    return all;
}

/** The number itself. A tap shows the next one. */
const freeOrShort = c => headlines(standings(c.now).map(({amount, word, note}) => ({...leftOrShort(amount, word === 'on hand' ? 'overdrawn' : 'short', word), note})), c.view, c.book.pay.start);

/** An amount for the top of a page. Below zero it is red, and says how much you are short. */
export const leftOrShort = (amount, short, word) => ({count: floorRand(amount), ...(amount < 0 ? {text: shortBy(amount), word: short, kind: 'over'} : {text: whole(amount), word})});

/** The bar in words: what you have, and what already has a job. The face of a row has the colour of its part. */
function claimRows(c) {
    const {book, now} = c;
    const late = now.toPay.filter(bill => bill.due && bill.due < book.today);
    const hasBudgets = budgetsFor(book, book.pay).some(budget => !budget.fixed);
    return html`<div class="claims">
        ${!isWaitingForPay(book) && openRow(html`data-open="have"`, 'You have', '', whole(now.balance + now.added), place('have'))}
        ${now.bills.length > 0 && goRow('#/bills', now.toPay.length ? 'Bills to pay' : 'Bills',
            late.length === 1 ? late[0].budget.category + ' is late' : late.length > 1 && late.length + ' are late', now.toPay.length ? about(now.billsTotal) : small('All paid'), place('bills'))}
        ${now.toPassOn > 0 && goRow('#/totals', 'Not yours', '', whole(now.toPassOn), place('others'))}
        ${hasBudgets && goRow('#/budget', 'Kept for budgets', budgetTrouble(c), whole(now.setAside), place('budgets'))}
        ${now.forCard > 0 && openRow(html`data-open="kept-card"`, 'Kept for your card', '', about(now.forCard), place('card'))}
        ${now.forSavings > 0 && openRow(html`data-open="kept-savings"`, 'Kept for savings', '', whole(now.forSavings), place('savings'))}</div>`;
}

/** The worst thing about your budgets, in a few words. Their own rows are on the Budget tab. */
function budgetTrouble({book, now}) {
    if (isWaitingForPay(book)) return '';
    const [worst, ...others] = warnings(book, now).filter(w => w.category);
    return worst && html`<span class="over">${worst.title.slice(0, -1)}${others.length > 0 && `, and ${others.length} more`}</span>`;
}

/** What is wrong with the number itself, and what you have to tell your bank this week. Nothing here means nothing is wrong. */
const attention = ({book, now}) => [...warnings(book, now).filter(w => !w.category).map(w => notice(w.title + ' ' + w.text, w.over)),
    ...noticesDue(book, NOTICE).slice(0, 1).map(one => noticeToGive(one, book.today))];

/** One thing worth knowing today, if there is one. An old statement you can update right there. */
function closing({book, now}) {
    const says = remark(book, now);
    return notice(says, false, says && says === oldStatement(book, now) && pill(html`data-open="import"`, 'Update'));
}

/** The stretch that ended less than a week ago, or nothing. */
const justDone = book => {
    const pay = book.pays.at(-2);
    return pay && !pay.cut && daysBetween(book.pay.start, book.today) < NEW_PAY_DAYS ? pay : null;
};

/** For a week after payday: how the stretch before it went. */
function lastTime({book, now}) {
    const pay = justDone(book);
    if (!pay) return '';
    if (now.statementDate < addDays(pay.end, -DAYS_FOR_THE_BANK)) { // most of it is still a guess
        if (oldStatement(book, now)) return ''; // the last line of the page already asks for a new one
        return openRow(html`data-open="import"`, 'Last time', '', small('Update to see how it went'), place('ahead'));
    }
    const left = leftOf(book, pay);
    return goRow(link('flow', {pay: pay.start}), 'Last time', '', left < 0 ? withWord(shortBy(left), 'more out than in') : withWord(whole(left), 'left over'), place('ahead'));
}

// ---------- Bills ----------

/** What still goes off before payday, and when. For an earlier payday: what went off. */
export function bills(c) {
    const {book, now, params} = c;
    const pay = findPay(book, params.pay);
    const current = pay === book.pay;
    const all = budgetsIn(book, pay).bills;
    const open = all.filter(isOpen), closed = all.filter(bill => !isOpen(bill));
    const spent = sum(spentOn(book, pay, isBill), item => item.spent), paid = about(spent);
    const toPay = current && open.length > 0 && about(now.billsTotal);
    const history = perPayday(book, pay, (book, pay) => spentOn(book, pay, isBill));
    const title = html`${heading(c, 'Bills')}${stepper(book, pay, 'bills', {show: params.show})}`;
    if (current && !all.length) {
        return html`${title}${top(html`${lead('Rent, insurance, a subscription: what goes off every month. The app keeps the money for it aside.')}
            ${buttons(html`<button type="button" data-open="budget" data-kind="bill">Add a bill</button>`)}`, place('bills'))}${block(regularRow(book))}`;
    }
    const rows = current ? billsToShow(c) : [...open, ...closed], done = closed.map(bill => billLine(c, pay, bill));
    return html`${title}
        ${top(html`${toPay && params.show !== 'spent' ? headline(toPay, 'to pay') : headline(paid, 'paid')}
            ${lead(toPay ? (params.show === 'spent' ? toPay + ' still to pay' : spent ? paid + ' paid so far' : 'Nothing paid yet') : current ? 'Nothing more until payday'
                : open.length === 1 ? open[0].budget.category + ' was not paid' : open.length > 1 ? open.length + ' were not paid' : '')}
            ${current && ruler(book, now, c.arriving)}`, place('bills'))}
        <div class="split"><div>
            ${block(html`${rows.map(bill => billLine(c, pay, bill, current && bill.paid))}
                ${current && closed.length > 0 && (rows.length ? rest(`Show ${closed.length} done`, done) : done)}`, toPay ? 'Still to pay' : 'Your bills', current && add(html`data-open="budget" data-kind="bill"`, 'a bill'))}
            ${current && notPlanned(book).length > 0 && block(regularRow(book))}
        </div><div>
            ${history.length > 1 && block(bars(history, pay, p => link('bills', {pay: p.start, show: params.show})), 'Per payday')}
        </div></div>`;
}

// ---------- Every month: what goes off by itself? ----------

/** The way there, as long as something was found. */
function regularRow(book) {
    const all = besidesBills(book), free = all.filter(one => !one.budget).length;
    return all.length > 0 && goRow('#/regular', 'Every month', free > 0 && free + ' not in your plan', about(sum(all, one => one.cost)), place('regular'));
}

/** Subscriptions and the like that are not one of your bills, and what they come to. See regular.js for how they are found. */
export function regular(c) {
    const {book} = c, all = besidesBills(book), free = all.filter(one => !one.budget), kept = all.filter(one => one.budget), total = sum(all, one => one.cost);
    const besides = regularIn(book).length > all.length ? ', besides your bills' : '';
    if (!all.length) return html`${heading(c, 'Every month')}${top(lead(besides ? 'Everything that goes off every month is one of your bills.'
        : 'Nothing yet. What goes off three months in a row for about the same amount shows up here.'), place('regular'))}`;
    return html`${heading(c, 'Every month')}
        ${top(html`${headline(about(total), 'a month')}${lead(`${about(total * 12)} a year${besides}`)}`, place('regular'))}
        ${free.length > 0 && block(free.map(one => regularLine(one, book)), 'Not in your plan', '', 'Make it a bill, and the app keeps the money for it.')}
        ${kept.length > 0 && block(kept.map(one => regularLine(one, book)), 'In a budget')}`;
}

/** One of them. Its drawer says more, and makes it a bill. */
export const regularLine = (one, book) => openRow(html`data-open="regular" data-words="${one.words}"`, one.name,
    [one.up > 0 && `Went up ${about(one.up)}`, one.budget && inBudget(one, book)].filter(Boolean).join(' \u00b7 '), about(one.cost), face(one.category === UNSORTED ? one.name : one.category));

/** "Subscriptions", or "Fun and Food, from 25 Jun" if that budget still has to begin. */
export const inBudget = ({budget}, book) => nameOf(budget) + (budget.begins > book.today ? ', from ' + shortDay(budget.begins) : '');

/** The bills to come, and the one you paid a moment ago. That one gets its tick, and then it goes. */
function billsToShow({book, now, fresh}) {
    const row = fresh && book.rows.find(other => other.id === fresh);
    const paid = row && now.bills.find(bill => bill.paid && !bill.skipped && same(bill.budget.category, row.category) && (!row.due || row.due === bill.due));
    return paid ? [...now.toPay, paid].sort((a, b) => (a.due ?? '') < (b.due ?? '') ? -1 : 1) : now.toPay;
}

// ---------- Spending: where did it go? ----------

export function spending(c) {
    const {book, params} = c;
    if (isNew(book)) return welcome(c);
    const pay = findPay(book, params.pay);
    const {categories, moneyIn, moneyOut} = spendingIn(book, pay);
    const saved = sum(book.parts.filter(row => isIn(pay, row.date) && book.counts(row) && row.amount < 0 && paidFrom(row)), row => -row.amount); // that came in long before
    const less = moneyIn - moneyOut + saved;
    const calm = pay === book.pay ? 0 : noSpendDays(book, pay).length;
    const isPart = book.start && pay.cut, isEarly = pay === book.pay && isWaitingForPay(book); // then what came in says nothing yet
    return html`<h1 class="hidden">Spending</h1>${stepper(book, pay, 'spending')}
        ${top(html`${headline(about(moneyOut), 'spent')}
            ${lead(isPart ? 'since ' + shortDay(pay.start) : isEarly ? stillWaiting
                : html`${saved > 0 && `${about(saved)} of it from savings. The rest is `}${less < 0 ? html`<strong class="over">${shortBy(less)} more</strong> than came in` : whole(less) + ' less than came in'}`)}
            ${moneyIn > 0 && !isPart && !isEarly && gauge((moneyOut - saved) * 100 / moneyIn, 'spent of what came in', [], less < 0)}
            ${pay === justDone(book) && leftOf(book, pay) >= 10000 && buttons(html`<button type="button" data-open="entry" data-kind="move">Save some of it</button>`)}`)}
        ${block(categoryRows(categories, pay, 4), 'Where it went')}
        ${block(html`${goRow(link('flow', {pay: pay.start}), 'In and out', '', withWord(about(moneyIn), 'in'), place('flow'))}
            ${goRow(link('payments', {pay: pay.start}), 'Every payment', calm > 0 && plural(calm, 'day') + ' without spending', small(book.rows.filter(row => isIn(pay, row.date)).length), place('payments'))}
            ${pay === book.pay && html`${compareRow(book)}${regularRow(book)}`}`)}`;
}

// ---------- Next to last time: do you spend more or less than you did? ----------

/** "R300 less", or the same. Neither is good or bad by itself: your budgets say what is too much. */
const lessOrMore = ({is, was}) => { const apart = roundRand(Math.abs(is - was)); return apart ? [about(apart), is < was ? 'less' : 'more'] : [about(is), 'the same']; };

function compareRow(book) {
    const found = nextToLast(book);
    return found && goRow('#/compare', 'Next to last time', '', withWord(...lessOrMore(found)), place('compare'));
}

export function compare(c) {
    const {book} = c, found = nextToLast(book), title = heading(c, 'Next to last time');
    if (!found) return html`${title}${top(lead('Nothing to compare with yet. That takes one whole payday before this one, and a few days of this one.'), place('compare'))}`;
    const {days, is, was, categories} = found, [amount, word] = lessOrMore(found);
    return html`${title}
        ${top(html`${headline(amount, word)}${lead(html`<strong>${about(is)}</strong> in ${days} days, and ${about(was)} in the first ${days} days last time`)}${race(found)}`, place('compare'))}
        ${block(fold(categories.map(one => goRow(toCategory(one.category, book.pay, 'spent'), one.category === UNSORTED ? 'Not sorted yet' : one.category, about(one.was) + ' last time', about(one.is), face(one.category)))), 'What is different', '', 'Without your bills, because those go off on other days.')}`;
}

/** What came in, and what it went to, now and at the paydays before. What you paid with your card or from savings came from there. */
export function flow(c) {
    const {book, params} = c;
    const pay = findPay(book, params.pay);
    const {history, leftOut} = spendingIn(book, pay), {moneyIn, moneyOut, withCard, fromPots, saved, paidOff, change} = flowIn(book, pay);
    const inBills = sum(spentOn(book, pay, isBill), item => item.spent);
    const to = (page, show) => link(page, {pay: pay.start, show});
    const parts = [
        {name: 'Bills', kind: 'bills', amount: inBills, href: to('bills', 'spent')},
        {name: 'Besides bills', kind: 'budgets', amount: moneyOut - inBills, href: to('others')},
        {name: 'Paid off your card', kind: 'card', amount: paidOff, href: to('with', 'repaid')},
        {name: 'Saved', kind: 'savings', amount: saved, href: toCategory(SAVINGS, pay)}].filter(part => part.amount > 0);
    const count = incomeIn(book, pay).length;
    return html`${heading(c, 'In and out')}${stepper(book, pay, 'flow')}
        ${top(html`${headline(about(moneyIn), 'came in')}
            ${lead(book.start && pay.cut ? 'since ' + shortDay(pay.start) : pay === book.pay && isWaitingForPay(book) ? stillWaiting : change < 0 ? html`<strong class="over">${shortBy(change)} more</strong> went off your account` : html`<strong class="yours">${whole(change)}</strong> of it is left`)}
            ${(moneyIn > 0 || parts.length > 0) && moneyBar({total: moneyIn + withCard + fromPots, parts})}
            <div class="claims">${count > 0 && goRow(to('income'), 'Came in', '', small(plural(count, 'payment')), place('income'))}
                ${withCard > 0 && goRow(to('with', 'card'), 'With your card', '', about(withCard), place('have'))}
                ${fromPots > 0 && goRow(to('with', 'pots'), 'From savings', '', about(fromPots), place('have'))}
                ${parts.map(({name, kind, amount, href}) => goRow(href, name, '', about(amount), place(kind)))}</div>`, place('flow'))}
        <div class="split"><div>
            ${leftOut.length > 0 && block(leftOut.map(left => goRow(toCategory(left.name, pay), left.name, '', about(left.moneyOut || left.moneyIn), face(left.name))), 'Not counted')}
        </div><div>
            ${history.length > 1 && block(bars(history.map(h => ({pay: h.pay, values: [h.moneyIn, h.moneyOut]})), pay, p => link('flow', {pay: p.start}), ['In', 'Out']), 'Per payday')}
        </div></div>`;
}

/** Every payment in or out that went over one of your other accounts, or that paid off your card. show says which. */
export function paidWith(c) {
    const {book, params} = c, pay = findPay(book, params.pay), rows = book.parts.filter(row => isIn(pay, row.date)), {withCard, fromPots, paidOff} = flowIn(book, pay);
    const own = rows.filter(row => row.amount < 0 && book.counts(row)), moved = savedIn(book, pay) < 0 ? rows.filter(row => !row.account && isSavings(row)) : [];
    const [name, total, list] = {
        pots: ['From savings', fromPots, rows.filter(row => (own.includes(row) && row.account && row.account !== CARD) || moved.includes(row))],
        repaid: ['Paid off your card', paidOff, rows.filter(row => !row.account && isPaidOff(book, row))],
    }[params.show] ?? ['With your card', withCard, own.filter(row => row.account === CARD)];
    return html`${heading(c, name)}${stepper(book, pay, 'with', {show: params.show})}
        ${top(headline(about(total), params.show === 'repaid' ? 'paid' : params.show === 'pots' ? 'used' : 'spent'), place(params.show === 'pots' ? 'savings' : 'card'))}
        ${block(list.length ? fold(list.map(row => anyPayment(c, row, shortDay(row.date)))) : nothingHere, 'Payments')}`;
}

const isBill = (book, category, pay) => budgetsFor(book, pay).some(b => b.fixed && same(b.category, category));
const isOther = (...it) => !isBill(...it);

/** What went to one kind of category, and how much that was at every payday. */
const spentOn = (book, pay, isKind) => spendingIn(book, pay).categories.filter(item => isKind(book, item.category, pay));
const perPayday = (book, pay, spent) => spendingIn(book, pay).history.map(h => ({pay: h.pay, values: [sum(spent(book, h.pay), item => item.spent)]}));

/** Categories with a bar behind each, so you see at once which one is big. */
const categoryRows = (categories, pay, count, show = 'spent') => categories.length ? fold(categories.map(item => html`<a class="line" href="${toCategory(item.category, pay, show)}">
    ${face(item.category)}<span class="line-main"><span class="line-top"><span class="line-name">${item.category === UNSORTED ? 'Not sorted yet' : item.category}</span><span class="line-amount">${about(item.spent)}</span></span>
    ${gone(item.spent * 100 / categories[0].spent, 'spent ' + item.category, true)}</span></a>`), count) : nothingHere;

// ---------- What one part of a chart is made of ----------

/** What came in on your current account. Money back on your card, or interest in your savings, is not in it. */
const incomeIn = (book, pay) => book.cash.filter(row => row.amount > 0 && isIn(pay, row.date) && book.counts(row));

/** Everything that came in: which payments, and how it compares with other paydays. */
export function income(c) {
    const {book, params} = c;
    const pay = findPay(book, params.pay);
    const rows = incomeIn(book, pay).sort((a, b) => b.amount - a.amount);
    const {history, leftOut} = spendingIn(book, pay);
    return partOf(c, pay, 'income', {name: 'Came in', word: plural(rows.length, 'payment'), title: 'Payments', total: sum(rows, row => row.amount),
        list: rows.length ? fold(rows.map(row => anyPayment(c, row, shortDay(row.date)))) : nothingHere,
        history: history.map(h => ({pay: h.pay, values: [h.moneyIn]})),
        more: leftOut.filter(left => left.moneyIn).map(left => goRow(toCategory(left.name, pay, 'in'), left.name, '', about(left.moneyIn), face(left.name)))});
}

/** What went to everything except bills, and what went to things that are not in your plan at all. */
export const others = c => part(c, 'others', 'Besides bills', (book, pay) => spentOn(book, pay, isOther));
export const unplanned = c => part(c, 'unplanned', 'Without a budget', (book, pay) => budgetsIn(book, pay).unbudgeted, 'own');

function part(c, page, name, spent, show) {
    const pay = findPay(c.book, c.params.pay);
    const categories = spent(c.book, pay);
    return partOf(c, pay, page, {name, word: 'spent', title: 'Where it went', total: sum(categories, item => item.spent), list: categoryRows(categories, pay, undefined, show), history: perPayday(c.book, pay, spent)});
}

const partOf = (c, pay, page, {name, word, title, total, list, history, more = []}) => html`${heading(c, name)}${stepper(c.book, pay, page)}${top(headline(about(total), word), place(page === 'others' ? 'budgets' : page))}
    <div class="split"><div>${block(list, title)}${more.length > 0 && block(more, 'Not counted')}</div>
        <div>${history.length > 1 && block(bars(history, pay, p => link(page, {pay: p.start})), 'Per payday')}</div></div>`;

// ---------- One category: everything about it in one place ----------

export function category(c) {
    const {book, params} = c;
    const pay = findPay(book, params.pay);
    if (same(params.name ?? '', SAVINGS)) return putAway(c, pay);
    const name = existingSpelling(book, params.name ?? ''); // the address can still have its old name
    const budget = budgetsFor(book, pay).find(b => covers(b, name));
    // Groceries with hair products in it is still called Groceries, so then you mean the whole budget. Unless you tapped what went to groceries only.
    const isWhole = params.together || (budget?.inside && same(name, budget.category) && !params.show);
    if (budget && isShared(budget)) return isWhole ? together(c, pay, budget) : sharing(c, pay, budget, name);
    const rows = book.parts.filter(row => same(row.category, name));
    const here = rows.filter(row => isIn(pay, row.date));
    const onlyIn = !budget && rows.length > 0 && rows.every(row => row.amount > 0);
    const line = everydayIn(book, pay).find(other => covers(other.budget, name)) ?? null;
    const bills = budget?.fixed ? billsIn(book, pay).filter(bill => bill.budget.id === budget.id) : [];
    const toPay = pay === book.pay && bills.find(isOpen);
    const address = {name, show: params.show};
    return html`${heading(c, name, budget ? editButton(book, budget) : line ? edit(toRepay(book, pay), 'what you pay off') : renameButton(name))}${stepper(book, pay, 'category', address)}
        ${top(html`${line?.repays ? topOfCard(c, pay, line) : line ? topOfBudget(c, pay, line, here) : budget ? topOfBill(c, pay, bills, here) : topOfRest(c, name, here, onlyIn)}
            ${toPay && buttons(html`<button type="button" data-open="entry" data-bill="${budget.id}" data-due="${toPay.due ?? ''}">I paid this</button>`)}
            ${line && !line.repays && pay === book.pay && buttons(html`<button type="button" class="quiet" ${putInside(budget)}>Add a budget inside it</button>`)}
            ${!budget && !line && !onlyIn && !isOut(book, name) && buttons(html`<button type="button" class="quiet" data-open="budget" data-category="${name}">Set a budget</button>`)}
            <div class="claims">${line?.repays && partsOf(book, pay, line)}${book.card && same(name, book.card.category) && cardRow(book)}</div>`, face(name))}
        ${whatWent(c, pay, {line, here, history: historyOf(book, name, onlyIn, pay), address})}`;
}

/** What you put away in one stretch. What it is all for has its own tab. */
function putAway(c, pay) {
    const {book} = c;
    const saved = savedIn(book, pay), pots = openPots(book), plan = sum(pots, pot => thisTime(pot, pay).amount);
    const here = book.rows.filter(row => isSavings(row) && isIn(pay, row.date));
    const history = spendingIn(book, pay).history.map(h => ({pay: h.pay, values: [Math.max(0, savedIn(book, h.pay))]}));
    const plans = pay === book.pay && pots.map(pot => openRow(html`data-open="budget" data-type="saving" data-id="${pot.id}" data-pay="${pay.start}"`, pot.name, '', pot.monthly ? about(pot.monthly) : small('Nothing'), face(pot.name)));
    return html`${heading(c, SAVINGS)}${stepper(book, pay, 'category', {name: SAVINGS})}
        ${top(html`${saved < 0 ? headline(about(-saved), 'taken out') : headline(about(saved), 'saved')}${lead(plan > 0 && `of ${whole(plan)} planned`)}
            ${pay === book.pay && buttons(html`<button type="button" data-open="entry" data-kind="move">Move money</button>`)}`, face(SAVINGS))}
        ${whatWent(c, pay, {here, history, address: {name: SAVINGS}, first: plans?.length > 0 && block(plans, 'What you plan to put away')})}`;
}

/** Hair products are a part of your groceries: this is how they get in there. */
const putInside = (budget, was) => html`data-open="inside" data-id="${budget.id}" ${was && html`data-was="${was}"`}`;

/** What is in a budget. For one with its own name the last row is what is left for that. */
function whatIsIn(c, pay, budget, line) {
    const names = membersOf(budget), row = (part, name) => goRow(toCategory(part.category, pay, part.over > 0 ? '' : budget.inside && 'spent'), name, '', howMuch(part), face(part.category));
    if (budget.inside) return block(html`${line.parts.slice(1).map(part => row(part, part.category))}${row(line.parts[0], 'Everything else')}`, 'What is in it', pay === c.book.pay && add(putInside(budget), 'a budget inside it'));
    const share = ({2: 'Half', 3: 'A third', 4: 'A quarter'}[names.length] ?? 'An even share') + ' is ' + about(line.limit / names.length);
    return block(line.parts.map(part => row(part, part.category)), 'Who used what', share);
}

/** A budget that categories share: how much is left for all of them, and who used what. */
function together(c, pay, budget) {
    const {book} = c;
    const line = everydayLine(book, budget, pay);
    const names = membersOf(budget);
    const here = book.parts.filter(row => covers(budget, row.category) && isIn(pay, row.date));
    const each = names.map(name => historyOf(book, name, false, pay));
    const history = each[0].map(({pay}, i) => ({pay, values: [sum(each, one => one[i].values[0])]}));
    const address = {name: budget.category, together: 'yes'};
    return html`${heading(c, line.name, editButton(book, budget))}${stepper(book, pay, 'category', address)}
        ${top(topOfBudget(c, pay, line, here), face(budget.category))}
        ${whatWent(c, pay, {line, here, history, address, note: row => ' \u00b7 ' + row.category, first: whatIsIn(c, pay, budget, line)})}`;
}

/** One of the categories that share a budget: its own payments, and what is left for all of them. */
function sharing(c, pay, budget, name) {
    const {book, params} = c;
    const line = everydayLine(book, budget, pay);
    const here = book.parts.filter(row => same(row.category, name) && isIn(pay, row.date));
    const others = membersOf(budget).filter(other => !same(other, name)), {spent, most, over} = line.parts.find(part => same(part.category, name));
    const isPart = budget.inside && !same(name, budget.category), left = most - spent;
    const isOver = over > 0 && !params.show; // that is the number you tapped
    const says = isOver ? `You spent ${about(spent)} of ${whole(most)}.` : most ? html`of ${whole(most)}. ${over > 0 ? html`<strong class="over">${about(over)} over.</strong>` : html`<strong>${whole(left)} left.</strong>`}`
        : isPart ? `Part of ${line.name}` : budget.inside ? `Without ${listOf(others)}` : `Shares ${whole(line.limit)} with ${listOf(others)}`;
    return html`${heading(c, name, !budget.inside || pay !== book.pay ? renameButton(name) : isPart ? edit(putInside(budget, name), name) : editButton(book, budget))}${stepper(book, pay, 'category', {name, show: params.show})}
        ${top(html`${isOver ? headline(about(over), 'over', 'over') : headline(about(inAndOut(here).moneyOut), 'spent')}${lead(says)}${most && gauge(spent * 100 / most, name, [], over > 0)}
            <div class="claims">${budgetLine(c, pay, line)}</div>`, face(name))}
        ${whatWent(c, pay, {here, history: historyOf(book, name, false, pay), address: {name, show: params.show}})}`;
}

/** Without a budget of its own there is nothing else to change about a category. */
const renameButton = name => [UNSORTED, INTEREST].some(own => same(own, name)) ? '' : pill(html`data-open="rename" data-category="${name}"`, 'Rename', 'Rename ' + name);

/** A bill on a fixed day can go off twice before payday. Only then the drawer has to ask which one. */
const editButton = (book, budget) => edit(html`data-open="budget" data-id="${budget.id}"
    ${billsIn(book, book.pay).filter(bill => bill.budget.id === budget.id && !bill.paid).length < 2 && html`data-pay="${book.pay.start}"`}`, budget.fixed ? 'this bill' : 'this budget');

/**
 * The number, the sentence and the bar of a budget. It opens with what is left, or with what you
 * spent if that is the number you tapped. For an earlier payday it is always what you spent.
 */
function topOfBudget({book, now, params}, pay, line, here) {
    const {budget, byDay, once, skipped, begun} = line;
    const current = pay === book.pay;
    const first = ['spent', 'own'].includes(params.show) || !current || skipped ? 'spent' : line.over ? 'over' : 'left';
    const paid = inAndOut(params.show === 'own' ? here.filter(row => !paidFrom(row)) : here).moneyOut;
    const aDay = byDay ? ' a day' : '';
    const limit = whole(line.limit) + (!current ? '' : once !== null ? `, just this time. Usually ${whole(line.usual)}${aDay}` : budget.only ? ', only this payday' : '');
    const says = skipped ? ['Left out this time.'] : !begun ? [`Starts ${shortDay(line.from)}${byDay ? `, at ${whole(line.aDay)} a day` : ''}.`] : [
        first === 'over' ? `You spent ${about(line.spent)} of ${limit}.` : `of ${limit}.`,
        first === 'spent' && (line.over ? html`<strong class="over">${about(line.over)} over.</strong>` : current ? html`<strong>${whole(line.left)} left.</strong>` : whole(line.left) + ' was not used.'),
        current && !line.over && howItGoes(book, now, line)];
    return html`${first === 'left' ? headline(whole(line.left), 'left') : first === 'over' ? headline(about(line.over), 'over', 'over')
            : headline(about(params.show ? paid : line.spent), 'spent')}
        ${lead(inOne(says.filter(Boolean)))}
        ${!byDay && begun && !skipped && html`<div class="gauge">${meter(line, budget.category, current)}${hasToday(line, current) && html`<span class="today" style="left:clamp(1.25rem, ${line.timePercent}%, 100% - 1.25rem)">today</span>`}</div>`}`;
}

const inOne = ([first, ...more]) => more.length ? html`${first}${more.map(text => html` ${text}`)}` : first;

/** A budget by the day is always next to its plan. Any other only says something if it goes too fast. */
function howItGoes(book, now, line) {
    if (!line.byDay) return line.tooFast && html`<strong class="over">Going too fast.</strong> ${warnings(book, now).find(w => w.budget === line.budget.id && !w.part)?.text}`;
    const plan = dailyPlan(book, line);
    return plan.counted > 0 && html`<strong class="${plan.ahead < 0 ? 'over' : ''}">${plan.ahead === 0 ? 'Exactly on plan' : about(Math.abs(plan.ahead)) + (plan.ahead < 0 ? ' over' : ' under') + ' your plan'}.</strong>${
        plan.daysLeft > 0 && ` From here ${whole(plan.fromHere)} a day.`}`;
}

/** The same for a bill: what is still to pay, or what you paid. It can be there twice before payday. */
function topOfBill({book, params}, pay, bills, here) {
    const {today} = book;
    const current = pay === book.pay;
    const open = bills.filter(isOpen);
    const says = bills.map(bill => bill.skipped ? 'Left out this time.' : bill.paid ? bill.paidOn && `Paid on ${day(bill.paidOn, today)}.`
        : `${open.length > 1 ? about(bill.left) + (current ? ' is due' : ' was due') : current ? 'Due' : 'It was due'} ${bill.due ? day(bill.due, today) + (current ? ', ' + when(bill.due, today) : '') : 'right after payday'}.${bill.spent ? ` You paid ${about(bill.spent)}.` : ''}`);
    if (current && open[0]?.once != null) says.push(`Just this time. Usually ${about(open[0].usual)}.`);
    if (bills[0]?.budget.only) says.push('Only this payday.');
    return html`${open.length && params.show !== 'spent' ? headline(about(sum(open, bill => bill.left)), current ? 'to pay' : 'not paid') : headline(about(inAndOut(here).moneyOut), 'paid')}
        ${lead(says.filter(Boolean).join(' '))}`;
}

/** The same for a category that is not in your plan. */
function topOfRest({book, params}, name, here, onlyIn) {
    const {moneyIn, moneyOut} = inAndOut(here);
    if (isOut(book, name)) {
        const all = [[about(moneyOut), 'went out'], [about(moneyIn), 'came in']];
        const [first, second] = params.show === 'in' || !moneyOut ? all.toReversed() : all;
        return html`${headline(...first)}${lead(`${moneyIn && moneyOut ? second.join(' ') + '. ' : ''}It does not count in your totals.`)}`;
    }
    if (onlyIn) return headline(about(moneyIn), 'came in');
    const usual = usualSpending(book).perMonth(name), saved = sum(here.filter(paidFrom), row => Math.max(0, -row.amount)), isOwn = params.show === 'own' && saved > 0;
    return html`${headline(about(isOwn ? moneyOut - saved : moneyOut), 'spent')}${lead([saved > 0 && (isOwn ? `And ${about(saved)} from savings.` : `${about(saved)} of it from savings.`), usual !== null && `Lately about ${whole(usual)} a month.`].filter(Boolean).join(' '))}`;
}

/**
 * The rest of these pages: the payments, and how it was at other paydays.
 * @param first what goes before the payments
 * @param note  what to say about a payment, next to its day
 * @param address what is in the address of this page besides the payday, for the bars
 */
const whatWent = (c, pay, {line = null, here, history, address, first = '', note = () => ''}) => html`<div class="split"><div>${first}
        ${line?.byDay && line.begun && !line.skipped && byDay(c.book, line)}
        ${here.length > 0 && block(html`${fold(here.map(row => paymentLine(c, row, day(row.date, c.book.today) + note(row))))}${line && notCounted(line)}`, 'Payments')}</div><div>
        ${history.length > 1 && history.some(h => h.values[0]) && block(bars(history, pay, p => link('category', {...address, pay: p.start})), 'Per payday')}</div></div>`;

/** Which of these payments the budget leaves alone. */
const notCounted = ({small, earlier, from, skipped, repays, fromSavings}) => !skipped && !repays && notice([
    fromSavings > 0 && `${about(fromSavings)} from savings does not count.`,
    earlier > 0 && `${about(earlier)} before ${shortDay(from)} does not count.`,
    small.length > 0 && `${plural(small.length, 'small buy')}, ${about(sum(small, row => -row.amount))}${small.length > 1 ? ' together' : ''}, ${small.length === 1 ? 'does' : 'do'} not count.`,
].filter(Boolean).join(' '));

/** A budget you follow by the day: the line you walk next to the line you planned. */
function byDay(book, line) {
    const plan = dailyPlan(book, line);
    if (!plan.counted) return '';
    return block(html`${pace(plan)}${rest('Show every day', html`<table>
        <thead><tr><th>Day</th><th class="number">Spent</th><th class="number">So far</th><th class="number">Plan</th></tr></thead>
        <tbody>${plan.list.slice(0, plan.counted).map(d => html`<tr><td>${day(d.date, book.today)}</td><td class="number">${rand(d.spent)}</td>
            <td class="number">${rand(d.soFar)}</td><td class="number">${rand(d.plan)}</td></tr>`)}</tbody></table>`)}`, `Next to ${whole(line.aDay)} a day`);
}

// ---------- Every payment ----------

export function payments(c) {
    const {book, params, search} = c;
    if (!book.rows.length) return html`${heading(c, 'Payments')}${top(html`${lead('Nothing here yet. Add what you spend, or start with your statement.')}
        ${buttons(html`<button type="button" data-open="import">Add my statement</button>`)}`)}`;
    const option = (name, text) => html`<label class="chip"><input type="checkbox" name="${name}" ${search[name] && html`checked`}><span>${text}</span></label>`;
    return html`${heading(c, 'Payments')}${stepper(book, findPay(book, params.pay), 'payments')}
        <form class="block fields search" role="search"><input type="search" name="text" placeholder="Shop, category or amount" aria-label="Search payments" value="${search.text}">
            <div class="chips">${option('big', 'Biggest first')}${option('all', 'All paydays')}</div></form>
        <div id="found">${foundPayments(c)}</div>`;
}

/** The list itself. app.js draws only this again while you type. */
export function foundPayments(c) {
    const {book, params, search} = c;
    const pay = findPay(book, params.pay);
    const wanted = normalise(search.text), isNumber = readAmount(search.text) !== null; // the bank's own text is full of numbers that are no amounts
    const fits = book.rows.filter(row => !wanted || [row, ...inParts(row)].some(one => isAmount(one.amount, search.text)) || [!isNumber && row.text, title(book, row), categoryLabel(row)].some(text => text && normalise(text).includes(wanted)));
    const here = search.all ? fits : fits.filter(row => isIn(pay, row.date)), isElsewhere = !here.length && fits.length > 0 && Boolean(wanted);
    const rows = isElsewhere ? fits : here; // you look for something, so it is no use to say that it is not here
    const out = list => inAndOut(list.flatMap(inParts).filter(book.counts)).moneyOut;
    if (!rows.length) return block(nothing(wanted ? 'Nothing like that.' : 'No payments in these days.'));
    const found = list => block(list, plural(rows.length, 'payment') + (isElsewhere ? ' at other paydays' : ''), about(out(rows)) + ' out');
    if (search.big) {
        return found(rows.toSorted((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).map(row => anyPayment(c, row, shortDay(row.date))));
    }
    // A day with one payment does not need a total: that would be the same number twice.
    return found([...Map.groupBy(rows, row => row.date)].map(([date, list]) => html`<div class="day">
        <h3><span>${day(date, book.today)}</span>${list.length > 1 && out(list) > 0 && html`<span>${rand(out(list))}</span>`}</h3>
        ${list.map(row => anyPayment(c, row))}</div>`));
}

// ---------- Budget: what is left of it? ----------

export function budget(c) {
    const {book, now, params} = c;
    const pay = findPay(book, params.pay);
    const here = pay === book.pay;
    const data = budgetsIn(book, pay);
    const left = data.unplanned; // what came in, minus the plan and what went out next to it
    const inBills = here ? (now.toPay.length ? withWord(about(now.billsTotal), 'to pay') : small(data.bills.length ? 'All paid' : 'None yet')) : withWord(about(sum(spentOn(book, pay, isBill), item => item.spent)), 'paid');
    const ways = block(html`${goRow(link('bills', {pay: pay.start}), 'Bills', '', inBills, place('bills'))}
        ${data.unbudgeted.length > 0 && goRow(link('unplanned', {pay: pay.start}), 'Without a budget', '', withWord(about(sum(data.unbudgeted, item => item.spent)), 'spent'), place('unplanned'))}
        ${here && cardRow(book)}
        ${here ? goRow('#/ahead', 'Plan ahead', '', book.coming[0] ? small('from ' + startOf(book.coming[0])) : '', place('ahead'))
            : !(book.start && pay.cut) && openRow(html`data-open="working" data-pay="${pay.start}"`, 'The whole plan', '', left < 0 ? withWord(shortBy(left), 'too much', 'over') : withWord(whole(left), 'not planned'), place('together'))}`);
    if (here && !data.everyday.length && !isWaitingForPay(book)) {
        return html`${stepper(book, pay, 'budget')}${top(html`<h1>No budgets yet</h1>${lead('Say what something may cost until payday, and you see what is left of it.')}
            ${buttons(html`<button type="button" data-open="budget" data-kind="everyday">Add a budget</button>`)}`)}${ways}`;
    }
    return html`<h1 class="hidden">Budget</h1>${stepper(book, pay, 'budget')}
        ${top(topOfBudgets(c, pay, data))}
        ${(here || data.everyday.length > 0) && block(data.everyday.map(line => budgetLine(c, pay, line)), 'Your budgets', here && add(html`data-open="budget" data-kind="everyday"`, 'a budget'))}${ways}`;
}

/** What is left in your budgets. For an earlier payday: how much of them you did not use. */
function topOfBudgets({book, now}, pay, {everyday}) {
    const lines = everyday.filter(line => !line.skipped);
    const limit = sum(lines, line => line.repays ? line.spent + line.left : line.limit); // you can pay off more than you planned, and that is never too much
    // The two ends always make the number above them: a budget with too much spent in it has nothing left, and it is all used.
    const bar = rest => limit > 0 && gauge(100 - rest * 100 / limit, 'budgets', [['Used', whole(limit - floorRand(rest))], ['Budget', whole(limit)]], rest < 0);
    if (pay !== book.pay) {
        const rest = limit - sum(lines, line => line.spent);
        if (!limit) return lead('You had no budgets in these days.');
        return html`${rest < 0 ? headline(about(-rest), 'over', 'over') : headline(whole(rest), 'not used')}${bar(rest)}`;
    }
    const left = headline(whole(now.setAside), 'left', '', html`data-count="${floorRand(now.setAside)}" data-part="budgets ${pay.start}"`);
    if (isWaitingForPay(book)) return html`${left}${lead(stillWaiting)}${iWasPaid}`;
    return html`${left}
        ${lead(now.afterBills < 0 ? html`but you are <strong class="over">${shortBy(now.afterBills)} short</strong> for your bills`
            : now.free < 0 ? html`<strong class="over">${shortBy(now.free)} more</strong> than you have after bills` : 'for ' + plural(daysBetween(book.today, pay.end), 'day'))}${bar(now.setAside)}`;
}

// ---------- Plan ahead ----------

/** The paydays you can already plan and what is left of each, and everything that is not as usual. */
export function ahead(c) {
    const {book} = c;
    const paydays = book.coming.map(pay => {
        const {left} = planFor(book, pay);
        return goRow(link('planning', {pay: pay.start}), stretch({...pay, known: true, guessed: false}), pay.guessed ? 'Estimated payday' : '', left < 0 ? withWord(shortBy(left), 'too much', 'over') : whole(left));
    });
    const hasPlan = book.budgets.length > 0 || book.incomes.length > 0, changes = changesIn(book).map(change => changeLine(book, change));
    return html`${heading(c, 'Plan ahead')}
        <div class="split"><div>
            ${block(paydays.length ? fold(paydays) : nothing('Add your next payday to plan it.'), 'Paydays', add(html`data-open="paydays"`, 'a payday'), paydays.length > 0 && 'What is not planned yet. Every payday starts as a copy of your plan now.')}
        </div><div>
            ${hasPlan && block(changes.length ? fold(changes, 3) : nothing('Every payday is the same so far.'), 'Changes', add(html`data-open="pick-budget"`, 'a change, just once'))}
        </div></div>`;
}

function changeLine(book, {type, record, pay, key, scope, label, due, only, starts, stops, regrouped, once, from, skip, usual, amount, was}) {
    const aDay = record.perDay ? ' a day' : '';
    const words = only ? `Only this time, ${whole(amount)}${aDay}` : stops ? 'Stops' : regrouped ? `${isShared(record) ? 'Shared from then on' : 'Not shared any more'}, ${whole(amount)}${aDay}` : starts ? `Starts, ${whole(amount)}${aDay}`
        : scope ? `${whole(amount)}${aDay}, was ${whole(was)}` : skip ? (type === 'budget' && hasMinimum(book, record, pay) ? 'Only the minimum' : 'Left out')
        : [once !== null && `${whole(once)}${aDay}, usually ${whole(usual)}`, from && 'Starts ' + shortDay(from)].filter(Boolean).join(' \u00b7 ');
    return html`<button type="button" class="line go" data-open="budget" data-type="${type}" data-id="${record.id}" ${scope ? html`data-pay="${pay.start}" data-scope="on"` : key ? html`data-key="${key}" data-scope="once"` : ''}>
        ${faceOf(type, record)}<span class="line-main"><span class="line-name">${nameOf(record)}</span><span class="line-note">${words}</span></span>
        <span class="line-note">${due ? label : label[0].toUpperCase() + label.slice(1)}</span></button>`;
}

/**
 * The plan for a payday that still has to come. It starts as a copy of how things are now, and
 * every row in it can be changed: just for that payday, or from then on. The parts of the bar are
 * the rows under it, and each opens to show what is in it.
 */
export function planning(c) {
    const {book, params} = c;
    const pay = book.coming.find(other => other.start === params.pay) ?? book.coming[0];
    if (!pay) return ahead(c); // nothing to plan before the app knows a next payday
    const {incomes, savings, bills, everyday, moneyIn, inBills, inBudgets, inSavings, left} = planFor(book, pay);
    const open = (type, record) => html`data-open="budget" data-type="${type}" data-id="${record.id}" data-pay="${pay.start}"`;
    const row = item => openRow(item.repays ? toRepay(book, pay) : open(item.type, item.record), html`${item.name ?? nameOf(item.record)}${news(item) && html` <small class="once">${news(item)}</small>`}`,
        item.note, item.skipped ? small('Left out') : about(item.amount));
    const adds = (type, kind = '') => html`data-open="budget" data-type="${type}" data-kind="${kind}" data-pay="${pay.start}"`;
    const group = (name, kind, amount, items, text, adding) => {
        const changed = items.filter(item => item.skipped || news(item)).length;
        return foldRow(name, about(amount), html`${items.map(row)}
            <button type="button" class="quiet under" ${adding}>${icon(ICONS.plus)}${text}</button>`, place(kind), '', changed > 0 && plural(changed, 'change'));
    };
    return html`${heading(c, 'Plan', pill(html`data-open="paydays"`, 'Paydays'))}${stepper(book, pay, 'planning')}
        ${top(html`${left < 0 ? headline(shortBy(left), 'too much', 'over') : headline(whole(left), 'not planned')}
        ${lead(`${pay.guessed ? 'Estimated payday' : 'Payday'} ${when(pay.start, book.today)}`)}
        ${pay.guessed && notice('Going by your other paydays. Your plan moves along when you set the real day.', false, pill(html`data-open="paydays"`, 'Set it'))}
        ${moneyBar({open: html`data-open="working" data-pay="${pay.start}"`, total: moneyIn, parts: [
            {kind: 'bills', amount: inBills}, {kind: 'budgets', amount: inBudgets}, {kind: 'savings', amount: inSavings}]})}
        <div class="claims">
            ${group('Comes in', 'income', moneyIn, incomes.map(item => ({type: 'income', ...item, skipped: thisTime(item.record, pay).skip})), 'Add income', adds('income', 'everyday'))}
            ${group('Bills', 'bills', inBills, bills.map(bill => ({type: 'budget', record: bill.budget, amount: bill.expected, was: bill.was, skipped: bill.skipped, note: bill.due && shortDay(bill.due)})), 'Add a bill', adds('budget', 'bill'))}
            ${group('Budgets', 'budgets', inBudgets, everyday.map(line => ({type: 'budget', record: line.budget, repays: line.repays, amount: line.limit, was: line.was, now: line.aDay ?? line.limit, skipped: line.skipped,
                note: !line.skipped && [line.byDay && whole(line.aDay) + ' a day', line.from > pay.start && 'from ' + shortDay(line.from)].filter(Boolean).join(', ')})), 'Add a budget', adds('budget', 'everyday'))}
            ${group('Savings', 'savings', inSavings, savings.map(item => ({type: 'saving', name: item.record.name, ...item, skipped: thisTime(item.record, pay).skip})), 'Add savings', html`data-open="pot"`)}</div>`)}`;
}

/** "new", or "was R900": what is not the same as it was at the payday before. */
const news = ({amount, now = amount, was, skipped}) => skipped ? '' : was === null ? 'new' : Math.abs(was - now) < 100 ? '' : was === 0 ? 'was left out' : 'was ' + about(was);

// ---------- Your credit card: when is it paid off? ----------

/**
 * What you owe, and how the repayments in your plan slice it down. Only the big number is certain:
 * it is what you said, minus what you paid since. The rest is worked out, see card.js.
 */
export function card(c) {
    const {book} = c, {card} = book;
    if (!card) {
        return html`${heading(c, 'Credit card')}${top(html`${lead('Say what you owe and what your limit is. You see how your repayments bring it down, and when it is paid off.')}
            ${buttons(html`<button type="button" data-open="card">Add my card</button>`)}`)}`;
    }
    const {forCard} = c.now, {steps, date, interest} = cardAhead(book, null, forCard), owes = card.owed > 0, over = card.owed - card.limit, minimum = nextMinimum(book);
    const paid = inAndOut(card.moves.filter(row => row.account !== CARD && isIn(book.pay, row.date))).moneyOut, {withCard} = flowIn(book, book.pay);
    return html`${heading(c, 'Credit card', edit(html`data-open="card"`, 'your credit card'))}
        ${top(html`${headline(about(card.owed), 'owed', '', html`data-count="${roundRand(card.owed)}" data-part="card"`)}
            ${lead(!owes ? 'Paid off.' : over > 0 ? html`<strong class="over">${shortBy(over)} over</strong> your limit of ${whole(card.limit)}` : `of your ${whole(card.limit)} limit`)}
            ${owes && stairs(card.owed, steps, book.today)}
            ${buttons(html`${owes && iPaidSome}<button type="button" class="${owes ? 'quiet' : ''}" data-open="entry" data-kind="out" data-from="${CARD}">I bought something</button>`)}`, place('card'))}
        ${daysBetween(card.from, book.today) >= OLD_CARD && notice(`Counted from what you said on ${shortDay(card.from)}. Does your bank say something else?`, false, pill(html`data-open="card"`, 'Update'))}
        ${owes && leftBehind(book, steps, date)}
        ${block(html`${owes && openRow(html`data-open="paid-off"`, 'Paid off', '', date ? dayOrMonth(book, date) : small('Not with this plan'))}
            ${minimum && minimumRow(minimum.pay, minimum, minimum.left, 'Next minimum')}
            ${owes && openRow(html`data-open="interest"`, 'Interest', '', date ? withWord(about(interest), 'until then') : withWord(about(interestOver(card, card.owed, 30)), 'a month'))}
            ${forCard > 0 && openRow(html`data-open="kept-card"`, 'Kept for what you bought', '', about(forCard))}
            ${goRow(toCategory(card.category, null, 'paid'), 'Paid since payday', '', about(paid))}
            ${withCard > 0 && goRow(link('with', {show: 'card'}), 'Bought since payday', '', about(withCard))}`)}
        ${owes && repayments(book, steps)}`;
}
/** Your plan leaves a little behind, and paying off only the minimum of that takes years. */
function leftBehind(book, steps, date) {
    const step = steps.find(({pay, planned, amount, owed}) => planned > 0 && owed > 0 && owed < amount / 4 && [book.pay, ...book.coming].includes(pay));
    return step && !(date && daysBetween(step.date, date) < SOON_AFTER) && notice(`After ${shortDay(step.date)} only ${about(step.owed)} is left. Pay that too and you are done.`, false, pill(toRepay(book, step.pay), 'Change'));
}
const SOON_AFTER = 62; // days
const OLD_CARD = 14; // days
export const FAR = 300; // days: after that the month says enough

/** "19 Feb", or "June 2030" */
export const dayOrMonth = (book, date) => daysBetween(book.today, date) < FAR ? shortDay(date) : monthLong(monthOf(date));

/** Opens the drawer with what you plan to pay off at this payday, or to plan something for it. */
export function toRepay(book, pay) {
    const budget = budgetOfCard(book, pay);
    return html`data-open="budget" data-pay="${pay.start}" ${budget ? html`data-id="${budget.id}"` : html`data-category="${book.card.category}"`}`;
}

/** What goes off at every payday you know of. A tap changes the plan for that one. */
function repayments(book, steps) {
    const known = [book.pay, ...book.coming];
    const later = steps.find(step => !known.includes(step.pay));
    const left = step => step.owed ? 'leaves ' + about(step.owed) : 'pays it off';
    const note = step => step.planned < step.amount ? 'The minimum, ' + left(step)
        : start(left(step)) + (step.planned - step.amount >= 100 ? `, with ${whole(step.planned - step.amount)} to spare` : '');
    // What you planned for after it is paid off is money you get back.
    const free = later ? [] : book.coming.filter(pay => !steps.some(step => step.pay === pay)).map(pay => ({pay, planned: plannedOff(book, pay)})).filter(item => item.planned > 0);
    return block(html`${fold([
        ...steps.filter(step => step !== later && known.includes(step.pay)).map(step => openRow(toRepay(book, step.pay), step.pay === book.pay ? 'Before ' + endOf(book.pay) : start(startOf({...step.pay, start: step.date})), note(step), about(step.amount))),
        ...free.map(({pay, planned}) => openRow(toRepay(book, pay), start(startOf(pay)), 'Not needed for your card any more', about(planned)))])}
        ${later && openRow(html`data-open="paid-off"`, 'Every payday after that', later.planned ? '' : 'The minimum', about(later.amount))}`, 'What you plan to pay');
}
const start = text => text[0].toUpperCase() + text.slice(1);

/** "19 Feb, with about R463 interest". The slider behind Paid off asks for this again. */
export function paidOff({book, now}, every = null) {
    const {date, interest} = cardAhead(book, every, now.forCard);
    const how = every ? ` at ${whole(every)} every payday` : ' with what you plan now';
    return date ? html`<strong>${dayOrMonth(book, date)}</strong>${how}, and about ${about(interest)} interest`
        : html`<strong>Never</strong>${how}. The interest alone is about ${about(interestOver(book.card, book.card.owed, 30))} a month`;
}

// ---------- Your bank account, savings and card together ----------

const COLUMNS = 6; // more do not fit on a phone, and the rows have them all

/** Everything you have, minus everything you owe. Now, and at every payday if you stick to your plan. */
export function allTogether(c) {
    const {book, now} = c, {saved, owed, total} = allNow(book, now), ahead = allAhead(book, now), [amount, word] = inAll(total);
    return html`${heading(c, 'All together')}
        ${top(html`${headline(amount, word)}
            ${lead(total < 0 ? 'You owe more than you have' : owed > 0 ? 'What you have, minus what you owe' : 'Everything you have')}
            ${ahead.length > 0 && seesaw([{...allNow(book, now), name: 'Now'}, ...ahead.map(one => ({...one, name: one.pay.known ? shortDay(one.pay.end) : monthShort(one.pay.end), says: 'By ' + endOf(one.pay)}))].slice(0, COLUMNS))}`, place('together'))}
        ${isWaitingForPay(book) && notice(stillWaiting)}
        ${block(html`${openRow(html`data-open="have"`, 'On your account', '', whole(now.balance + now.added), place('have'))}
            ${now.toPassOn > 0 && goRow('#/totals', 'Not yours', '', '-' + whole(now.toPassOn), place('others'))}
            ${goRow('#/goal', 'Savings', '', whole(saved), place('savings'))}
            ${owed > 0 && goRow('#/card', 'Credit card', '', withWord(about(owed), 'owed'), place('card'))}`, 'Now')}
        ${ahead.length > 0 && block(fold(ahead.map(({pay, total}) => openRow(html`data-open="together" data-pay="${pay.start}"`, 'By ' + endOf(pay), '', withWord(...inAll(total))))),
            'Just before every payday', '', 'If you use up your budgets and stick to your plan.')}`;
}

// ---------- To sort ----------

export function sort(c) {
    const {book} = c;
    const groups = unsorted(book);
    if (!groups.length) return html`${heading(c, 'To sort')}${top(lead('All sorted. Every payment has a category.'))}`;
    return html`${heading(c, 'To sort')}${block(groups.map(({newest, count, total}) => html`<button type="button" class="line go" data-open="${newest.typed ? 'entry' : 'payment'}" data-id="${newest.id}">
            <span class="line-main"><span class="line-name">${title(book, newest)}</span>
                <span class="line-note">${count === 1 ? day(newest.date, book.today) : count + ' payments, last on ' + shortDay(newest.date)}</span></span>
            <span class="line-amount ${newest.amount > 0 ? 'money-in' : ''}">${count === 1 ? payment(newest.amount) : rand(total)}</span></button>`), 'What were these?', '', 'Payments that look alike are together, so you decide once.')}`;
}

// ---------- Settings ----------

/** One line for everything you can set, with how it is now at the end. */
export function settings(c) {
    const {book, now} = c;
    const next = book.coming[0];
    return html`${heading(c, 'Settings', gear)}
        ${block(html`${switcher('Light or dark', 'theme', [['light', 'Light'], ['dark', 'Dark'], ['auto', 'Auto']], c.theme)}
            ${switcher('How thousands are written', 'thousands', Object.entries(THOUSANDS).map(([how, between]) => [how, `R1${between}000`]), book.thousands)}`, 'How it looks')}
        ${block(html`${openRow(html`data-open="import"`, 'Update from FNB', '', small(now.statementDate ? 'up to ' + shortDay(now.statementDate) : 'no statement yet'), place('update'))}
            ${openRow(html`data-open="paydays"`, 'Paydays', '', small(next ? 'next ' + (next.guessed ? '' : 'on ') + startOf(next) : 'next one not known'), place('ahead'))}
            ${openRow(html`data-open="incomes"`, 'Income', '', small(book.incomes.length > 1 ? book.incomes.length : book.incomes[0]?.category ?? 'nothing yet'), place('income'))}
            ${goRow('#/card', 'Credit card', '', book.card ? withWord(about(book.card.owed), 'owed') : small('none yet'), place('card'))}`, 'Your money')}
        ${block(html`${goRow('#/rules', 'Sorting rules', '', small(book.rules.length), place('payments'))}
            ${goRow('#/totals', 'What counts', '', small(book.leftOut.length ? book.leftOut.length + ' left out' : 'everything'), place('counts'))}`, 'Categories')}
        ${block(html`${doRow('download', 'Save a backup', small('all in one file'), ICONS.download)}
            ${openRow(html`data-open="backup"`, 'Put a backup back', '', small('replaces everything'))}
            ${openRow(html`data-open="erase"`, 'Delete everything', '', small('and start over'))}
            ${c.store.name && doRow('leave', 'Sign out', small('and clear this device'), ICONS.leave)}`, 'Your data', '', c.store.name ? 'Signed in as ' + c.store.name + '. The same on every device.' : 'Only in this browser, for now.')}`;
}

/** The rules, by the category they lead to. */
export function rules(c) {
    const {book} = c;
    const groups = Map.groupBy(book.rules.toReversed(), rule => rule.category);
    const names = [...groups.keys()].sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1);
    const ruleLine = rule => html`<div class="line"><span class="line-main"><span class="line-name raw">${rule.keyword}</span>
        ${rule.amount !== null && html`<span class="line-note">around ${payment(rule.amount)}</span>`}</span>
        ${pill(html`data-do="remove-rule" data-id="${rule.id}"`, 'Delete', 'Delete the rule for ' + rule.keyword, 'danger')}</div>`;
    return html`${heading(c, 'Sorting rules')}
        ${block(names.length ? names.map(name => foldRow(name, small(groups.get(name).length), groups.get(name).map(ruleLine), face(name))) : nothing('No rules of your own yet.'),
            'Your rules', add(html`data-open="rule"`, 'a rule'), 'Words in the bank\u2019s description decide the category. The longest words win.')}
        ${block([...Map.groupBy(Object.entries(KNOWN_SHOPS), ([category]) => book.called(category))].map(([category, all]) => [category, all.flatMap(([, shops]) => shops)]).map(([category, shops]) => foldRow(category, small(shops.length), html`<p class="shops">${shops.join(', ')}</p>`, face(category))), 'Shops the app knows')}`;
}

/** Which categories are in your totals. The ones you left out go first, because those are the news. */
export function totals(c) {
    const {book, now} = c;
    const names = categoryNames(book).filter(name => !same(name, SAVINGS));
    const off = names.filter(name => isOut(book, name)), on = names.filter(name => !isOut(book, name));
    const row = name => html`<button type="button" class="line" role="switch" aria-checked="${isOut(book, name) ? 'false' : 'true'}" data-do="left-out" data-category="${name}">
        ${face(name)}<span class="line-main"><span class="line-name">${name}</span></span><span class="switch" aria-hidden="true"></span></button>`;
    return html`${heading(c, 'What counts')}
        ${top(html`${now.toPassOn > 0 && headline(whole(now.toPassOn), 'not yours')}
            ${lead(now.toPassOn > 0 ? 'You received this for someone else, and have not sent it on yet.' : 'Switch a category off when the money is not yours, like money you receive and send straight on.')}`)}
        ${off.length > 0 && block(off.map(row), 'Left out')}
        ${on.length > 0 && block(on.map(row), 'These count')}`;
}
