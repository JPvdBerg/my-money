// The pages. Each one takes c (the "context": the book and what goes with it, see app.js)
// and returns a piece of HTML.
//
// You go from the outside in. Every tab asks one question, and answers it with one number, one
// picture and a few rows. Everything else is behind those rows:
//
//   Home      Am I OK?              ->  Bills, the Budget tab, what is on your account
//   Spending  Where did it go?      ->  a category, in and out, every payment
//   Budget    What is left of it?   ->  a budget, Bills, what has no budget, the next paydays
//   Goal      How far am I?         ->  when you get there, what you put away this time
//
// A credit card, if you have one, is behind a row on Home and on the Budget tab.
//
// The same three rules everywhere:
//   - The number you tap is the big number on the page it opens.
//   - A list shows the first few. The rest is one tap away.
//   - A tap on a row shows more. Changing something is always a button.

import {html, icon, ICONS} from './html.js';
import {about, floorRand, payment, rand, roundRand, shortBy, sum, whole} from './money.js';
import {addDays, day, daysBetween, monthLong, monthOf, shortDay, when} from './dates.js';
import {billsIn, budgetsIn, changesIn, DAYS_FOR_THE_BANK, dailyPlan, everydayLine, goalDate, goalProgress, historyOf, inAndOut, noSpendDays, planFor, savedIn, savingAhead, spendingIn, unsorted, usualSpending} from './engine.js';
import {budgetsFor, covers, isShared, listOf, membersOf, nameOf, thisTime} from './plan.js';
import {categoryNames, isIn, isWaitingForPay, possiblePay} from './book.js';
import {KNOWN_SHOPS, normalise, SAVINGS, same, shortName, UNSORTED} from './rules.js';
import {warnings} from './warnings.js';
import {bars, claims, moneyBar, pace, ruler, stairs} from './charts.js';
import {budgetOfCard, cardAhead, interestOver, paidOffOn, plannedOff} from './card.js';
import {oldStatement, remark} from './voice.js';

const NEW_PAY_DAYS = 7; // how long Home looks back at the stretch before
const FIRST = 5;        // how many rows of a long list you see at first

/** An address in the app, such as #/spending?pay=2026-06-12 */
export function link(page, params = {}) {
    const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();
    return '#/' + page + (query ? '?' + query : '');
}

/**
 * Wherever you see a category, it leads to the same place.
 * @param show 'spent' or 'in' if that is the number you tap. Without it the page opens with what
 *        is left of a budget, or still to pay of a bill
 */
const toCategory = (name, pay, show) => name === UNSORTED ? '#/sort' : link('category', {name, pay: pay?.start, show});

const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');
const upTo = pay => shortDay(addDays(pay.end, -1));
const stretch = pay => shortDay(pay.start) + ' to ' + upTo(pay);
const findPay = (book, start) => book.pays.find(pay => pay.start === start) ?? book.pay;
/** Your own words for what you typed in, a readable name for what the bank wrote. */
const title = row => row.typed ? row.text : shortName(row.text);
const categoryLabel = name => name === UNSORTED ? 'To sort' : name;
const isOut = (book, name) => book.leftOut.some(other => same(other, name));

// ---------- Pieces that more than one page uses ----------

/** The top of every page further in: the way back, what it is, and a button to change it. */
const heading = ({back}, title, button = '') => html`<header class="heading">${back && html`<a class="back" href="${back.href}" data-back aria-label="Back to ${back.title}">${icon(ICONS.back)}</a>`}
    <h1>${title}</h1>${button}</header>`;

/** The big number, with one word that says what it is. */
const headline = (text, word, kind = '', extra = '') => html`<p class="figure" ${extra}><span>${text}</span> <em class="${kind}">${word}</em></p>`;

/** The one sentence under it. A single one is a caption, so it has no full stop. */
const lead = text => text && html`<p class="lead">${typeof text === 'string' ? text.replace(/^([^.]*)\.$/, '$1') : text}</p>`;

/** A list with a heading. */
const section = (heading, content, side = '') => html`<section><h2>${heading}${side && html`<span class="side">${side}</span>`}</h2>${content}</section>`;

const inRow = (name, note, amount) => html`<span class="line-main"><span class="line-name">${name}</span>${note && html`<span class="line-note">${note}</span>`}</span>
    ${amount !== '' && html`<span class="line-amount">${amount}</span>`}`;

/** A row that takes you somewhere. The arrow comes from style.css. */
const goRow = (href, name, note = '', amount = '', before = '') => html`<a class="line" href="${href}">${before}${inRow(name, note, amount)}</a>`;

/** A row that opens a drawer. */
const openRow = (open, name, note = '', amount = '', before = '') => html`<button type="button" class="line go" ${open}>${before}${inRow(name, note, amount)}</button>`;

/** A row that opens right where it is. */
const foldRow = (name, amount, rows, before = '') => html`<details class="part"><summary class="line">${before}${inRow(name, '', amount)}</summary>${rows}</details>`;

/** An amount with a word that says what it is, or only the word. */
const small = text => html`<small>${text}</small>`;
const withWord = (amount, word, kind = '') => html`<span class="${kind}">${amount}</span> ${small(word)}`;

/** The colour of a part of the bar above, next to its name. */
const patch = kind => html`<i class="patch ${kind}"></i>`;

/** Shows the first few, and the rest after a tap. */
export const fold = (items, count = FIRST) => html`${items.slice(0, count)}
    ${items.length > count && html`<details><summary>${items.length - count} more</summary>${items.slice(count)}</details>`}`;

/** A budget has a mark for today: if the bar is past it, you spend faster than the days go by. */
const hasToday = (line, current) => current && line.begun && !line.over && !line.repays;

/**
 * How much of a budget is gone.
 * @param name lets feel.js recognise the bar, so it can glide to its new length
 */
const meter = (line, name, current) => html`<span class="meter ${line.over ? 'is-over' : ''}">${line.parts.length ? line.parts.filter(part => part.spent).map(part =>
        html`<span data-bar="${name} ${part.category}" style="width:${part.spent * 100 / Math.max(line.limit, line.spent)}%"></span>`) : html`<span data-bar="${name}" style="width:${line.percent}%"></span>`}
    ${hasToday(line, current) && html`<i style="left:${line.timePercent}%"></i>`}</span>`;

export const paymentLine = (c, row, note) => html`
    <button type="button" class="line ${c.fresh === row.id ? 'fresh' : ''}" data-open="${row.typed ? 'entry' : 'payment'}" data-id="${row.id}">
        <span class="line-main"><span class="line-name">${title(row)}</span>
            <span class="line-note">${[note, row.typed && 'added by you', !c.book.counts(row) && !same(row.category, SAVINGS) && 'not counted'].filter(Boolean).join(' · ')}</span></span>
        <span class="line-amount ${row.amount > 0 ? 'money-in' : ''}">${payment(row.amount)}</span></button>`;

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
        <a class="line" href="${toCategory(category, pay)}"><span class="line-main"><span class="line-name">${category}${bill.once !== null && !bill.skipped && thisOnce}</span></span>
            <span class="line-note">${soon(c.book, pay, bill)}</span><span class="line-amount">${about(bill.paid ? bill.spent : bill.left)}</span></a></div>`;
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
        : !current ? html`${about(line.spent)} ${small('of ' + whole(line.limit))}`
        : over || html`${line.tooFast && html`<strong class="over">Too fast</strong> `}${withWord(whole(line.left), 'left')}`;
    const shares = line.parts.filter(part => part.spent).map(part => `${part.category} ${about(part.spent)}`);
    return html`<a class="line stacked" href="${toBudget(line.budget, pay)}"><span class="line-main">
        <span class="line-top"><span class="line-name">${line.name}${later ? html` <small class="once">from ${shortDay(line.from)}</small>` : line.once !== null && !line.skipped && thisOnce}</span><span class="line-amount">${amount}</span></span>
        ${!line.skipped && !later && html`${meter(line, category, current)}${shares.length > 0 && html`<span class="line-note">${shares.join(' \u00b7 ')}</span>`}`}</span></a>`;
}

/** The last row of a list you can add to. */
const addRow = (text, kind) => html`<button type="button" class="line add-row" data-open="budget" data-kind="${kind}">${text}</button>`;

/** Step from payday to payday. After the last one of the Budget tab come the ones you can plan. */
const stepper = (book, pay, page, more = {}) => {
    const plans = page === 'budget' || page === 'planning';
    const all = plans ? [...book.pays, ...book.coming] : book.pays;
    const at = all.indexOf(pay);
    const step = (other, label, path) => {
        if (!other) return html`<span class="step"></span>`;
        const to = !plans ? page : book.coming.includes(other) ? 'planning' : 'budget';
        return html`<a class="step" href="${link(to, {...more, pay: other.start})}" ${to === page && html`data-replace`} aria-label="${label}">${icon(path)}</a>`;
    };
    return html`<div class="stepper">${step(all[at - 1], 'The payday before', ICONS.earlier)}<span>${stretch(pay)}</span>${step(all[at + 1], 'The payday after', ICONS.later)}</div>`;
};

const nothingHere = html`<p class="muted">Nothing in these days.</p>`;
const stillWaiting = 'Your new salary is not in yet.';

const isNew = book => !book.hasStatement && !book.start;

/** The way to your credit card, as long as there is something to pay off. */
const cardRow = ({card}) => card?.owed > 0 && goRow('#/card', 'Credit card', '', withWord(about(card.owed), 'owed'));

/** The first screen. Three questions are enough to begin, and a statement can come any time. */
const welcome = ({book}) => html`<section class="empty"><h1>What do you have until payday?</h1>
    <form class="form" data-form="start">
        <label>On your account now (R)<input type="text" inputmode="decimal" name="amount" placeholder="0" required autocomplete="off"></label>
        <label>Your next payday<input type="date" name="payday" min="${addDays(book.today, 1)}" required></label>
        <label>What you get paid (R)<input type="text" inputmode="decimal" name="salary" placeholder="0" autocomplete="off">
            <span class="line-note">You can skip this one. It is for planning your next payday.</span></label>
        <button type="submit">Start</button></form></section>
    <section class="ways brief">${openRow(html`data-open="import"`, 'Start with my FNB statement')}
        ${openRow(html`data-open="backup"`, 'Put a backup back')}</section>`;

/** Someone who starts without a statement still has to say what goes off, and what is for what. */
function nextSteps(book) {
    if (!book.start || !book.pay.cut) return [];
    const plan = budgetsFor(book, book.pay);
    return [!plan.some(budget => budget.fixed) && openRow(html`data-open="budget" data-kind="bill"`, 'Add your bills', '', small('rent, medical aid')),
        !plan.some(budget => !budget.fixed) && openRow(html`data-open="budget" data-kind="everyday"`, 'Add a budget', '', small('groceries, fuel'))];
}

// ---------- Home: am I OK? ----------

export function home(c) {
    const {book} = c;
    if (isNew(book)) return welcome(c);
    const early = possiblePay(book);
    const toSort = unsorted(book);
    const more = [...nextSteps(book), lastTime(c), cardRow(book), toSort.length > 0 && goRow('#/sort', 'To sort', '', plural(toSort.length, 'payment'))].filter(Boolean);
    return html`${standing(c)}
        ${early && html`<section class="ask"><p><strong>Were you paid early?</strong> ${rand(early.amount)} came in on ${day(early.date, book.today)}.</p>
            <div class="buttons"><button type="button" data-do="paid-early" data-date="${early.date}">Yes, start over</button>
                <button type="button" class="quiet" data-do="not-pay" data-id="${early.id}">No</button></div></section>`}
        ${more.length > 0 && html`<section class="ways brief">${more}</section>`}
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
    const top = more => html`<h1 class="hidden">Home</h1><p class="dateline"><span>${day(today)}</span>${more}</p>`;

    if (isWaitingForPay(book)) {
        const has = now.balance + now.added;
        const count = html`data-count="${floorRand(has)}" data-part="waiting"`;
        return html`${top('')}${has < 0 ? headline(shortBy(has), 'overdrawn', 'over', count) : headline(whole(has), 'on hand', 'yours', count)}
            ${lead(`${pay.start === today ? 'It is payday' : 'It was payday on ' + day(pay.start, today)}. This is without your new salary.`)}
            <div class="buttons"><button type="button" data-open="entry" data-kind="payday">I was paid</button></div>
            ${claimRows(c)}`;
    }
    const {yours} = standings(now)[c.view % standings(now).length];
    return html`${top(html`<button type="button" class="link" data-open="paydays">${pay.known ? '' : 'about '}${plural(daysBetween(today, pay.end), 'day')} to payday</button>`)}
        ${freeOrShort(c)}${attention(c)}${claims(now, yours)}${claimRows(c, yours)}`;
}

/**
 * The same money at three moments: with every budget set aside, as it is now, and after the
 * bills. Two that are the same number would only be a tap for nothing, so those are left out.
 * yours: which parts of the bar belong to this number. Those get its colour.
 */
export function standings({balance, added, afterBills, free, toPassOn, setAside, perDay}) {
    const cash = balance + added;
    const all = [{amount: free, word: 'to spend', yours: [],
        note: free >= 0 ? (perDay > 0 ? whole(perDay) + ' a day' : 'until payday') : afterBills >= 0 ? 'if you use up every budget' : setAside > 0 ? 'for your bills and budgets' : 'for your bills'}];
    if (cash !== free) all.push({amount: cash, word: 'on hand', yours: ['bills', 'others', 'budgets'],
        note: afterBills === cash ? 'before your budgets' : afterBills === free ? 'before your bills' : 'before bills and budgets'});
    if (afterBills !== free && afterBills !== cash) all.push({amount: afterBills, word: 'after bills', yours: ['budgets'], note: afterBills < 0 ? 'for your bills' : 'before your budgets'});
    return all;
}

/** The number itself. A tap shows the next one. */
function freeOrShort(c) {
    const all = standings(c.now);
    const at = c.view % all.length;
    const {amount, word, note} = all[at];
    const short = amount < 0;
    const text = short ? shortBy(amount) : whole(amount);
    const says = !short ? word : word === 'on hand' ? 'overdrawn' : 'short';
    const inside = html`<span>${text}</span> <em class="${short ? 'over' : 'yours'}">${says}</em><span class="note">${note}</span>`;
    const count = html`data-count="${floorRand(amount)}" data-part="${c.book.pay.start} ${at}"`;
    return all.length === 1 ? html`<p class="figure" ${count}>${inside}</p>`
        : html`<button type="button" class="figure" data-view ${count} aria-label="${text} ${says}, ${note}. Show the next number">${inside}
            <span class="dots" aria-hidden="true">${all.map((_, i) => html`<i class="${i === at ? 'on' : ''}"></i>`)}</span></button>`;
}

/** The bar in words: what you have, and what already has a job. Without a bar no colours either. */
function claimRows(c, yours = null) {
    const {book, now} = c;
    const colour = kind => yours && patch(yours.includes(kind) ? 'yours' : kind);
    const late = now.toPay.filter(bill => bill.due && bill.due < book.today);
    const hasBudgets = budgetsFor(book, book.pay).some(budget => !budget.fixed);
    return html`<div class="claims brief">
        ${yours && openRow(html`data-open="have"`, 'You have', '', whole(now.balance + now.added), colour(''))}
        ${now.bills.length > 0 && goRow('#/bills', now.toPay.length ? 'Bills to pay' : 'Bills',
            late.length === 1 ? late[0].budget.category + ' is late' : late.length > 1 && late.length + ' are late', now.toPay.length ? about(now.billsTotal) : small('All paid'), colour(now.toPay.length ? 'bills' : ''))}
        ${now.toPassOn > 0 && goRow('#/totals', 'Not yours', '', whole(now.toPassOn), colour('others'))}
        ${hasBudgets && goRow('#/budget', 'Kept for budgets', budgetTrouble(c), whole(now.setAside), colour('budgets'))}</div>`;
}

/** The worst thing about your budgets, in a few words. Their own rows are on the Budget tab. */
function budgetTrouble({book, now}) {
    if (isWaitingForPay(book)) return '';
    const [worst, ...others] = warnings(book, now).filter(w => w.category);
    return worst && html`<span class="over">${worst.title.slice(0, -1)}${others.length > 0 && `, and ${others.length} more`}</span>`;
}

/** What is wrong with the number itself. Nothing here means nothing is wrong. */
function attention({book, now}) {
    const list = warnings(book, now).filter(w => !w.category).map(w => html`<li class="${w.over ? 'over' : ''}">${icon(ICONS.warning)}
        <span>${w.title} ${w.text}</span></li>`);
    return list.length > 0 && html`<ul class="warnings" aria-label="Watch out">${list}</ul>`;
}

/** One thing worth knowing today, if there is one. An old statement you can update right there. */
function closing({book, now}) {
    const says = remark(book, now);
    return says && (says === oldStatement(book, now) ? html`<p class="remark">${says} <button type="button" class="link" data-open="import">Update it</button></p>` : html`<p class="remark">${says}</p>`);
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
        return openRow(html`data-open="import"`, 'Last time', '', small('Update to see how it went'));
    }
    const {moneyIn, moneyOut} = inAndOut(book.rows.filter(row => isIn(pay, row.date) && book.counts(row)));
    const left = moneyIn - moneyOut;
    return goRow(link('spending', {pay: pay.start}), 'Last time', '', left < 0 ? withWord(shortBy(left), 'more out than in') : withWord(whole(left), 'left over'));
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
    const history = perPayday(book, pay, isBill);
    const top = html`${heading(c, 'Bills')}${stepper(book, pay, 'bills', {show: params.show})}`;
    if (current && !all.length) {
        return html`${top}${lead('Rent, insurance, a subscription: what goes off every month. The app keeps the money for it aside.')}
            <div class="buttons"><button type="button" data-open="budget" data-kind="bill">Add a bill</button></div>`;
    }
    return html`${top}${toPay && params.show !== 'spent' ? headline(toPay, 'to pay') : headline(paid, 'paid')}
        ${lead(toPay ? (params.show === 'spent' ? toPay + ' still to pay' : spent ? paid + ' paid so far' : 'Nothing paid yet') : current ? 'Nothing more until payday'
            : open.length === 1 ? open[0].budget.category + ' was not paid' : open.length > 1 ? open.length + ' were not paid' : '')}
        <div class="split"><div>
            ${current && ruler(book, now, c.arriving)}
            <div class="brief">${current ? billsToShow(c).map(bill => billLine(c, pay, bill, bill.paid)) : [...open, ...closed].map(bill => billLine(c, pay, bill))}
                ${current && closed.length > 0 && html`<details><summary>${closed.length} done</summary>${closed.map(bill => billLine(c, pay, bill))}</details>`}
                ${current && addRow('Add a bill', 'bill')}</div>
        </div><div>
            ${history.length > 1 && section('Per payday', bars(history, pay, p => link('bills', {pay: p.start, show: params.show})))}
        </div></div>`;
}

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
    const {categories, moneyIn, moneyOut, saved} = spendingIn(book, pay);
    const less = moneyIn - moneyOut;
    const calm = pay === book.pay ? 0 : noSpendDays(book, pay).length;
    return html`<h1 class="hidden">Spending</h1>${stepper(book, pay, 'spending')}
        ${headline(about(moneyOut), 'spent')}
        ${lead(book.start && pay.cut ? 'since ' + shortDay(pay.start) : pay === book.pay && isWaitingForPay(book) ? stillWaiting : less < 0 ? html`<strong class="over">${shortBy(less)} more</strong> than came in` : whole(less) + ' less than came in')}
        ${pay === justDone(book) && less - saved >= 10000 && html`<div class="buttons"><button type="button" class="quiet" data-open="entry" data-kind="save">Save some for ${book.goal.name}</button></div>`}
        <section>${categoryRows(categories, pay, 4)}</section>
        <section class="ways brief">${goRow(link('flow', {pay: pay.start}), 'In and out', '', withWord(about(moneyIn), 'in'))}
            ${goRow(link('payments', {pay: pay.start}), 'Every payment', calm > 0 && plural(calm, 'day') + ' without spending', book.rows.filter(row => isIn(pay, row.date)).length)}</section>`;
}

/** What came in, and what it went to, now and at the paydays before. */
export function flow(c) {
    const {book, params} = c;
    const pay = findPay(book, params.pay);
    const {moneyIn, moneyOut, saved, history, leftOut} = spendingIn(book, pay);
    const more = moneyIn - moneyOut;
    const inBills = sum(spentOn(book, pay, isBill), item => item.spent);
    const to = (page, show) => link(page, {pay: pay.start, show});
    const parts = [
        {name: 'Bills', kind: 'bills', amount: inBills, href: to('bills', 'spent')},
        {name: 'Besides bills', kind: 'budgets', amount: moneyOut - inBills, href: to('others')},
        {name: 'Saved', kind: 'others', amount: saved, href: toCategory(SAVINGS, pay)}].filter(part => part.amount > 0);
    const count = book.rows.filter(row => row.amount > 0 && isIn(pay, row.date) && book.counts(row)).length;
    return html`${heading(c, 'In and out')}${stepper(book, pay, 'flow')}
        ${headline(about(moneyIn), 'came in')}
        ${lead(book.start && pay.cut ? 'since ' + shortDay(pay.start) : pay === book.pay && isWaitingForPay(book) ? stillWaiting : more < 0 ? html`<strong class="over">${shortBy(more)} less</strong> than went out` : html`<strong class="yours">${whole(more)} more</strong> than went out`)}
        ${(moneyIn > 0 || parts.length > 0) && moneyBar({total: moneyIn, parts})}
        <div class="split"><div>
            <div class="claims brief">${count > 0 && goRow(to('income'), 'Came in', '', small(plural(count, 'payment')), patch(''))}
                ${parts.map(({name, kind, amount, href}) => goRow(href, name, '', about(amount), patch(kind)))}</div>
            ${leftOut.length > 0 && section('Not counted', html`<div class="brief">${leftOut.map(left => goRow(toCategory(left.name, pay), left.name, '', about(left.moneyOut || left.moneyIn)))}</div>`)}
        </div><div>
            ${history.length > 1 && section('Per payday', bars(history.map(h => ({pay: h.pay, values: [h.moneyIn, h.moneyOut]})), pay,
                (p, bar) => link(bar === 0 ? 'income' : bar === 1 ? 'spending' : 'flow', {pay: p.start}), ['In', 'Out']))}
        </div></div>`;
}

const isBill = (book, category, pay) => budgetsFor(book, pay).some(b => b.fixed && same(b.category, category));
const isOther = (...it) => !isBill(...it);
const isUnplanned = (book, category, pay) => !budgetsFor(book, pay).some(b => covers(b, category));

/** What went to one kind of category, and how much that was at every payday. */
const spentOn = (book, pay, isKind) => spendingIn(book, pay).categories.filter(item => isKind(book, item.category, pay));
const perPayday = (book, pay, isKind) => spendingIn(book, pay).history.map(h => ({pay: h.pay, values: [sum(spentOn(book, h.pay, isKind), item => item.spent)]}));

/** Categories with a bar behind each, so you see at once which one is big. */
const categoryRows = (categories, pay, count) => categories.length ? html`<div class="brief">${fold(categories.map(item => html`<a class="line stacked" href="${toCategory(item.category, pay, 'spent')}">
    <span class="line-main"><span class="line-top"><span class="line-name">${item.category === UNSORTED ? 'Not sorted yet' : item.category}</span><span class="line-amount">${about(item.spent)}</span></span>
    <span class="meter plain"><span data-bar="spent ${item.category}" style="width:${item.spent * 100 / categories[0].spent}%"></span></span></span></a>`), count)}</div>` : nothingHere;

// ---------- What one part of a chart is made of ----------

/** Everything that came in: which payments, and how it compares with other paydays. */
export function income(c) {
    const {book, params} = c;
    const pay = findPay(book, params.pay);
    const rows = book.rows.filter(row => row.amount > 0 && isIn(pay, row.date) && book.counts(row)).sort((a, b) => b.amount - a.amount);
    const {history, leftOut} = spendingIn(book, pay);
    return partOf(c, pay, 'income', {name: 'Came in', word: 'in ' + plural(rows.length, 'payment'), total: sum(rows, row => row.amount),
        list: rows.length ? fold(rows.map(row => paymentLine(c, row, shortDay(row.date) + ' · ' + categoryLabel(row.category)))) : nothingHere,
        history: history.map(h => ({pay: h.pay, values: [h.moneyIn]})),
        more: leftOut.filter(left => left.moneyIn).map(left => goRow(toCategory(left.name, pay, 'in'), left.name, 'Not counted', about(left.moneyIn)))});
}

/** What went to everything except bills, and what went to things that are not in your plan at all. */
export const others = c => part(c, 'others', 'Besides bills', isOther);
export const unplanned = c => part(c, 'unplanned', 'Without a budget', isUnplanned);

function part(c, page, name, isKind) {
    const pay = findPay(c.book, c.params.pay);
    const categories = spentOn(c.book, pay, isKind);
    return partOf(c, pay, page, {name, word: 'spent', total: sum(categories, item => item.spent), list: categoryRows(categories, pay, FIRST), history: perPayday(c.book, pay, isKind)});
}

const partOf = (c, pay, page, {name, word, total, list, history, more = []}) => html`${heading(c, name)}${stepper(c.book, pay, page)}${headline(about(total), word)}
    <div class="split"><div><section>${list}</section>${more.length > 0 && html`<section class="ways">${more}</section>`}</div>
        <div>${history.length > 1 && section('Per payday', bars(history, pay, p => link(page, {pay: p.start})))}</div></div>`;

// ---------- One category: everything about it in one place ----------

export function category(c) {
    const {book, params} = c;
    const pay = findPay(book, params.pay);
    if (same(params.name ?? '', SAVINGS)) return putAway(c, pay);
    const name = categoryNames(book).find(other => same(other, params.name)) ?? params.name ?? '';
    const budget = budgetsFor(book, pay).find(b => covers(b, name));
    if (budget && isShared(budget)) return params.together ? together(c, pay, budget) : sharing(c, pay, budget, name);
    const rows = book.rows.filter(row => same(row.category, name));
    const here = rows.filter(row => isIn(pay, row.date));
    const onlyIn = !budget && rows.length > 0 && rows.every(row => row.amount > 0);
    const line = budget && !budget.fixed ? everydayLine(book, budget, pay) : null;
    const bills = budget?.fixed ? billsIn(book, pay).filter(bill => bill.budget.id === budget.id) : [];
    const toPay = pay === book.pay && bills.find(isOpen);
    const address = {name, show: params.show};
    return html`${heading(c, name, budget && editButton(book, budget))}${stepper(book, pay, 'category', address)}
        ${line ? topOfBudget(c, pay, line, here) : budget ? topOfBill(c, pay, bills, here) : topOfRest(c, name, here, onlyIn)}
        ${book.card && same(name, book.card.category) && html`<div class="brief shared">${cardRow(book)}</div>`}
        ${toPay && html`<div class="buttons"><button type="button" data-open="entry" data-bill="${budget.id}" data-due="${toPay.due ?? ''}">I paid this</button></div>`}
        ${!budget && !onlyIn && !isOut(book, name) && html`<div class="buttons"><button type="button" class="quiet" data-open="budget" data-category="${name}">Set a budget</button></div>`}
        ${whatWent(c, pay, {line, here, history: historyOf(book, name, onlyIn, pay), address})}`;
}

/** What you put away in one stretch. What it is all for has its own tab. */
function putAway(c, pay) {
    const {book} = c;
    const saved = savedIn(book, pay), plan = thisTime(book.saving, pay).amount;
    const here = book.rows.filter(row => same(row.category, SAVINGS) && isIn(pay, row.date));
    const history = spendingIn(book, pay).history.map(h => ({pay: h.pay, values: [Math.max(0, savedIn(book, h.pay))]}));
    return html`${heading(c, SAVINGS, html`<button type="button" class="link" ${planToSave(book)} aria-label="Edit what you plan to save">Edit</button>`)}${stepper(book, pay, 'category', {name: SAVINGS})}
        ${saved < 0 ? headline(about(-saved), 'taken out') : headline(about(saved), 'saved')}${lead(plan > 0 && `of ${whole(plan)} planned`)}
        ${pay === book.pay && html`<div class="buttons"><button type="button" data-open="entry" data-kind="save">Add to savings</button></div>`}
        ${whatWent(c, pay, {here, history, address: {name: SAVINGS}})}`;
}
const planToSave = book => html`data-open="budget" data-type="saving" data-id="saving" data-pay="${book.pay.start}"`;

/** A budget that categories share: how much is left for all of them, and who used what. */
function together(c, pay, budget) {
    const {book} = c;
    const line = everydayLine(book, budget, pay);
    const names = membersOf(budget);
    const here = book.rows.filter(row => covers(budget, row.category) && isIn(pay, row.date));
    const each = names.map(name => historyOf(book, name, false, pay));
    const history = each[0].map(({pay}, i) => ({pay, values: [sum(each, one => one[i].values[0])]}));
    const address = {name: budget.category, together: 'yes'};
    const share = ({2: 'Half', 3: 'A third', 4: 'A quarter'}[names.length] ?? 'An even share') + ' is ' + about(line.limit / names.length);
    return html`${heading(c, line.name, editButton(book, budget))}${stepper(book, pay, 'category', address)}
        ${topOfBudget(c, pay, line, here)}
        ${whatWent(c, pay, {line, here, history, address, note: row => ' \u00b7 ' + row.category,
            first: section('Who used what', html`<div class="brief">${line.parts.map(part => goRow(toCategory(part.category, pay), part.category, '', about(part.spent)))}</div>`, share)})}`;
}

/** One of the categories that share a budget: its own payments, and what is left for all of them. */
function sharing(c, pay, budget, name) {
    const {book} = c;
    const line = everydayLine(book, budget, pay);
    const here = book.rows.filter(row => same(row.category, name) && isIn(pay, row.date));
    return html`${heading(c, name)}${stepper(book, pay, 'category', {name})}
        ${headline(about(inAndOut(here).moneyOut), 'spent')}
        ${lead(`Shares ${whole(line.limit)} with ${listOf(membersOf(budget).filter(other => !same(other, name)))}`)}
        <div class="brief shared">${budgetLine(c, pay, line)}</div>
        ${whatWent(c, pay, {here, history: historyOf(book, name, false, pay), address: {name}})}`;
}

/** A bill on a fixed day can go off twice before payday. Only then the drawer has to ask which one. */
const editButton = (book, budget) => html`<button type="button" class="link" data-open="budget" data-id="${budget.id}"
    ${billsIn(book, book.pay).filter(bill => bill.budget.id === budget.id && !bill.paid).length < 2 && html`data-pay="${book.pay.start}"`}
    aria-label="Edit this ${budget.fixed ? 'bill' : 'budget'}">Edit</button>`;

/**
 * The number, the sentence and the bar of a budget. It opens with what is left, or with what you
 * spent if that is the number you tapped. For an earlier payday it is always what you spent.
 */
function topOfBudget({book, now, params}, pay, line, here) {
    const {budget, byDay, once, skipped, begun} = line;
    const current = pay === book.pay;
    const first = params.show === 'spent' || !current || skipped ? 'spent' : line.over ? 'over' : 'left';
    const aDay = byDay ? ' a day' : '';
    const limit = whole(line.limit) + (!current ? '' : once !== null ? `, just this time. Usually ${whole(line.usual)}${aDay}` : budget.only ? ', only this payday' : '');
    const says = skipped ? ['Left out this time.'] : !begun ? [`Starts ${shortDay(line.from)}${byDay ? `, at ${whole(line.aDay)} a day` : ''}.`] : [
        first === 'over' ? `You spent ${about(line.spent)} of ${limit}.` : `of ${limit}.`,
        first === 'spent' && (line.over ? html`<strong class="over">${about(line.over)} over.</strong>` : current ? html`<strong>${whole(line.left)} left.</strong>` : whole(line.left) + ' was not used.'),
        current && !line.over && howItGoes(book, now, line)];
    return html`${first === 'left' ? headline(whole(line.left), 'left', 'yours') : first === 'over' ? headline(about(line.over), 'over', 'over')
            : headline(about(params.show === 'spent' ? inAndOut(here).moneyOut : line.spent), 'spent')}
        ${lead(inOne(says.filter(Boolean)))}
        ${!byDay && begun && !skipped && html`<div class="big-meter">${meter(line, budget.category, current)}${hasToday(line, current) && html`<span class="today" style="left:clamp(1.25rem, ${line.timePercent}%, 100% - 1.25rem)">today</span>`}</div>`}`;
}

const inOne = ([first, ...more]) => more.length ? html`${first}${more.map(text => html` ${text}`)}` : first;

/** A budget by the day is always next to its plan. Any other only says something if it goes too fast. */
function howItGoes(book, now, line) {
    if (!line.byDay) return line.tooFast && html`<strong class="over">Going too fast.</strong> ${warnings(book, now).find(w => w.budget === line.budget.id)?.text}`;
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
    const usual = usualSpending(book).perMonth(name);
    return html`${headline(about(moneyOut), 'spent')}${lead(usual !== null && `Lately about ${whole(usual)} a month.`)}`;
}

/**
 * The rest of these pages: the payments, and how it was at other paydays.
 * @param first what goes before the payments
 * @param note  what to say about a payment, next to its day
 * @param address what is in the address of this page besides the payday, for the bars
 */
const whatWent = (c, pay, {line = null, here, history, address, first = '', note = () => ''}) => html`<div class="split"><div>${first}
        ${line?.byDay && line.begun && !line.skipped && byDay(c.book, line)}
        ${here.length > 0 && section('Payments', html`${fold(here.map(row => paymentLine(c, row, day(row.date, c.book.today) + note(row))))}${line && notCounted(line)}`)}</div><div>
        ${history.length > 1 && history.some(h => h.values[0]) && section('Per payday', bars(history, pay, p => link('category', {...address, pay: p.start})))}</div></div>`;

/** Which of these payments the budget leaves alone. */
const notCounted = ({small, earlier, from, skipped}) => !skipped && [
    earlier > 0 && `${about(earlier)} before ${shortDay(from)} does not count.`,
    small.length > 0 && `${plural(small.length, 'small buy')}, ${about(sum(small, row => -row.amount))}${small.length > 1 ? ' together' : ''}, ${small.length === 1 ? 'does' : 'do'} not count.`,
].filter(Boolean).map(text => html`<p class="muted">${text}</p>`);

/** A budget you follow by the day: the line you walk next to the line you planned. */
function byDay(book, line) {
    const plan = dailyPlan(book, line);
    if (!plan.counted) return '';
    return section(`Next to ${whole(line.aDay)} a day`, html`${pace(plan)}<details><summary>Day by day</summary><table>
        <thead><tr><th>Day</th><th class="number">Spent</th><th class="number">So far</th><th class="number">Plan</th></tr></thead>
        <tbody>${plan.list.slice(0, plan.counted).map(d => html`<tr><td>${day(d.date, book.today)}</td><td class="number">${rand(d.spent)}</td>
            <td class="number">${rand(d.soFar)}</td><td class="number">${rand(d.plan)}</td></tr>`)}</tbody></table></details>`);
}

// ---------- Every payment ----------

export function payments(c) {
    const {book, params, search} = c;
    if (!book.rows.length) return html`${heading(c, 'Payments')}${lead('Nothing here yet. Add what you spend, or start with your statement.')}
        <div class="buttons"><button type="button" data-open="import">Add my statement</button></div>`;
    const option = (name, text) => html`<label class="chip"><input type="checkbox" name="${name}" ${search[name] && html`checked`}><span>${text}</span></label>`;
    return html`${heading(c, 'Payments')}${stepper(book, findPay(book, params.pay), 'payments')}
        <form class="search" role="search"><input type="search" name="text" placeholder="Shop, person or category" aria-label="Search payments" value="${search.text}">
            <div class="chips">${option('big', 'Biggest first')}${option('all', 'All paydays')}</div></form>
        <div id="found">${foundPayments(c)}</div>`;
}

/** The list itself. app.js draws only this again while you type. */
export function foundPayments(c) {
    const {book, params, search} = c;
    const pay = findPay(book, params.pay);
    const wanted = normalise(search.text);
    const rows = book.rows.filter(row => (search.all || isIn(pay, row.date))
        && (!wanted || [row.text, title(row), row.category].some(text => normalise(text).includes(wanted))));
    const out = list => inAndOut(list.filter(book.counts)).moneyOut;
    if (!rows.length) return html`<p class="muted">${search.text ? 'Nothing like that' + (search.all ? '.' : ' in these days.') : 'No payments in these days.'}</p>`;
    const total = lead(`${plural(rows.length, 'payment')}, ${about(out(rows))} out`);
    if (search.big) {
        return html`${total}${rows.toSorted((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).map(row => paymentLine(c, row, shortDay(row.date) + ' · ' + categoryLabel(row.category)))}`;
    }
    // A day with one payment does not need a total: that would be the same number twice.
    return html`${total}${[...Map.groupBy(rows, row => row.date)].map(([date, list]) => html`<div class="day">
        <h3><span>${day(date, book.today)}</span>${list.length > 1 && out(list) > 0 && html`<span>${rand(out(list))}</span>`}</h3>
        ${list.map(row => paymentLine(c, row, categoryLabel(row.category)))}</div>`)}`;
}

// ---------- Budget: what is left of it? ----------

export function budget(c) {
    const {book, now, params} = c;
    const pay = findPay(book, params.pay);
    const here = pay === book.pay;
    const data = budgetsIn(book, pay);
    const rest = data.unplanned; // what came in, minus the plan and what went out next to it
    const inBills = here ? (now.toPay.length ? withWord(about(now.billsTotal), 'to pay') : small(data.bills.length ? 'All paid' : 'None yet')) : withWord(about(sum(spentOn(book, pay, isBill), item => item.spent)), 'paid');
    const ways = html`<section class="ways brief">
        ${goRow(link('bills', {pay: pay.start}), 'Bills', '', inBills)}
        ${data.unbudgeted.length > 0 && goRow(link('unplanned', {pay: pay.start}), 'Without a budget', '', withWord(about(sum(data.unbudgeted, item => item.spent)), 'spent'))}
        ${here && cardRow(book)}
        ${here ? goRow('#/ahead', 'Plan ahead', '', book.coming[0] ? small('from ' + shortDay(book.coming[0].start)) : '')
            : !(book.start && pay.cut) && openRow(html`data-open="working" data-pay="${pay.start}"`, 'The whole plan', '', rest < 0 ? withWord(shortBy(rest), 'too much', 'over') : withWord(whole(rest), 'not planned'))}</section>`;
    if (here && !data.everyday.length && !isWaitingForPay(book)) {
        return html`${stepper(book, pay, 'budget')}<h1>No budgets yet</h1>${lead('Say what something may cost until payday, and you see what is left of it.')}
            <div class="buttons"><button type="button" data-open="budget" data-kind="everyday">Add a budget</button></div>${ways}`;
    }
    return html`<h1 class="hidden">Budget</h1>${stepper(book, pay, 'budget')}
        ${topOfBudgets(c, pay, data)}
        <section class="brief">${data.everyday.map(line => budgetLine(c, pay, line))}${here && addRow('Add a budget', 'everyday')}</section>${ways}`;
}

/** What is left in your budgets. For an earlier payday: how much of them you did not use. */
function topOfBudgets({book, now}, pay, {everyday}) {
    if (pay !== book.pay) {
        const lines = everyday.filter(line => !line.skipped);
        const limit = sum(lines, line => line.limit), rest = limit - sum(lines, line => line.spent);
        if (!limit) return lead('You had no budgets in these days.');
        return html`${rest < 0 ? headline(about(-rest), 'over', 'over') : headline(whole(rest), 'not used', 'yours')}${lead('of ' + whole(limit))}`;
    }
    const left = headline(whole(now.setAside), 'left', 'yours', html`data-count="${floorRand(now.setAside)}" data-part="budgets ${pay.start}"`);
    if (isWaitingForPay(book)) return html`${left}${lead(stillWaiting)}<div class="buttons"><button type="button" data-open="entry" data-kind="payday">I was paid</button></div>`;
    return html`${left}
        ${lead(now.afterBills < 0 ? html`but you are <strong class="over">${shortBy(now.afterBills)} short</strong> for your bills`
            : now.free < 0 ? html`<strong class="over">${shortBy(now.free)} more</strong> than you have after bills` : 'for ' + plural(daysBetween(book.today, pay.end), 'day'))}`;
}

// ---------- Plan ahead ----------

/** The paydays you can already plan and what is left of each, and everything that is not as usual. */
export function ahead(c) {
    const {book} = c;
    const paydays = book.coming.slice(0, 3).map(pay => {
        const {left} = planFor(book, pay);
        return goRow(link('planning', {pay: pay.start}), stretch(pay), '', left < 0 ? withWord(shortBy(left), 'too much', 'over') : withWord(whole(left), 'not planned'));
    });
    const hasPlan = book.budgets.length > 0 || book.incomes.length > 0;
    return html`${heading(c, 'Plan ahead')}${lead('Every payday starts as a copy of your plan now.')}
        <div class="split"><div>
            ${section('Paydays', html`<div class="brief">${paydays}<button type="button" class="line add-row" data-open="paydays">${paydays.length ? 'Add a payday' : 'Add your next payday to plan it'}</button></div>`)}
        </div><div>
            ${hasPlan && section('Changes', html`<div class="brief">${fold(changesIn(book).map(changeLine), 3)}
                <button type="button" class="line add-row" data-open="pick-budget">Change something once</button></div>`)}
        </div></div>`;
}

function changeLine({type, record, pay, key, scope, label, due, only, starts, stops, regrouped, once, from, skip, usual, amount, was}) {
    const aDay = record.perDay ? ' a day' : '';
    const words = only ? `Only this time, ${whole(amount)}${aDay}` : stops ? 'Stops' : regrouped ? `${isShared(record) ? 'Shared from then on' : 'Not shared any more'}, ${whole(amount)}${aDay}` : starts ? `Starts, ${whole(amount)}${aDay}`
        : scope ? `${whole(amount)}${aDay}, was ${whole(was)}` : skip ? 'Left out'
        : [once !== null && `${whole(once)}${aDay}, usually ${whole(usual)}`, from && 'Starts ' + shortDay(from)].filter(Boolean).join(' \u00b7 ');
    return html`<button type="button" class="line go" data-open="budget" data-type="${type}" data-id="${record.id}" ${scope ? html`data-pay="${pay.start}" data-scope="on"` : key ? html`data-key="${key}" data-scope="once"` : ''}>
        <span class="line-main"><span class="line-name">${nameOf(record)}</span><span class="line-note">${words}</span></span>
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
    const {incomes, bills, everyday, saving, moneyIn, inBills, inBudgets, card, left} = planFor(book, pay);
    const open = (type, record) => html`data-open="budget" data-type="${type}" data-id="${record.id}" data-pay="${pay.start}"`;
    const row = item => html`<button type="button" class="line go" ${open(item.type, item.record)}>
        <span class="line-main"><span class="line-name">${nameOf(item.record)}${news(item) && html` <small class="once">${news(item)}</small>`}</span></span>
        ${item.note && html`<span class="line-note">${item.note}</span>`}<span class="line-amount">${item.skipped ? small('Left out') : about(item.amount)}</span></button>`;
    const group = (name, kind, amount, items, [text, type, addKind], more = '') => {
        const changed = items.filter(item => item.skipped || news(item)).length;
        return foldRow(name, html`${changed > 0 && html`${small(plural(changed, 'change'))} `}${about(amount)}`, html`${items.map(row)}${more}
            <button type="button" class="line add-row" data-open="budget" data-type="${type}" data-kind="${addKind}" data-pay="${pay.start}">${text}</button>`, patch(kind));
    };
    const savings = {...saving, skipped: thisTime(saving.record, pay).skip};
    return html`${heading(c, 'Plan')}${stepper(book, pay, 'planning')}
        ${left < 0 ? headline(shortBy(left), 'too much', 'over') : headline(whole(left), 'not planned', 'yours')}
        ${lead(html`<button type="button" class="link" data-open="paydays">Payday ${when(pay.start, book.today)}</button>`)}
        ${moneyBar({open: html`data-open="working" data-pay="${pay.start}"`, total: moneyIn, parts: [
            {kind: 'bills', amount: inBills}, {kind: 'budgets', amount: inBudgets}, {kind: 'others', amount: saving.amount}]})}
        <div class="claims brief">
            ${group('Comes in', '', moneyIn, incomes.map(item => ({type: 'income', ...item, skipped: thisTime(item.record, pay).skip})), ['Add income', 'income', 'everyday'])}
            ${group('Bills', 'bills', inBills, bills.map(bill => ({type: 'budget', record: bill.budget, amount: bill.expected, was: bill.was, skipped: bill.skipped, note: bill.due && shortDay(bill.due)})), ['Add a bill', 'budget', 'bill'])}
            ${group('Budgets', 'budgets', inBudgets, everyday.map(line => ({type: 'budget', record: line.budget, amount: line.limit, was: line.was, now: line.aDay ?? line.limit, skipped: line.skipped,
                note: !line.skipped && [line.byDay && whole(line.aDay) + ' a day', line.from > pay.start && 'from ' + shortDay(line.from)].filter(Boolean).join(', ')})), ['Add a budget', 'budget', 'everyday'], card > 0 && openRow(toRepay(book, pay), 'Credit card', 'The least FNB asks', about(card)))}
            ${openRow(open('saving', saving.record), 'Savings', '', savings.skipped ? small('Left out') : html`${news(savings) && html`${small(news(savings))} `}${about(saving.amount)}`, patch('others'))}</div>`;
}

/** "new", or "was R900": what is not the same as it was at the payday before. */
const news = ({amount, now = amount, was, skipped}) => skipped ? '' : was === null ? 'new' : Math.abs(was - now) >= 100 ? 'was ' + about(was) : '';

// ---------- Goal: how far am I? ----------

export function goal(c) {
    const {book} = c;
    const {goal} = book;
    if (!goal.target) {
        return html`<section class="empty"><h1>Save for something</h1>${lead('Say what it is and what it costs. Every payment to savings then counts towards it.')}
            <div class="buttons"><button type="button" data-open="goal">Set a goal</button></div></section>`;
    }
    const {percent, remaining} = goalProgress(goal);
    const since = savedIn(book, book.pay);
    const done = remaining === 0;
    const {steps, then} = savingAhead(book);
    const date = goalDate(book, c.now);
    const from = goal.usually !== goal.monthly && book.coming[0];
    const step = ({pay, amount, skip}) => openRow(html`data-open="budget" data-type="saving" data-id="saving" data-pay="${pay.start}"`,
        shortDay(pay.start), '', skip ? small('Left out') : about(amount));
    return html`<div class="dateline"><h1>${goal.name}</h1><button type="button" class="link" data-open="goal">Edit</button></div>
        ${headline(whole(goal.saved), 'saved', 'yours', html`data-count="${floorRand(goal.saved)}" data-part="goal"`)}
        ${lead(done ? 'You made it.' : 'of ' + whole(goal.target))}
        <div class="money goal" role="img" aria-label="${percent}% of your goal"><span class="money-bar"><i class="yours" data-bar="goal" style="width:${Math.min(100, goal.saved * 100 / goal.target).toFixed(2)}%"></i></span></div>
        <div class="buttons"><button type="button" data-open="entry" data-kind="save">Add to savings</button></div>
        <section class="ways brief">
            ${goRow(toCategory(SAVINGS), 'Since payday', '', withWord(about(Math.abs(since)), since < 0 ? 'taken out' : goal.monthly > 0 && !done ? 'of ' + whole(goal.monthly) : 'saved'))}
            ${!done && openRow(html`data-open="finish"`, 'Get there by', !steps.length && then > 0 && `at ${whole(then)} a payday${from ? ', from ' + shortDay(from.start) : ''}`, date ? monthOfGoal(date) : small(steps.length ? 'Not with this plan' : 'No plan yet'))}</section>
        ${!done && steps.length > 0 && section('What you plan to save', html`<div class="brief">${fold(steps.map(step))}
            ${openRow(html`data-open="finish"`, 'Every payday after that', '', about(then))}</div>`)}`;
}

/** "June 2030" */
const monthOfGoal = date => date === Infinity ? 'More than 100 years' : monthLong(monthOf(date));

/** "June 2030 at R3,000 every payday". The slider behind Get there by asks for this again. */
export function finish({book, now}, monthly) {
    if (monthly <= 0) return html`Move the slider to see when.`;
    const after = savingAhead(book).steps.at(-1);
    return html`<strong>${monthOfGoal(goalDate(book, now, monthly))}</strong> at ${whole(monthly)} every payday${after && ' after ' + shortDay(after.pay.start)}, ${about(monthly * 12 / 365)} a day`;
}

// ---------- Your credit card: when is it paid off? ----------

/**
 * What you owe, and how the repayments in your plan slice it down. Only the big number is certain:
 * it is what you said, minus what you paid since. The rest is worked out, see card.js.
 */
export function card(c) {
    const {book} = c, {card} = book;
    if (!card) {
        return html`${heading(c, 'Credit card')}${lead('Say what you owe and what your limit is. You see how your repayments bring it down, and when it is paid off.')}
            <div class="buttons"><button type="button" data-open="card">Add my card</button></div>`;
    }
    const steps = cardAhead(book), date = paidOffOn(steps), owes = card.owed > 0, over = card.owed - card.limit;
    const paid = inAndOut(book.rows.filter(row => same(row.category, card.category) && isIn(book.pay, row.date))).moneyOut;
    return html`${heading(c, 'Credit card', html`<button type="button" class="link" data-open="card" aria-label="Edit your credit card">Edit</button>`)}
        ${headline(about(card.owed), 'owed', '', html`data-count="${roundRand(card.owed)}" data-part="card"`)}
        ${lead(!owes ? 'Paid off.' : over > 0 ? html`<strong class="over">${shortBy(over)} over</strong> your limit of ${whole(card.limit)}` : `of your ${whole(card.limit)} limit`)}
        ${owes && html`${stairs(card.owed, steps, book.today)}
            <div class="buttons"><button type="button" data-open="entry" data-kind="card">I paid some</button></div>`}
        <section class="ways brief">
            ${owes && openRow(html`data-open="paid-off"`, 'Paid off', '', date ? dayOrMonth(book, date) : small('Not with this plan'))}
            ${owes && openRow(html`data-open="interest"`, 'Interest', '', date ? withWord(about(sum(steps, step => step.interest)), 'until then') : withWord(about(interestOver(card, card.owed, 30)), 'a month'))}
            ${goRow(toCategory(card.category, null, 'spent'), 'Since payday', '', withWord(about(paid), 'paid'))}</section>
        ${owes && repayments(book, steps)}
        ${owes && daysBetween(card.from, book.today) >= OLD_CARD && html`<p class="remark">You said this on ${shortDay(card.from)}. Used the card since? <button type="button" class="link" data-open="card">Update it</button></p>`}`;
}
const OLD_CARD = 7; // days
export const FAR = 300; // days: after that the month says enough

/** "19 Feb", or "June 2030" */
const dayOrMonth = (book, date) => daysBetween(book.today, date) < FAR ? shortDay(date) : monthLong(monthOf(date));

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
    const note = step => !step.planned ? 'The least FNB asks, ' + left(step)
        : step.planned < Math.min(step.least, step.owed + step.amount) ? html`<span class="over">FNB asks ${about(step.least)}</span>`
        : start(left(step)) + (step.planned - step.amount >= 100 ? `, with ${whole(step.planned - step.amount)} to spare` : '');
    // What you planned for after it is paid off is money you get back.
    const free = later ? [] : book.coming.filter(pay => !steps.some(step => step.pay === pay)).map(pay => ({pay, planned: plannedOff(book, pay)})).filter(item => item.planned > 0);
    return section('What you plan to pay', html`<div class="brief">${fold([
        ...steps.filter(step => step !== later && known.includes(step.pay)).map(step => openRow(toRepay(book, step.pay), step.pay === book.pay ? 'Before ' + shortDay(book.pay.end) : shortDay(step.date), note(step), about(step.amount))),
        ...free.map(({pay, planned}) => openRow(toRepay(book, pay), shortDay(pay.start), 'Not needed for your card any more', about(planned)))])}
        ${later && openRow(html`data-open="paid-off"`, 'Every payday after that', later.planned ? '' : 'The least FNB asks', about(later.amount))}</div>`);
}
const start = text => text[0].toUpperCase() + text.slice(1);

/** "19 Feb, with about R463 interest". The slider behind Paid off asks for this again. */
export function paidOff({book}, every = null) {
    const steps = cardAhead(book, every), date = paidOffOn(steps);
    const how = every ? ` at ${whole(every)} every payday` : ' with what you plan now';
    return date ? html`<strong>${dayOrMonth(book, date)}</strong>${how}, and about ${about(sum(steps, step => step.interest))} interest`
        : html`<strong>Never</strong>${how}. The interest alone is about ${about(interestOver(book.card, book.card.owed, 30))} a month`;
}

// ---------- To sort ----------

export function sort(c) {
    const {book} = c;
    const groups = unsorted(book);
    if (!groups.length) return html`${heading(c, 'To sort')}${lead('All sorted. Every payment has a category.')}`;
    return html`${heading(c, 'To sort')}${lead('Payments that look alike are together, so you decide once.')}
        <section>${groups.map(({newest, count, total}) => html`<button type="button" class="line go" data-open="${newest.typed ? 'entry' : 'payment'}" data-id="${newest.id}">
            <span class="line-main"><span class="line-name">${shortName(newest.text)}</span>
                <span class="line-note">${count === 1 ? day(newest.date, book.today) : count + ' payments, last on ' + shortDay(newest.date)}</span></span>
            <span class="line-amount ${newest.amount > 0 ? 'money-in' : ''}">${count === 1 ? payment(newest.amount) : rand(total)}</span></button>`)}</section>`;
}

// ---------- Settings ----------

/** One line for everything you can set, with how it is now at the end. */
export function settings(c) {
    const {book, now} = c;
    const next = book.paydays.find(date => date > book.today);
    const look = (choice, name) => html`<label class="chip"><input type="radio" name="theme" value="${choice}" ${c.theme === choice && 'checked'}><span>${name}</span></label>`;
    const press = (action, name, note) => html`<button type="button" class="line" data-do="${action}">${inRow(name, '', small(note))}</button>`;
    return html`${heading(c, 'Settings')}
        <fieldset class="look"><legend>Light or dark</legend><div class="chips">${look('light', 'Light')}${look('dark', 'Dark')}${look('auto', 'Same as my device')}</div></fieldset>
        <section class="ways brief">
            ${openRow(html`data-open="import"`, 'Update from FNB', '', small(now.statementDate ? 'up to ' + shortDay(now.statementDate) : 'no statement yet'))}
            ${openRow(html`data-open="paydays"`, 'Paydays', '', small(next ? 'next on ' + shortDay(next) : 'next one not known'))}
            ${openRow(html`data-open="incomes"`, 'Income', '', small(book.incomes.length > 1 ? book.incomes.length : book.incomes[0]?.category ?? 'nothing yet'))}
            ${goRow('#/card', 'Credit card', '', book.card ? withWord(about(book.card.owed), 'owed') : small('none yet'))}</section>
        ${section('Categories', html`<div class="ways brief">
            ${goRow('#/rules', 'Sorting rules', '', small(book.rules.length))}
            ${goRow('#/totals', 'What counts', '', small(book.leftOut.length ? book.leftOut.length + ' left out' : 'everything'))}</div>`)}
        ${section('Your data', html`<p class="muted">${c.store.name ? 'Signed in as ' + c.store.name + '. The same on every device.' : 'Only in this browser, for now.'}</p><div class="ways brief">
            ${press('download', 'Save a backup', 'all in one file')}
            ${openRow(html`data-open="backup"`, 'Put a backup back', '', small('replaces everything'))}
            ${openRow(html`data-open="erase"`, 'Delete everything', '', small('and start over'))}
            ${c.store.name && press('leave', 'Sign out', 'and clear this device')}</div>`)}`;
}

/** The rules, by the category they lead to. */
export function rules(c) {
    const {book} = c;
    const groups = Map.groupBy(book.rules.toReversed(), rule => rule.category);
    const names = [...groups.keys()].sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1);
    const ruleLine = rule => html`<div class="line"><span class="line-main"><span class="line-name raw">${rule.keyword}</span>
        ${rule.amount !== null && html`<span class="line-note">around ${payment(rule.amount)}</span>`}</span>
        <button type="button" class="link" data-do="remove-rule" data-id="${rule.id}" aria-label="Delete the rule for ${rule.keyword}">Delete</button></div>`;
    return html`${heading(c, 'Sorting rules')}${lead('Words in the bank\u2019s description decide the category. The longest words win.')}
        <section class="ways brief">
            <details><summary>Add a rule</summary><form class="add-rule" data-form="rule"><label>Words to look for<input type="text" name="keyword" placeholder="like UBER EATS" required maxlength="80"></label>
                <label>Category<input type="text" name="category" placeholder="like Food" list="names" required maxlength="50"></label><button type="submit">Add</button></form></details>
            <datalist id="names">${categoryNames(book).map(name => html`<option value="${name}"></option>`)}</datalist>
            ${names.map(name => foldRow(name, small(groups.get(name).length), groups.get(name).map(ruleLine)))}
            <details><summary>Shops the app already knows</summary>
                <dl class="shops">${Object.entries(KNOWN_SHOPS).map(([category, shops]) => html`<div><dt>${category}</dt><dd>${shops.join(', ')}</dd></div>`)}</dl></details></section>`;
}

/** Which categories are in your totals. The ones you left out go first, because those are the news. */
export function totals(c) {
    const {book, now} = c;
    const names = categoryNames(book).filter(name => !same(name, SAVINGS));
    const off = names.filter(name => isOut(book, name)), on = names.filter(name => !isOut(book, name));
    const row = name => html`<button type="button" class="line" role="switch" aria-checked="${isOut(book, name) ? 'false' : 'true'}" data-do="left-out" data-category="${name}">
        <span class="line-main"><span class="line-name">${name}</span></span><span class="switch" aria-hidden="true"></span></button>`;
    return html`${heading(c, 'What counts')}${now.toPassOn > 0 && headline(whole(now.toPassOn), 'not yours')}
        ${lead(now.toPassOn > 0 ? 'You received this for someone else, and have not sent it on yet.' : 'Switch a category off when the money is not yours, like money you receive and send straight on.')}
        <section class="ways brief">${off.map(row)}${on.length > 0 && html`<details ${!off.length && html`open`}><summary>${on.length} that count</summary>${on.map(row)}</details>`}</section>`;
}
