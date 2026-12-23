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
// A tap on a row shows more. Changing something is always a button.

import {html, icon, ICONS} from './html.js';
import {about, centsPart, floorRand, payment, rand, shortBy, sum, whole} from './money.js';
import {addDays, day, daysBetween, monthLong, shortDay, when} from './dates.js';
import {billsIn, budgetsIn, changesIn, DAYS_FOR_THE_BANK, dailyPlan, everydayLine, goalProgress, historyOf, inAndOut, noSpendDays, planFor, savedIn, spendingIn, unsorted, usualSpending} from './engine.js';
import {budgetsFor, covers, isShared, listOf, membersOf, nameOf, thisTime} from './plan.js';
import {categoryNames, isIn, isWaitingForPay, possiblePay} from './book.js';
import {KNOWN_SHOPS, normalise, SAVINGS, same, shortName, UNSORTED} from './rules.js';
import {warnings} from './warnings.js';
import {bars, claims, moneyBar, pace, ruler} from './charts.js';
import {oldStatement, remark} from './voice.js';

const NEW_PAY_DAYS = 7; // how long Home looks back at the stretch before

/** An address in the app, such as #/spending?pay=2026-06-12 */
export function link(page, params = {}) {
    const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();
    return '#/' + page + (query ? '?' + query : '');
}

/** Wherever you see a category, it leads to the same place. */
const toCategory = (name, pay) => same(name, SAVINGS) ? '#/goal' : name === UNSORTED ? '#/sort' : link('category', {name, pay: pay?.start});

const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');
const upTo = pay => shortDay(addDays(pay.end, -1));
const stretch = pay => shortDay(pay.start) + ' to ' + upTo(pay);
const findPay = (book, start) => book.pays.find(pay => pay.start === start) ?? book.pay;
/** Your own words for what you typed in, a readable name for what the bank wrote. */
const title = row => row.typed ? row.text : shortName(row.text);
const categoryLabel = name => name === UNSORTED ? 'To sort' : name;
const isOut = (book, name) => book.leftOut.some(other => same(other, name));

// ---------- Pieces that more than one page uses ----------

/** The big number at the top. Every page starts with one, and with one sentence about it. */
const figure = (cents, extra = '') => html`<p class="figure" ${extra}><span>${whole(cents)}</span><small>${centsPart(cents)}</small></p>`;

/** The big number with one word that says what it is. */
const headline = (text, word, kind = '', extra = '') => html`<p class="figure" ${extra}><span>${text}</span> <em class="${kind}">${word}</em></p>`;

/** A list with a heading. */
const section = (heading, content, side = '') => html`<section><h2>${heading}${side && html`<span class="side">${side}</span>`}</h2>${content}</section>`;

const inRow = (name, note, amount) => html`<span class="line-main"><span class="line-name">${name}</span>${note && html`<span class="line-note">${note}</span>`}</span>
    ${amount !== '' && html`<span class="line-amount">${amount}</span>`}`;

/** A row that takes you somewhere. The arrow comes from style.css. */
const goRow = (href, name, note = '', amount = '', before = '') => html`<a class="line" href="${href}">${before}${inRow(name, note, amount)}</a>`;

/** A row that opens a drawer. */
const openRow = (open, name, note = '', amount = '', before = '') => html`<button type="button" class="line go" ${open}>${before}${inRow(name, note, amount)}</button>`;

/** An amount with a word that says what it is. */
const withWord = (amount, word, kind = '') => html`<span class="${kind}">${amount}</span> <small>${word}</small>`;

/**
 * How much of a budget is gone. The mark is how much of the time is gone: if the bar is past
 * it, you spend faster than the days go by.
 * @param name lets feel.js recognise the bar, so it can glide to its new length
 */
const meter = (line, name, pace) => html`<span class="meter ${line.over ? 'is-over' : ''}">${line.parts.length ? line.parts.filter(part => part.spent).map(part =>
        html`<span data-bar="${name} ${part.category}" style="width:${part.spent * 100 / Math.max(line.limit, line.spent)}%"></span>`) : html`<span data-bar="${name}" style="width:${line.percent}%"></span>`}
    ${pace && line.begun && !line.over && html`<i style="left:${line.timePercent}%"></i>`}</span>`;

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
            <span class="line-note">${soon(c.book, pay, bill)}</span><span class="line-amount">${whole(bill.paid ? bill.spent : bill.left)}</span></a></div>`;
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
    const amount = line.skipped ? html`<small>Left out</small>`
        : !current ? html`${line.over > 0 && html`<strong class="over">${whole(line.over)} over</strong> `}${about(line.spent)} <small>of ${whole(line.limit)}</small>`
        : line.over ? html`<strong class="over">${whole(line.over)} over</strong>`
        : html`${line.tooFast && html`<strong class="over">Too fast</strong> `}${withWord(whole(line.left), 'left')}`;
    return html`<a class="line stacked" href="${toBudget(line.budget, pay)}"><span class="line-main">
        <span class="line-top"><span class="line-name">${line.name}${later ? html` <small class="once">from ${shortDay(line.from)}</small>` : line.once !== null && !line.skipped && thisOnce}</span><span class="line-amount">${amount}</span></span>
        ${!line.skipped && !later && html`${meter(line, category, current)}${line.parts.length > 0 && html`<span class="line-note">${line.parts.map(part => `${part.category} ${about(part.spent)}`).join(' \u00b7 ')}</span>`}`}</span></a>`;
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
    return html`<div class="stepper">${step(all[at - 1], 'The payday before', ICONS.back)}<strong>${stretch(pay)}</strong>${step(all[at + 1], 'The payday after', ICONS.next)}</div>`;
};

/** Shows the first few, and the rest after a tap. */
const fold = (items, count) => html`${items.slice(0, count)}
    ${items.length > count && html`<details><summary>${items.length - count} more</summary>${items.slice(count)}</details>`}`;

const welcome = () => html`<section class="empty"><h1>Start with your statement</h1>
    <p>Download your transaction history from FNB and add it here.</p>
    <div class="buttons"><button type="button" data-open="import">Add my statement</button>
    <button type="button" class="quiet" data-open="backup">Put a backup back</button></div></section>`;

// ---------- Home: am I OK? ----------

export function home(c) {
    const {book} = c;
    if (!book.rows.length) return welcome();
    const early = possiblePay(book);
    const toSort = unsorted(book);
    const more = [lastTime(c), toSort.length > 0 && goRow('#/sort', 'To sort', '', plural(toSort.length, 'payment'))].filter(Boolean);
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
        return html`${top('')}${figure(has, html`data-count="${has}" data-part="waiting"`)}
            <p class="lead">${pay.start === today ? 'It is payday' : 'It was payday on ' + day(pay.start, today)}. This is without your new salary.</p>
            <button type="button" data-open="entry" data-kind="payday">I was paid</button>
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

/** The bar in words: what you have, and what already has a job. */
function claimRows(c, yours = null) {
    const {book, now} = c;
    const patch = kind => html`<i class="patch ${yours?.includes(kind) ? 'yours' : kind}"></i>`;
    const late = now.toPay.filter(bill => bill.due && bill.due < book.today);
    const hasBudgets = budgetsFor(book, book.pay).some(budget => !budget.fixed);
    return html`<div class="claims brief">
        ${yours && openRow(html`data-open="have"`, 'You have', '', whole(now.balance + now.added), patch(''))}
        ${now.bills.length > 0 && goRow('#/bills', now.toPay.length ? 'Bills to pay' : 'Bills',
            late.length === 1 ? late[0].budget.category + ' is late' : late.length > 1 && late.length + ' are late', now.toPay.length ? whole(now.billsTotal) : html`<small>All paid</small>`, patch('bills'))}
        ${now.toPassOn > 0 && goRow('#/totals', 'Not yours', '', whole(now.toPassOn), patch('others'))}
        ${hasBudgets && goRow('#/budget', 'Kept for budgets', budgetTrouble(c), whole(now.setAside), patch('budgets'))}</div>`;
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
    return pay && pay.start !== book.rows.at(-1)?.date && daysBetween(book.pay.start, book.today) < NEW_PAY_DAYS ? pay : null;
};

/** For a week after payday: how the stretch before it went. */
function lastTime({book, now}) {
    const pay = justDone(book);
    if (!pay) return '';
    if (now.statementDate < addDays(pay.end, -DAYS_FOR_THE_BANK)) { // most of it is still a guess
        return openRow(html`data-open="import"`, 'Last time', '', html`<small>Update to see how it went</small>`);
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
    const all = budgetsIn(book, pay).bills.toSorted((a, b) => Number(isOpen(b)) - Number(isOpen(a)));
    const paid = whole(sum(spentOn(book, pay, isBill), item => item.spent));
    const busy = current && now.toPay.length > 0;
    const show = current ? billsToShow(c).map(bill => billLine(c, pay, bill, bill.paid)) : all.map(bill => billLine(c, pay, bill));
    const done = current ? all.filter(bill => !isOpen(bill)).map(bill => billLine(c, pay, bill)) : [];
    const history = perPayday(book, pay, isBill);
    return html`${stepper(book, pay, 'bills')}<h1>Bills</h1>
        ${busy ? headline(whole(now.billsTotal), 'to pay') : headline(paid, 'paid')}
        <p class="until">${busy ? paid + ' paid so far' : current && all.length > 0 ? 'Nothing more until payday' : ''}</p>
        <div class="split"><div>
            ${current && all.length > 0 && ruler(book, now, c.arriving)}
            <div class="brief">${show}${done.length > 0 && html`<details><summary>${done.length} done</summary>${done}</details>`}
                ${current && addRow('Add a bill', 'bill')}</div>
        </div><div>
            ${history.length > 1 && section('Per payday', bars(history, pay, p => link('bills', {pay: p.start})))}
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
    if (!book.rows.length) return welcome();
    const pay = findPay(book, params.pay);
    const {categories, moneyIn, moneyOut, saved} = spendingIn(book, pay);
    const less = moneyIn - moneyOut;
    const calm = pay === book.pay ? 0 : noSpendDays(book, pay).length;
    return html`${stepper(book, pay, 'spending')}<h1 class="hidden">Spending</h1>
        ${headline(whole(moneyOut), 'spent')}
        <p class="until">${less < 0 ? html`<strong class="over">${shortBy(less)} more</strong> than came in` : whole(less) + ' less than came in'}${calm > 0 && `, ${plural(calm, 'day')} without spending`}</p>
        ${pay === justDone(book) && less - saved >= 10000 && html`<div class="buttons"><button type="button" class="quiet" data-open="entry" data-kind="save">Save some for ${book.goal.name}</button></div>`}
        <section>${categoryRows(categories, pay, 4)}</section>
        <section class="ways brief">${goRow(link('flow', {pay: pay.start}), 'In and out', '', withWord(whole(moneyIn), 'in'))}
            ${goRow(link('payments', {pay: pay.start}), 'Every payment', '', book.rows.filter(row => isIn(pay, row.date)).length)}</section>`;
}

/** What came in next to what went out, now and at the paydays before. */
export function flow({book, params}) {
    const pay = findPay(book, params.pay);
    const data = spendingIn(book, pay);
    const left = data.moneyIn - data.moneyOut - data.saved;
    const inBills = sum(spentOn(book, pay, isBill), item => item.spent);
    const to = page => link(page, {pay: pay.start});
    return html`${stepper(book, pay, 'flow')}<h1>In and out</h1>
        ${left < 0 ? headline(shortBy(left), 'more out than in', 'over') : headline(whole(left), pay === book.pay ? 'not spent yet' : 'left over', 'yours')}
        ${(data.moneyIn > 0 || data.moneyOut > 0) && moneyBar({total: {name: 'Came in', amount: data.moneyIn, href: to('income')}, parts: [
            {name: 'Bills', kind: 'bills', amount: inBills, href: to('bills')},
            {name: 'The rest', kind: 'budgets', amount: data.moneyOut - inBills, href: to('others')},
            {name: 'Saved', kind: 'others', amount: data.saved, href: '#/goal'}]})}
        <div class="split"><div>
            ${data.history.length > 1 && section('Per payday', bars(data.history.map(h => ({pay: h.pay, values: [h.moneyIn, h.moneyOut]})), pay,
                (p, bar) => link(bar === 0 ? 'income' : bar === 1 ? 'spending' : 'flow', {pay: p.start}), ['In', 'Out']))}
        </div><div>
            ${data.leftOut.length > 0 && section('Not counted', html`<div class="brief">${data.leftOut.map(left => goRow(toCategory(left.name, pay), left.name, '', whole(left.moneyOut || left.moneyIn)))}</div>`)}
        </div></div>`;
}

const isBill = (book, category, pay) => budgetsFor(book, pay).some(b => b.fixed && same(b.category, category));
const isOther = (...it) => !isBill(...it);
const isUnplanned = (book, category, pay) => !budgetsFor(book, pay).some(b => covers(b, category));

/** What went to one kind of category, and how much that was at every payday. */
const spentOn = (book, pay, isKind) => spendingIn(book, pay).categories.filter(item => isKind(book, item.category, pay));
const perPayday = (book, pay, isKind) => spendingIn(book, pay).history.map(h => ({pay: h.pay, values: [sum(spentOn(book, h.pay, isKind), item => item.spent)]}));

/** Categories with a bar behind each, so you see at once which one is big. */
const categoryRows = (categories, pay, count) => categories.length ? html`<div class="brief">${fold(categories.map(item => html`<a class="line stacked" href="${toCategory(item.category, pay)}">
    <span class="line-main"><span class="line-top"><span class="line-name">${item.category === UNSORTED ? 'Not sorted yet' : item.category}</span><span class="line-amount">${about(item.spent)}</span></span>
    <span class="meter plain"><span data-bar="spent ${item.category}" style="width:${item.spent * 100 / categories[0].spent}%"></span></span></span></a>`), count)}</div>` : html`<p class="muted">Nothing in these days.</p>`;

// ---------- What one part of a chart is made of ----------

/** Everything that came in: which payments, and how it compares with other paydays. */
export function income(c) {
    const {book, params} = c;
    const pay = findPay(book, params.pay);
    const rows = book.rows.filter(row => row.amount > 0 && isIn(pay, row.date) && book.counts(row)).sort((a, b) => b.amount - a.amount);
    const {history, leftOut} = spendingIn(book, pay);
    return partOf({pay, book, page: 'income', name: 'Came in', word: plural(rows.length, 'payment'), total: sum(rows, row => row.amount),
        list: rows.length ? rows.map(row => paymentLine(c, row, shortDay(row.date) + ' · ' + categoryLabel(row.category))) : html`<p class="muted">Nothing in these days.</p>`,
        history: history.map(h => ({pay: h.pay, values: [h.moneyIn]})),
        more: leftOut.filter(left => left.moneyIn).map(left => goRow(toCategory(left.name, pay), left.name, 'Not counted', whole(left.moneyIn)))});
}

/** What went to everything except bills, and what went to things that are not in your plan at all. */
export const others = c => part(c, 'others', 'The rest', isOther);
export const unplanned = c => part(c, 'unplanned', 'Without a budget', isUnplanned);

function part({book, params}, page, name, isKind) {
    const pay = findPay(book, params.pay);
    const categories = spentOn(book, pay, isKind);
    return partOf({pay, book, page, name, word: 'spent', total: sum(categories, item => item.spent), list: categoryRows(categories, pay, 8), history: perPayday(book, pay, isKind)});
}

const partOf = ({pay, book, page, name, word, total, list, history, more = []}) => html`${stepper(book, pay, page)}<h1>${name}</h1>${headline(whole(total), word)}
    <div class="split"><div><section>${list}</section>${more.length > 0 && html`<section class="ways">${more}</section>`}</div>
        <div>${history.length > 1 && section('Per payday', bars(history, pay, p => link(page, {pay: p.start})))}</div></div>`;

// ---------- One category: everything about it in one place ----------

export function category(c) {
    const {book, params} = c;
    const pay = findPay(book, params.pay);
    const name = categoryNames(book).find(other => same(other, params.name)) ?? params.name ?? '';
    const budget = budgetsFor(book, pay).find(b => covers(b, name));
    if (budget && isShared(budget)) return params.together ? together(c, pay, budget) : sharing(c, pay, budget, name);
    const rows = book.rows.filter(row => same(row.category, name));
    const here = rows.filter(row => isIn(pay, row.date));
    const {moneyIn, moneyOut} = inAndOut(here);
    const income = !budget && !moneyOut && rows.every(row => row.amount > 0) && rows.length > 0;
    const history = historyOf(book, name, income);
    const usual = usualSpending(book).perMonth(name);
    const current = pay === book.pay;
    const line = budget && !budget.fixed ? everydayLine(book, budget, pay) : null;
    const bills = budget?.fixed ? billsIn(book, pay).filter(bill => bill.budget.id === budget.id) : [];
    return html`${stepper(book, pay, 'category', {name})}
        <h1>${name}</h1>${headline(rand(income ? moneyIn : line ? line.spent : moneyOut), income ? 'came in' : bills.length ? 'paid' : 'spent')}
        <p class="lead">${income ? '' : line ? standingOf(book, line, current) : bills.length ? billsOf(c, bills, current) : isOut(book, name) ? 'It does not count in your totals.' : usual !== null ? `Lately about ${whole(usual)} a month.` : ''}</p>
        ${line && !line.byDay && !line.skipped && html`<div class="big-meter">${meter(line, name, current)}${current && !line.over && html`<p class="muted">The mark is how much of the time is gone.</p>`}</div>`}
        ${current && (line ? line.once : bills.find(isOpen)?.once ?? null) !== null && html`<p class="muted">Just this time. Usually it is ${whole((line ?? bills[0]).usual)}${budget.perDay && ' a day'}.</p>`}
        ${budget?.only && html`<p class="muted">This ${budget.fixed ? 'bill' : 'budget'} is only for ${stretch(pay)}.</p>`}
        <div class="buttons">${current && bills.filter(isOpen).slice(0, 1).map(bill => html`<button type="button" data-open="entry" data-bill="${budget.id}" data-due="${bill.due ?? ''}">I paid this</button>`)}
            ${!income && html`<button type="button" class="quiet" data-open="budget" ${budget ? html`data-id="${budget.id}"` : html`data-category="${name}"`}>${
            budget?.fixed ? 'Edit this bill' : budget ? 'Edit this budget' : 'Set a budget'}</button>`}</div>
        <div class="split"><div>
            ${line?.byDay && line.begun && !line.skipped && byDay(book, line)}
            ${history.length > 1 && history.some(h => h.values[0]) && section('Per payday', bars(history, pay, p => link('category', {name, pay: p.start})))}
        </div><div>
            ${section('Payments', here.length ? here.map(row => paymentLine(c, row, day(row.date, book.today))) : html`<p class="muted">None in these days.</p>`)}
            ${smallBuys(line)}
        </div></div>`;
}

/** A budget that categories share: how much is left for all of them, and who used what. */
function together(c, pay, budget) {
    const {book} = c;
    const current = pay === book.pay;
    const line = everydayLine(book, budget, pay);
    const names = membersOf(budget);
    const here = book.rows.filter(row => covers(budget, row.category) && isIn(pay, row.date));
    const history = names.map(name => historyOf(book, name, false));
    const perPay = history[0].map(({pay}, i) => ({pay, values: [sum(history, one => one[i].values[0])]}));
    return html`${stepper(book, pay, 'category', {name: budget.category, together: 'yes'})}
        <h1>${line.name}</h1>${headline(rand(line.spent), 'spent')}
        <p class="lead">${standingOf(book, line, current)}</p>
        ${!line.byDay && !line.skipped && html`<div class="big-meter">${meter(line, budget.category, current)}${current && !line.over && html`<p class="muted">The mark is how much of the time is gone.</p>`}</div>`}
        ${current && line.once !== null && html`<p class="muted">Just this time. Usually it is ${whole(line.usual)}${budget.perDay && ' a day'}.</p>`}
        ${budget.only && html`<p class="muted">This budget is only for ${stretch(pay)}.</p>`}
        <div class="buttons"><button type="button" class="quiet" data-open="budget" data-id="${budget.id}">Edit this budget</button></div>
        <div class="split"><div>
            ${section('Who used what', line.parts.map(part => goRow(toCategory(part.category, pay), part.category, '', about(part.spent))), `${whole(line.limit / names.length)} each if split evenly`)}
            ${line.byDay && line.begun && !line.skipped && byDay(book, line)}
            ${perPay.length > 1 && perPay.some(h => h.values[0]) && section('Per payday', bars(perPay, pay, p => link('category', {name: budget.category, together: 'yes', pay: p.start})))}
        </div><div>
            ${section('Payments', here.length ? here.map(row => paymentLine(c, row, `${day(row.date, book.today)} \u00b7 ${row.category}`)) : html`<p class="muted">None in these days.</p>`)}
            ${smallBuys(line)}
        </div></div>`;
}

const allOf = parts => parts.length === 2 ? 'both' : `all ${parts.length}`;

/** One of the categories that share a budget: its own payments, and what is left for all of them. */
function sharing(c, pay, budget, name) {
    const {book} = c;
    const current = pay === book.pay;
    const line = everydayLine(book, budget, pay);
    const here = book.rows.filter(row => same(row.category, name) && isIn(pay, row.date));
    const history = historyOf(book, name, false);
    const left = line.over ? html`<strong class="over">${rand(line.over)} over together.</strong>` : html`<strong>${rand(line.left)}</strong> ${current ? `left for ${allOf(line.parts)}.` : 'was not used.'}`;
    return html`${stepper(book, pay, 'category', {name})}
        <h1>${name}</h1>${headline(rand(inAndOut(here).moneyOut), 'spent')}
        <p class="lead">Shares ${whole(line.limit)} with ${listOf(membersOf(budget).filter(other => !same(other, name)))}. ${line.skipped ? 'Left out this time.' : left}</p>
        <div class="brief">${budgetLine(c, pay, line)}</div>
        <div class="split"><div>
            ${history.length > 1 && history.some(h => h.values[0]) && section('Per payday', bars(history, pay, p => link('category', {name, pay: p.start})))}
        </div><div>
            ${section('Payments', here.length ? here.map(row => paymentLine(c, row, day(row.date, book.today))) : html`<p class="muted">None in these days.</p>`)}
        </div></div>`;
}

const smallBuys = line => line?.small.length > 0 && html`<p class="muted">${plural(line.small.length, 'small buy')}, ${rand(sum(line.small, row => -row.amount))}${line.small.length > 1 ? ' together' : ''}, ${line.small.length === 1 ? 'does' : 'do'} not count.</p>`;

/** One sentence about a bill, or two if it goes off twice before payday. */
function billsOf({book}, bills, current) {
    const usual = usualSpending(book).perMonth(bills[0].budget.category);
    return html`${bills.map(bill => bill.skipped ? ' Left out this time.' : bill.paid ? '' : !current ? ' It was not paid.'
        : html` <strong>${rand(bill.left)}</strong> ${bill.spent ? 'is still open' : bill.due ? `is due ${day(bill.due)}, ${when(bill.due, book.today)}` : 'is due right after payday'}.`)}${
        usual !== null && ` Lately about ${whole(usual)} a month.`}`;
}

/** One sentence about an everyday budget. */
function standingOf(book, line, current) {
    const of = html`of ${whole(line.limit)}`;
    if (line.skipped) return html`${of}. Left out this time.`;
    if (line.over) return html`${of}. <strong class="over">${rand(line.over)} over.</strong>`;
    if (!current) return html`${of}. ${rand(line.left)} was not used.`;
    if (!line.begun) return html`${of}. It starts ${when(line.from, book.today)}, on ${shortDay(line.from)}${line.byDay ? `, at ${whole(line.aDay)} a day` : ''}.`;
    if (!line.byDay && line.parts.length) return html`${of}. <strong>${rand(line.left)}</strong> left for ${allOf(line.parts)}.${line.tooFast && html` <strong class="over">Going too fast.</strong>`}`;
    if (!line.byDay) return html`${of}. ${line.tooFast ? html`<strong class="over">Going too fast.</strong>` : html`<strong>${rand(line.left)} left.</strong>`}`;
    const plan = dailyPlan(book, line);
    if (!plan.counted) return html`${of}. Nothing to count yet.`;
    return html`${of}. <strong class="${plan.ahead < 0 ? 'over' : ''}">${plan.ahead === 0 ? 'Exactly on plan' : rand(Math.abs(plan.ahead)) + (plan.ahead < 0 ? ' over' : ' under') + ' your plan'}.</strong>
        ${plan.daysLeft > 0 && `From here ${whole(plan.fromHere)} a day.`}`;
}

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
    const pay = findPay(book, params.pay);
    return html`${stepper(book, pay, 'payments')}<h1>Payments</h1>
        <form class="search" role="search"><input type="search" name="text" placeholder="Shop, person or category" aria-label="Search payments" value="${search.text}">
            <div class="chips">
                <label class="chip"><input type="radio" name="sort" value="new" ${search.sort !== 'big' && html`checked`}><span>Newest</span></label>
                <label class="chip"><input type="radio" name="sort" value="big" ${search.sort === 'big' && html`checked`}><span>Biggest</span></label>
                <label class="chip"><input type="checkbox" name="all" ${search.all && html`checked`}><span>All paydays</span></label></div></form>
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
    const total = html`<p class="muted">${plural(rows.length, 'payment')}, ${rand(out(rows))} out</p>`;
    if (search.sort === 'big') {
        return html`${total}${rows.toSorted((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).map(row => paymentLine(c, row, shortDay(row.date) + ' · ' + categoryLabel(row.category)))}`;
    }
    return html`${total}${[...Map.groupBy(rows, row => row.date)].map(([date, list]) => html`<div class="day">
        <h3><span>${day(date, book.today)}</span>${out(list) > 0 && html`<span>${rand(out(list))}</span>`}</h3>
        ${list.map(row => paymentLine(c, row, categoryLabel(row.category)))}</div>`)}`;
}

// ---------- Budget: what is left of it? ----------

export function budget(c) {
    const {book, now, params} = c;
    const pay = findPay(book, params.pay);
    const here = pay === book.pay;
    const data = budgetsIn(book, pay);
    const inBills = here ? (now.toPay.length ? withWord(whole(now.billsTotal), 'to pay') : html`<small>${data.bills.length ? 'All paid' : 'None yet'}</small>`) : withWord(about(sum(spentOn(book, pay, isBill), item => item.spent)), 'paid');
    return html`${stepper(book, pay, 'budget')}<h1 class="hidden">Budget</h1>
        ${budgetTop(c, pay, data)}
        <section class="brief">${data.everyday.map(line => budgetLine(c, pay, line))}${here && addRow('Add a budget', 'everyday')}</section>
        <section class="ways brief">
            ${goRow(link('bills', {pay: pay.start}), 'Bills', '', inBills)}
            ${data.unbudgeted.length > 0 && goRow(link('unplanned', {pay: pay.start}), 'Without a budget', '', withWord(about(sum(data.unbudgeted, item => item.spent)), 'spent'))}
            ${here && goRow('#/ahead', 'Plan ahead', '', book.coming[0] && html`<small>from ${shortDay(book.coming[0].start)}</small>`)}</section>`;
}

/** What is left in your budgets. For an earlier payday: what was left of your money after the plan. */
function budgetTop({book, now}, pay, data) {
    if (pay !== book.pay) {
        const rest = data.unplanned; // what came in, minus the plan and what went out next to it
        return html`${rest < 0 ? headline(shortBy(rest), 'over', 'over') : headline(whole(rest), 'not planned', 'yours')}
            <p class="until">${rest < 0 ? 'planned and spent more than came in' : 'left after the plan'}</p>
            ${moneyBar({open: html`data-open="working" data-pay="${pay.start}"`, total: {name: 'Came in', amount: data.moneyIn}, parts: [
                {name: 'Bills', kind: 'bills', amount: sum(data.bills.filter(b => !b.skipped), b => Math.max(b.expected, b.spent))},
                {name: 'Budgets', kind: 'budgets', amount: sum(data.everyday.filter(l => !l.skipped), l => l.limit)},
                {name: 'Other', kind: 'others', amount: sum(data.unbudgeted, u => u.spent) + data.saved}]})}`;
    }
    if (isWaitingForPay(book)) {
        return html`${headline(whole(now.balance + now.added), 'on hand')}
            <p class="until">Without your new salary. That is not in yet.</p><div class="buttons"><button type="button" data-open="entry" data-kind="payday">I was paid</button></div>`;
    }
    if (!data.everyday.length) {
        return html`<p class="figure"><span>No budgets yet</span></p><p class="until">Say what something may cost until payday, and you see what is left of it.</p>`;
    }
    return html`${headline(whole(now.setAside), 'left', 'yours', html`data-count="${floorRand(now.setAside)}" data-part="budgets ${pay.start}"`)}
        <p class="until">${now.afterBills < 0 ? html`but you are <strong class="over">${shortBy(now.afterBills)} short</strong> for your bills`
            : now.free < 0 ? html`<strong class="over">${shortBy(now.free)} more</strong> than you have after bills` : 'for ' + plural(daysBetween(book.today, pay.end), 'day')}</p>`;
}

// ---------- Plan ahead ----------

/** The paydays you can already plan, and everything that is not as usual. */
export const ahead = ({book}) => html`<h1>Plan ahead</h1><p class="until">Every payday starts as a copy of your plan now.</p>
    <div class="split"><div>${comingUp(book)}</div><div>${changes(book)}</div></div>`;

/** The paydays you can already plan, and what is left of each. */
const comingUp = book => section('Paydays', html`<div class="brief">${book.coming.slice(0, 3).map(pay => {
    const {left} = planFor(book, pay);
    return goRow(link('planning', {pay: pay.start}), stretch(pay), '', left < 0 ? withWord(shortBy(left), 'too much', 'over') : withWord(whole(left), 'not planned'));
})}<button type="button" class="line add-row" data-open="paydays">${book.coming.length ? 'Add a payday' : 'Add your next payday to plan it'}</button></div>`);

/** Everything that is not as usual, or will change, with a way to change it or put it back. */
const changes = book => section('Changes', html`<div class="brief">${fold(changesIn(book).map(changeLine), 5)}
    <button type="button" class="line add-row" data-open="pick-budget">Change something once</button></div>`);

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
 * every row can be changed: just for that payday, or from then on.
 */
export function planning({book, params}) {
    const pay = book.coming.find(other => other.start === params.pay) ?? book.coming[0];
    if (!pay) return ahead({book}); // nothing to plan before the app knows a next payday
    const {incomes, bills, everyday, saving, moneyIn, inBills, inBudgets, left} = planFor(book, pay);
    const row = (type, record, {name = nameOf(record), amount, was, now = amount, note = null, skipped = false}) => {
        const news = skipped ? null : was === null ? 'new' : Math.abs(was - now) >= 100 && 'was ' + whole(was);
        return html`<button type="button" class="line go" data-open="budget" data-type="${type}" data-id="${record.id}" data-pay="${pay.start}">
            <span class="line-main"><span class="line-name">${name}${news && html` <small class="once">${news}</small>`}</span></span>
            ${note && html`<span class="line-note">${note}</span>`}<span class="line-amount">${skipped ? html`<small>Left out</small>` : about(amount)}</span></button>`;
    };
    const here = changesIn(book).filter(change => change.pay === pay);
    const add = (text, type, kind) => html`<button type="button" class="line add-row" data-open="budget" data-type="${type}" data-kind="${kind}" data-pay="${pay.start}">${text}</button>`;
    return html`${stepper(book, pay, 'planning')}<h1 class="hidden">Plan for ${stretch(pay)}</h1>
        ${headline(left < 0 ? shortBy(left) : whole(left), left < 0 ? 'too much' : 'not planned', left < 0 ? 'over' : 'yours')}
        <p class="until"><button type="button" class="link" data-open="paydays">Payday ${when(pay.start, book.today)}</button>, for ${daysBetween(pay.start, pay.end)} days</p>
        ${moneyBar({open: html`data-open="working" data-pay="${pay.start}"`, total: {name: 'Comes in', amount: moneyIn}, parts: [
            {name: 'Bills', kind: 'bills', amount: inBills}, {name: 'Budgets', kind: 'budgets', amount: inBudgets}, {name: 'Savings', kind: 'others', amount: saving.amount}]})}
        <div class="split"><div>
            ${section('Comes in', html`<div class="brief">${incomes.map(income => row('income', income.record, {...income, skipped: thisTime(income.record, pay).skip}))}${add('Add income', 'income', 'everyday')}</div>`)}
            ${section('Savings', html`<div class="brief">${row('saving', saving.record, {...saving, name: book.goal.target ? book.goal.name : 'Put away', skipped: thisTime(saving.record, pay).skip})}</div>`)}
            ${section('Everyday', html`<div class="brief">${everyday.map(line => row('budget', line.budget, {amount: line.limit, was: line.was, now: line.aDay ?? line.limit, skipped: line.skipped,
                note: !line.skipped && [line.byDay && whole(line.aDay) + ' a day', line.from > pay.start && 'from ' + shortDay(line.from)].filter(Boolean).join(', ')}))}${add('Add a budget', 'budget', 'everyday')}</div>`)}
        </div><div>
            ${section('Bills', html`<div class="brief">${bills.map(bill => row('budget', bill.budget, {amount: bill.expected, was: bill.was, skipped: bill.skipped, note: bill.due && shortDay(bill.due)}))}${add('Add a bill', 'budget', 'bill')}</div>`)}
            ${here.length > 0 && section('What changes here', html`<div class="brief">${here.map(changeLine)}</div>`)}
        </div></div>`;
}

// ---------- Goal: how far am I? ----------

export function goal(c) {
    const {book} = c;
    const {goal} = book;
    if (!goal.target) {
        return html`<h1>Save for something</h1><p class="lead">Say what it is and what it costs. Every payment to savings then counts towards it.</p>
            <button type="button" data-open="goal">Set a goal</button>`;
    }
    const moves = book.rows.filter(row => same(row.category, SAVINGS) && row.date >= goal.from);
    const {months, percent, remaining} = goalProgress(goal);
    const done = months === 0;
    return html`<div class="dateline"><h1>${goal.name}</h1><button type="button" class="link" data-open="goal">Edit</button></div>
        ${headline(whole(goal.saved), 'saved', 'yours', html`data-count="${floorRand(goal.saved)}" data-part="goal"`)}
        <p class="until">${done ? 'You made it.' : 'of ' + whole(goal.target)}</p>
        <div class="money goal" role="img" aria-label="${percent}% of your goal"><span class="money-bar"><i class="yours" data-bar="goal" style="width:${Math.min(100, goal.saved * 100 / goal.target).toFixed(2)}%"></i></span></div>
        <div class="buttons"><button type="button" data-open="entry" data-kind="save">Add to savings</button></div>
        <section class="ways brief">
            ${!done && goal.monthly > 0 && openRow(html`data-open="budget" data-type="saving" data-id="saving" data-key="${book.pay.start}"`, 'Since payday', '', html`${whole(Math.max(0, savedIn(book, book.pay)))} <small>of ${whole(goal.monthly)}</small>`)}
            ${!done && openRow(html`data-open="finish"`, 'Get there by', goal.usually > 0 && `at ${whole(goal.usually)} a payday`, goal.usually > 0 ? finishMonth(goal.usually, remaining, book.today) : html`<small>No plan yet</small>`)}
            ${moves.length > 0 && html`<details><summary>In and out of savings</summary>${moves.map(row => paymentLine(c, row, day(row.date, book.today)))}</details>`}</section>`;
}

/** "June 2030": when you get there if you save this much every payday. */
function finishMonth(monthly, remaining, today) {
    const months = Math.ceil(remaining / monthly);
    const [year, month] = today.split('-').map(Number);
    const total = year * 12 + month - 1 + months;
    return months > 1200 ? 'More than 100 years' : monthLong(Math.floor(total / 12) + '-' + String(total % 12 + 1).padStart(2, '0'));
}

/** "June 2030 at R3,000 every payday". The slider behind When asks for this again. */
export const finish = (monthly, remaining, today) => monthly <= 0 ? html`Move the slider to see when.`
    : html`<strong>${finishMonth(monthly, remaining, today)}</strong> at ${whole(monthly)} every payday, ${about(monthly * 12 / 365)} a day`;

// ---------- To sort ----------

export function sort({book}) {
    const groups = unsorted(book);
    if (!groups.length) return html`<h1>All sorted</h1><p class="lead">Every payment has a category.</p>`;
    return html`<h1>To sort</h1><p class="lead">Payments that look alike are together, so you decide once.</p>
        <section>${groups.map(({newest, count, total}) => html`<button type="button" class="line" data-open="payment" data-id="${newest.id}">
            <span class="line-main"><span class="line-name">${shortName(newest.text)}</span>
                <span class="line-note">${count === 1 ? day(newest.date, book.today) : count + ' payments, last on ' + shortDay(newest.date)}</span></span>
            <span class="line-amount ${newest.amount > 0 ? 'money-in' : ''}">${count === 1 ? payment(newest.amount) : rand(total)}</span></button>`)}</section>`;
}

// ---------- Settings ----------

export function settings(c) {
    const {book, now} = c;
    const next = book.paydays.find(date => date > book.today);
    const plan = budgetsFor(book, book.pay);
    const different = changesIn(book).length;
    const open = (name, title, note) => html`<button type="button" class="line go" data-open="${name}"><span class="line-main"><span class="line-name">${title}</span><span class="line-note">${note}</span></span></button>`;
    const look = (choice, name) => html`<label class="chip"><input type="radio" name="theme" value="${choice}" ${c.theme === choice && 'checked'}><span>${name}</span></label>`;
    return html`<h1>Settings</h1>
        <fieldset class="look"><legend>Light or dark</legend><div class="chips">${look('light', 'Light')}${look('dark', 'Dark')}${look('auto', 'Same as my device')}</div></fieldset>
        <section>
            ${open('import', 'Update from FNB', now.statementDate ? 'Your statement goes up to ' + shortDay(now.statementDate) : 'No statement yet')}</section>
        ${section('Your plan', html`
            ${open('paydays', 'Paydays', next ? 'Next on ' + day(next, book.today) : 'The next one is not known')}
            ${open('incomes', 'Income', book.incomes.map(income => income.category).join(', ') || 'Nothing expected yet')}
            ${goRow('#/budget', 'Budgets and bills', [plural(plan.filter(b => !b.fixed).length, 'budget'), plural(plan.filter(b => b.fixed).length, 'bill'), different && plural(different, 'change')].filter(Boolean).join(', '))}
            ${open('goal', 'Goal', book.goal.target ? book.goal.name + ', ' + whole(book.goal.target) : 'Nothing to save for yet')}`)}
        ${section('Categories', html`
            ${goRow('#/rules', 'Rules', book.rules.length + ' that put payments in a category')}
            ${goRow('#/totals', 'What counts', book.leftOut.length ? book.leftOut.join(', ') + ' left out of your totals' : 'Everything counts in your totals')}`)}
        ${section('Your data', html`<p class="muted">${c.store.name ? 'Signed in as ' + c.store.name + '. The same on every device.' : 'Only in this browser, for now.'}</p>
            <button type="button" class="line" data-do="download"><span class="line-main"><span class="line-name">Save a backup</span><span class="line-note">Everything in one file</span></span></button>
            ${open('backup', 'Put a backup back', 'Replaces what is here now')}
            ${c.store.name && html`<button type="button" class="line" data-do="leave"><span class="line-main"><span class="line-name">Sign out</span><span class="line-note">And remove the data from this device</span></span></button>`}`)}`;
}

export function rules({book}) {
    return html`<h1>Rules</h1><p class="lead">Words in the bank's description decide the category. The longest words win.</p>
        <form class="add-rule" data-form="rule"><input type="text" name="keyword" placeholder="Words, like UBER EATS" aria-label="Words to look for" required maxlength="80">
            <input type="text" name="category" placeholder="Category, like Food" aria-label="Category" list="names" required maxlength="50"><button type="submit">Add</button></form>
        <datalist id="names">${categoryNames(book).map(name => html`<option value="${name}"></option>`)}</datalist>
        <section>${book.rules.toReversed().map(rule => html`<div class="line"><span class="line-main"><span class="line-name raw">${rule.keyword}</span>
            <span class="line-note">${rule.category}${rule.amount !== null && ', around ' + payment(rule.amount)}</span></span>
            <button type="button" class="link" data-do="remove-rule" data-id="${rule.id}" aria-label="Delete the rule for ${rule.keyword}">Delete</button></div>`)}</section>
        <details><summary>Shops the app already knows</summary>
            <dl class="shops">${Object.entries(KNOWN_SHOPS).map(([category, shops]) => html`<div><dt>${category}</dt><dd>${shops.join(', ')}</dd></div>`)}</dl></details>`;
}

export function totals({book}) {
    const names = categoryNames(book).filter(name => !same(name, SAVINGS));
    return html`<h1>What counts</h1><p class="lead">Switch a category off when the money is not yours, like money you receive and send straight on.</p>
        <section>${names.toSorted((a, b) => Number(isOut(book, b)) - Number(isOut(book, a))).map(name => html`<button type="button" class="line" role="switch"
            aria-checked="${isOut(book, name) ? 'false' : 'true'}" data-do="left-out" data-category="${name}">
            <span class="line-main"><span class="line-name">${name}</span></span><span class="switch" aria-hidden="true"></span></button>`)}</section>`;
}
