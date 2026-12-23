// The pages. Each one takes c (the "context": the book and what goes with it, see app.js)
// and returns a piece of HTML.
//
// You go from the outside in:   Home, Spending, Budget, Goal  ->  one category  ->  one payment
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
import {remark} from './voice.js';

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

/** A row that takes you somewhere. The arrow comes from style.css. */
const goRow = (href, name, note = '', amount = '') => html`<a class="line" href="${href}">
    <span class="line-main"><span class="line-name">${name}</span>${note && html`<span class="line-note">${note}</span>`}</span>
    ${amount !== '' && html`<span class="line-amount">${amount}</span>`}</a>`;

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

/** An everyday budget: what is gone and what there was. Words only when something is wrong. */
function budgetLine(c, pay, line) {
    const {category} = line.budget;
    const current = pay === c.book.pay;
    const waits = line.skipped ? 'Left out' : current && !line.begun ? 'From ' + shortDay(line.from) : null;
    const wrong = line.over ? whole(line.over) + ' over' : current && line.tooFast && 'Too fast';
    return html`<a class="line stacked" href="${toBudget(line.budget, pay)}"><span class="line-main">
        <span class="line-top"><span class="line-name">${line.name}${line.once !== null && !waits && thisOnce}</span>${waits ? html`<span class="line-note">${waits}</span>`
            : html`<span class="line-amount">${wrong && html`<strong class="over">${wrong}</strong> `}${about(line.spent)} <small>of ${whole(line.limit)}</small></span>`}</span>
        ${!waits && meter(line, category, current)}${!waits && line.parts.length > 0 && html`<span class="line-note">${line.parts.map(part => `${part.category} ${about(part.spent)}`).join(' \u00b7 ')}</span>`}</span></a>`;
}

/** The last row of a list you can add to. */
const addRow = (text, kind) => html`<button type="button" class="line add-row" data-open="budget" data-kind="${kind}">${text}</button>`;

/** Step from payday to payday. */
const stepper = (book, pay, page, more = {}) => {
    const all = page === 'budget' ? [...book.pays, ...book.coming] : book.pays; // a budget you can plan ahead
    const at = all.indexOf(pay);
    const step = (other, label, path) => other ? html`<a class="step" href="${link(page, {...more, pay: other.start})}" data-replace aria-label="${label}">${icon(path)}</a>` : html`<span class="step"></span>`;
    return html`<div class="stepper">${step(all[at - 1], 'The payday before', ICONS.back)}<strong>${stretch(pay)}</strong>${step(all[at + 1], 'The payday after', ICONS.next)}</div>`;
};

/** Shows the first few, and the rest after a tap. */
const fold = (items, count) => html`${items.slice(0, count)}
    ${items.length > count && html`<details><summary>${items.length - count} more</summary>${items.slice(count)}</details>`}`;

const welcome = () => html`<section class="empty"><h1>Start with your statement</h1>
    <p>Download your transaction history from FNB and add it here.</p>
    <div class="buttons"><button type="button" data-open="import">Add my statement</button>
    <button type="button" class="quiet" data-open="backup">Put a backup back</button></div></section>`;

// ---------- Home ----------

export function home(c) {
    const {book, now} = c;
    if (!book.rows.length) return welcome();
    const {everyday} = budgetsIn(book, book.pay);
    const toSort = unsorted(book);
    const early = possiblePay(book);
    const progress = goalProgress(book.goal);
    return html`<div class="split"><div>
            ${standing(c)}
            ${attention(c)}
            ${early && html`<section class="ask"><p><strong>Were you paid early?</strong> ${rand(early.amount)} came in on ${day(early.date, book.today)}.</p>
                <div class="buttons"><button type="button" data-do="paid-early" data-date="${early.date}">Yes, start over</button>
                    <button type="button" class="quiet" data-do="not-pay" data-id="${early.id}">No</button></div></section>`}
            ${lastStretch(c)}
        </div><div>
            ${section('Bills', html`${ruler(book, now, c.arriving)}<div class="brief">${billsToShow(c).map(bill => billLine(c, book.pay, bill, bill.paid))}</div>
                ${!now.toPay.length && html`<p class="muted">All paid.</p>`}`)}
            ${everyday.length > 0 && section('Budgets', html`<div class="brief">${everyday.filter(line => !line.skipped).map(line => budgetLine(c, book.pay, line))}</div>`)}
            ${now.typed.length > 0 && section('Added by you', fold(now.typed.map(row => paymentLine(c, row, shortDay(row.date) + ' · ' + categoryLabel(row.category))), 3))}
            <section class="ways">
                ${toSort.length > 0 && goRow('#/sort', 'To sort', plural(toSort.length, 'payment') + ' without a category')}
                ${book.coming[0] && goRow(link('budget', {pay: book.coming[0].start}), 'Plan the next payday', stretch(book.coming[0]))}
                ${goRow('#/goal', book.goal.name, book.goal.target ? progress.percent + '% of ' + whole(book.goal.target) : 'Set a goal to save for', whole(book.goal.saved))}</section>
        </div></div>`;
}

/** The bills to come, and the one you paid a moment ago. That one gets its tick, and then it goes. */
function billsToShow({book, now, fresh}) {
    const row = fresh && book.rows.find(other => other.id === fresh);
    const paid = row && now.bills.find(bill => bill.paid && !bill.skipped && same(bill.budget.category, row.category) && (!row.due || row.due === bill.due));
    return paid ? [...now.toPay, paid].sort((a, b) => (a.due ?? '') < (b.due ?? '') ? -1 : 1) : now.toPay;
}

/** The date, and one thing worth knowing if there is one. */
const dateline = ({book, now}) => html`<h1 class="hidden">Home</h1><p class="dateline"><span>${day(book.today)}</span> ${remark(book, now)}</p>`;

/**
 * The one number that matters: what you can spend, or how much you are short. Everything that
 * already has a job is taken off first. A tap on it shows what you have in all, and what is
 * left after the bills. Under it the same thing as a picture, and a tap on that shows the sum.
 */
function standing(c) {
    const {book, now} = c;
    const {pay} = book;

    if (isWaitingForPay(book)) {
        const has = now.balance + now.added;
        return html`${dateline(c)}${figure(has, html`data-count="${has}" data-part="waiting"`)}
            <p class="lead">${pay.start === book.today ? 'It is payday' : 'It was payday on ' + day(pay.start, book.today)}. This is without your new salary.</p>
            <button type="button" data-open="entry" data-kind="payday">I was paid</button>`;
    }
    const days = daysBetween(book.today, pay.end);
    const short = now.free < 0;
    const {note} = standingAt(c);
    return html`${dateline(c)}${freeOrShort(c)}
        <p class="until">${note ? html`<span>${note}</span>` : short ? html`<span>${now.afterBills >= 0 ? 'if you use up every budget' : now.setAside > 0 ? 'for your bills and budgets' : 'for your bills'}</span>` : now.perDay > 0 && html`<span>${whole(now.perDay)} a day</span>`}<button type="button" class="link" data-open="paydays">${
            pay.known ? '' : 'about '}${plural(days, 'day')} to payday</button></p>
        ${claims(now)}`;
}

/**
 * The same money at three moments: with every budget set aside, as it is now, and after the
 * bills. Two that are the same number would only be a tap for nothing, so those are left out.
 */
export function standings({balance, added, afterBills, free, toPassOn}) {
    const cash = balance + added;
    const all = [{amount: free, word: 'to spend'}];
    if (cash !== free) all.push({amount: cash, word: 'on hand', note: afterBills === cash ? 'before your budgets' : afterBills === free ? 'before your bills' : 'before bills and budgets'});
    if (afterBills !== free && afterBills !== cash) all.push({amount: afterBills, word: 'after bills', note: toPassOn > 0 ? 'before budgets, without what is not yours' : 'before your budgets'});
    return all;
}

const standingAt = ({now, view}) => standings(now)[view % standings(now).length];

/** Home and Budget start with the same number, because it is the same money. A tap shows the next one. */
function freeOrShort(c) {
    const all = standings(c.now);
    const {amount, word} = standingAt(c);
    const at = c.view % all.length;
    const short = amount < 0;
    const text = short ? shortBy(amount) : whole(amount);
    const says = !short ? word : at === 0 ? 'short' : 'short ' + word;
    const inside = html`<span>${text}</span> <em class="${short ? 'over' : at === 0 ? 'yours' : ''}">${says}</em>`;
    const count = html`data-count="${floorRand(amount)}" data-part="${c.book.pay.start} ${at}"`;
    return all.length === 1 ? html`<p class="figure" ${count}>${inside}</p>`
        : html`<button type="button" class="figure" data-view ${count} aria-label="${text} ${says}. Show the next number">${inside}
            <span class="dots" aria-hidden="true">${all.map((_, i) => html`<i class="${i === at ? 'on' : ''}"></i>`)}</span></button>`;
}

/** What needs your attention, worst first. Nothing here means nothing is wrong. */
function attention(c) {
    if (isWaitingForPay(c.book)) return '';
    // A budget that is over says so in its own row, just below.
    const list = warnings(c.book, c.now).filter(w => !w.category).map(w => html`<li class="${w.over ? 'over' : ''}">${icon(ICONS.warning)}
        <span>${w.title} ${w.text}</span></li>`);
    return list.length > 0 && html`<ul class="warnings" aria-label="Watch out">${list}</ul>`;
}

/** For a week after payday: how the stretch before it went. */
function lastStretch({book, now}) {
    const pay = book.pays.at(-2);
    if (!pay || pay.start === book.rows.at(-1)?.date || daysBetween(book.pay.start, book.today) >= NEW_PAY_DAYS) return '';
    if (now.statementDate < addDays(pay.end, -DAYS_FOR_THE_BANK)) { // most of it is still a guess
        return section('Last time', html`<p>Your statement stops on ${day(now.statementDate, book.today)}. Update it to see how it went.</p>
            <button type="button" class="quiet" data-open="import">Update from FNB</button>`);
    }
    const {moneyIn, moneyOut} = inAndOut(book.rows.filter(row => isIn(pay, row.date) && book.counts(row)));
    const calm = noSpendDays(book, pay).length;
    const left = moneyIn - moneyOut;
    return section('Last time', html`${goRow(link('spending', {pay: pay.start}), left < 0 ? 'More out than in' : 'Left over',
            stretch(pay) + (calm > 0 ? `, ${plural(calm, 'day')} without spending` : ''), whole(Math.abs(left)))}
        ${left >= 10000 && html`<button type="button" class="quiet" data-open="entry" data-kind="save">Save some for ${book.goal.name}</button>`}`);
}

// ---------- Spending ----------

export function spending(c) {
    const {book, params} = c;
    if (!book.rows.length) return welcome();
    const pay = findPay(book, params.pay);
    const data = spendingIn(book, pay);
    const left = data.moneyIn - data.moneyOut - data.saved;
    const bills = sum(data.categories.filter(item => isBill(book, item.category, pay)), item => item.spent);
    const to = page => link(page, {pay: pay.start});
    const count = book.rows.filter(row => isIn(pay, row.date)).length;
    return html`${stepper(book, pay, 'spending')}<h1 class="hidden">Spending</h1>
        ${headline(whole(data.moneyOut), 'spent')}
        <p class="until">${left < 0 ? html`<strong class="over">${shortBy(left)}</strong> more than came in` : html`${whole(left)} less than came in`}</p>
        ${(data.moneyIn > 0 || data.moneyOut > 0) && moneyBar({total: {name: 'Came in', amount: data.moneyIn, href: to('income')}, parts: [
            {name: 'Bills', kind: 'bills', amount: bills, href: to('bills')},
            {name: 'The rest', kind: 'budgets', amount: data.moneyOut - bills, href: to('others')},
            {name: 'Saved', kind: 'others', amount: data.saved, href: '#/goal'}]})}
        <div class="split"><div>
            ${section('Where it went', categoryRows(data.categories, pay, 6))}
        </div><div>
            ${data.history.length > 1 && section('Per payday', bars(data.history.map(h => ({pay: h.pay, values: [h.moneyIn, h.moneyOut]})), pay,
                // The page you are on already shows what went out, so then the next step is the payments
                (p, bar) => link(bar === 0 ? 'income' : bar === 1 && p === pay ? 'payments' : 'spending', {pay: p.start}), ['In', 'Out']))}
            <section class="ways brief">${goRow(link('payments', {pay: pay.start}), 'Every payment', '', count)}
                ${data.leftOut.map(left => goRow(toCategory(left.name, pay), left.name, 'Not counted', whole(left.moneyOut || left.moneyIn)))}</section>
        </div></div>`;
}

const isBill = (book, category, pay) => budgetsFor(book, pay).some(b => b.fixed && same(b.category, category));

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
    return part({pay, book, page: 'income', name: 'Came in', word: plural(rows.length, 'payment'), total: sum(rows, row => row.amount),
        list: section('What came in', rows.length ? rows.map(row => paymentLine(c, row, shortDay(row.date) + ' · ' + categoryLabel(row.category))) : html`<p class="muted">Nothing in these days.</p>`),
        history: history.map(h => ({pay: h.pay, values: [h.moneyIn]})),
        more: leftOut.filter(left => left.moneyIn).map(left => goRow(toCategory(left.name, pay), left.name, 'Not counted', whole(left.moneyIn)))});
}

/** What went to bills, and what went to everything else. */
export const bills = c => spentOn(c, 'bills', 'Bills', 'paid', true);
export const others = c => spentOn(c, 'others', 'The rest', 'spent', false);

function spentOn({book, params}, page, name, word, wanted) {
    const pay = findPay(book, params.pay);
    const of = one => spendingIn(book, one).categories.filter(item => isBill(book, item.category, one) === wanted);
    const categories = of(pay);
    return part({pay, book, page, name, word, total: sum(categories, item => item.spent), list: section('Where it went', categoryRows(categories, pay, 8)),
        history: spendingIn(book, pay).history.map(h => ({pay: h.pay, values: [sum(of(h.pay), item => item.spent)]}))});
}

const part = ({pay, book, page, name, word, total, list, history, more = []}) => html`${stepper(book, pay, page)}<h1>${name}</h1>${headline(whole(total), word)}
    <div class="split"><div>${list}${more.length > 0 && html`<section class="ways">${more}</section>`}</div>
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

// ---------- Budget ----------

export function budget(c) {
    const {book, now, params} = c;
    const coming = book.coming.find(other => other.start === params.pay);
    if (coming) return planning(c, coming);
    const pay = findPay(book, params.pay);
    const current = pay === book.pay && !isWaitingForPay(book);
    const data = budgetsIn(book, pay);
    // For now: what you have, minus everything you promised to a budget. For earlier
    // paydays: what came in, minus the plan and what went out next to it.
    const rest = data.unplanned;
    const sorted = [...data.bills].sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)));
    const open = current ? sorted.filter(isOpen) : sorted;
    const done = sorted.slice(open.length).map(bill => billLine(c, pay, bill));
    return html`${stepper(book, pay, 'budget')}<h1 class="hidden">Budget</h1>
        ${current ? html`${freeOrShort(c)}
            <p class="until">${standingAt(c).note ? standingAt(c).note : now.free < 0 ? now.afterBills >= 0 ? 'if you use up every budget' : 'Lower a budget, or leave one out' : 'after your bills and budgets'}</p>${claims(now)}`
        : pay === book.pay ? html`${headline(whole(now.balance + now.added), 'on hand')}
            <p class="until">Without your new salary. That is not in yet.</p><div class="buttons"><button type="button" data-open="entry" data-kind="payday">I was paid</button></div>`
        : html`${headline(rest < 0 ? shortBy(rest) : whole(rest), rest < 0 ? 'over' : 'not planned', rest < 0 ? 'over' : 'yours')}
            <p class="until">${rest < 0 ? 'planned and spent more than came in' : 'left after the plan'}</p>
            ${moneyBar({open: html`data-open="working" data-pay="${pay.start}"`, total: {name: 'Came in', amount: data.moneyIn}, parts: [
                {name: 'Bills', kind: 'bills', amount: sum(data.bills.filter(b => !b.skipped), b => Math.max(b.expected, b.spent))},
                {name: 'Budgets', kind: 'budgets', amount: sum(data.everyday.filter(l => !l.skipped), l => l.limit)},
                {name: 'Other', kind: 'others', amount: sum(data.unbudgeted, u => u.spent) + data.saved}]})}`}
        <div class="split"><div>
            ${section('Everyday', html`<div class="brief">${data.everyday.map(line => budgetLine(c, pay, line))}${addRow('Add a budget', 'everyday')}</div>`)}
            ${section('Bills', html`<div class="brief">${open.map(bill => billLine(c, pay, bill))}
                ${done.length > 0 && html`<details><summary>${done.length} done</summary>${done}</details>`}${addRow('Add a bill', 'bill')}</div>`)}
        </div><div>
            ${data.unbudgeted.length > 0 && section('Without a budget', html`<div class="brief">${fold(data.unbudgeted.map(u => goRow(toCategory(u.category, pay), u.category === UNSORTED ? 'Not sorted yet' : u.category, '', about(u.spent))), 4)}</div>`,
                about(sum(data.unbudgeted, u => u.spent)))}
            ${pay === book.pay && html`${comingUp(book)}${changes(book)}`}
        </div></div>`;
}

/** The paydays you can already plan, and what is left of each. */
const comingUp = book => section('Plan ahead', html`<div class="brief">${book.coming.slice(0, 3).map(pay => {
    const {left} = planFor(book, pay);
    return html`<a class="line" href="${link('budget', {pay: pay.start})}"><span class="line-main"><span class="line-name">${stretch(pay)}</span></span>
        <span class="line-amount ${left < 0 ? 'over' : ''}">${left < 0 ? shortBy(left) : whole(left)} <small>${left < 0 ? 'too much' : 'not planned'}</small></span></a>`;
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
function planning({book}, pay) {
    const {incomes, bills, everyday, saving, moneyIn, inBills, inBudgets, left} = planFor(book, pay);
    const row = (type, record, {name = nameOf(record), amount, was, now = amount, note = null, skipped = false}) => {
        const news = skipped ? null : was === null ? 'new' : Math.abs(was - now) >= 100 && 'was ' + whole(was);
        return html`<button type="button" class="line go" data-open="budget" data-type="${type}" data-id="${record.id}" data-pay="${pay.start}">
            <span class="line-main"><span class="line-name">${name}${news && html` <small class="once">${news}</small>`}</span></span>
            ${note && html`<span class="line-note">${note}</span>`}<span class="line-amount">${skipped ? html`<small>Left out</small>` : about(amount)}</span></button>`;
    };
    const here = changesIn(book).filter(change => change.pay === pay);
    const add = (text, type, kind) => html`<button type="button" class="line add-row" data-open="budget" data-type="${type}" data-kind="${kind}" data-pay="${pay.start}">${text}</button>`;
    return html`${stepper(book, pay, 'budget')}<h1 class="hidden">Plan for ${stretch(pay)}</h1>
        ${headline(left < 0 ? shortBy(left) : whole(left), left < 0 ? 'too much' : 'not planned', left < 0 ? 'over' : 'yours')}
        <p class="until"><button type="button" class="link" data-open="paydays">Payday ${when(pay.start, book.today)}</button><span>${daysBetween(pay.start, pay.end)} days to cover</span></p>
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

// ---------- Goal ----------

export function goal(c) {
    const {book} = c;
    const {goal} = book;
    const moves = book.rows.filter(row => same(row.category, SAVINGS) && row.date >= goal.from);
    const progress = goalProgress(goal);
    const usual = usualSpending(book);
    const saved = savedIn(book, book.pay);
    if (!goal.target) {
        return html`<h1>Save for something</h1><p class="lead">Say what it is and what it costs. Every payment to savings then counts towards it.</p>
            <button type="button" data-open="goal">Set a goal</button>`;
    }
    const done = progress.months === 0;
    return html`<h1 class="over-figure">${goal.name}</h1>${headline(whole(goal.saved), done ? 'saved. You made it.' : 'saved')}
        <button type="button" class="money goal" data-open="goal" aria-label="${progress.percent}% of your goal. Change it">
            <span class="money-bar"><i class="yours" data-bar="goal" style="width:${progress.percent}%"></i></span>
            <span class="money-parts"><span><small>Goal</small>${whole(goal.target)}</span>${!done && html`<span><small>To go</small>${whole(progress.remaining)}</span>`}
                ${!done && goal.monthly > 0 && html`<span><small>Since payday</small>${whole(Math.max(0, saved))} of ${whole(goal.monthly)}</span>`}</span></button>
        <div class="buttons"><button type="button" data-open="entry" data-kind="save">Add to savings</button><button type="button" class="quiet" data-open="goal">Edit goal</button></div>
        ${progress.months !== 0 && html`<section><h2>When</h2>
            <form class="what-if" data-form="what-if" data-remaining="${progress.remaining}"><p id="finish">${finish(goal.usually, progress.remaining, book.today)}</p>
                <input type="range" name="monthly" min="250" step="250" max="${Math.max(10000, goal.usually / 50)}" value="${goal.usually / 100 || 1000}" aria-label="What if I saved this much every payday">
                <button type="submit" class="quiet" hidden>Make this my plan</button></form>
            <p class="muted">${
                usual.leftOver !== null && usual.leftOver < goal.usually && (usual.leftOver > 0 ? `Lately only about ${whole(usual.leftOver)} was left at payday.` : 'Lately nothing was left at payday.')}</p></section>`}
        ${moves.length > 0 && section('In and out of savings', moves.map(row => paymentLine(c, row, day(row.date, book.today))))}`;
}

/** "June 2030 at R3,000 every payday". The slider on the Goal page asks for this again. */
export function finish(monthly, remaining, today) {
    if (monthly <= 0) return html`Move the slider to see when.`;
    const months = Math.ceil(remaining / monthly);
    const [year, month] = today.split('-').map(Number);
    const total = year * 12 + month - 1 + months;
    const then = Math.floor(total / 12) + '-' + String(total % 12 + 1).padStart(2, '0');
    return html`<strong>${months > 1200 ? 'More than 100 years' : monthLong(then)}</strong> at ${whole(monthly)} every payday, ${about(monthly * 12 / 365)} a day`;
}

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
