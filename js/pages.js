// The pages. Each one takes c (the "context": the book and what goes with it, see app.js)
// and returns a piece of HTML.
//
// You go from the outside in:   Home, Spending, Budget, Goal  ->  one category  ->  one payment
// A tap on a row shows more. Changing something is always a button.

import {html, icon, ICONS} from './html.js';
import {about, centsPart, payment, rand, sum, whole} from './money.js';
import {addDays, day, daysBetween, monthLong, shortDay, when} from './dates.js';
import {billsIn, budgetsIn, DAYS_FOR_THE_BANK, dailyPlan, everydayLine, goalProgress, historyOf, inAndOut, noSpendDays, savedIn, spendingIn, unsorted, usualSpending} from './engine.js';
import {categoryNames, isIn, isWaitingForPay, possiblePay} from './book.js';
import {KNOWN_SHOPS, normalise, SAVINGS, same, shortName, UNSORTED} from './rules.js';
import {warnings} from './warnings.js';
import {bars, pace, ruler} from './charts.js';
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

/** A list with a heading. */
const section = (heading, content, side = '') => html`<section><h2>${heading}${side && html`<span class="side">${side}</span>`}</h2>${content}</section>`;

/** A row that takes you somewhere. The arrow comes from style.css. */
const goRow = (href, name, note = '', amount = '') => html`<a class="line" href="${href}">
    <span class="line-main"><span class="line-name">${name}</span>${note && html`<span class="line-note">${note}</span>`}</span>
    ${amount !== '' && html`<span class="line-amount">${amount}</span>`}</a>`;

/** @param name lets feel.js recognise the bar, so it can glide to its new length */
const meter = (line, name) => html`<span class="meter ${line.over ? 'is-over' : ''}"><span data-bar="${name}" style="width:${line.percent}%"></span></span>`;

const paymentLine = (c, row, note) => html`
    <button type="button" class="line ${c.fresh === row.id ? 'fresh' : ''}" data-open="${row.typed ? 'entry' : 'payment'}" data-id="${row.id}">
        <span class="line-main"><span class="line-name">${title(row)}</span>
            <span class="line-note">${[note, row.typed && 'added by you', !c.book.counts(row) && !same(row.category, SAVINGS) && 'not counted'].filter(Boolean).join(' · ')}</span></span>
        <span class="line-amount ${row.amount > 0 ? 'money-in' : ''}">${payment(row.amount)}</span></button>`;

const isOpen = bill => !bill.paid && !bill.skipped && bill.left > 0;

/** A bill: the circle is to say you paid it, the rest of the row shows the category. */
function billLine(c, pay, bill, going = false) {
    const {category, id} = bill.budget;
    const canPay = pay === c.book.pay && isOpen(bill);
    const note = bill.skipped ? 'Left out this time' : bill.paid ? 'Paid' + (bill.paidOn ? ' ' + shortDay(bill.paidOn) : '')
        : bill.spent ? rand(bill.left) + ' still to pay' : !bill.due ? 'Right after payday'
        : pay === c.book.pay ? day(bill.due) + ', ' + when(bill.due, c.book.today) : 'Not paid';
    return html`<div class="line bill ${bill.paid && !bill.skipped ? 'done' : ''} ${going ? 'going' : ''}">
        <button type="button" class="tick-box" ${canPay ? html`data-open="entry" data-bill="${id}" data-due="${bill.due ?? ''}"` : html`disabled`}
            aria-label="${category}: ${bill.paid ? 'paid' : 'I paid this'}">${icon(ICONS.tick)}</button>
        <a class="line" href="${toCategory(category, pay)}"><span class="line-main"><span class="line-name">${category}</span><span class="line-note">${note}</span></span>
            <span class="line-amount">${rand(bill.spent || bill.expected)}</span></a></div>`;
}

/** An everyday budget: what is gone, what there was, and whether that is all right. */
function budgetLine(c, pay, line) {
    const {category, perDay} = line.budget;
    const current = pay === c.book.pay;
    const note = line.skipped ? 'Left out this time' : line.over ? rand(line.over) + ' over'
        : current && !line.begun ? `${whole(perDay)} a day from ${shortDay(line.from)}`
        : !current ? rand(line.left) + ' not used' : (line.tooFast ? 'Going too fast, ' : '') + rand(line.left) + ' left';
    return html`<a class="line stacked" href="${toCategory(category, pay)}">
        <span class="line-main"><span class="line-top"><span class="line-name">${category}</span>
            <span class="line-amount">${rand(line.spent)} <small>of ${whole(line.limit)}</small></span></span>
        ${!line.skipped && meter(line, category)}
        <span class="line-note ${line.over || (current && line.tooFast) ? 'over' : ''}">${note}</span></span></a>`;
}

/** Step from payday to payday. */
const stepper = (book, pay, page, more = {}) => {
    const at = book.pays.indexOf(pay);
    const step = (other, label, path) => other ? html`<a class="step" href="${link(page, {...more, pay: other.start})}" data-replace aria-label="${label}">${icon(path)}</a>` : html`<span class="step"></span>`;
    return html`<div class="stepper">${step(book.pays[at - 1], 'The payday before', ICONS.back)}<strong>${stretch(pay)}</strong>${step(book.pays[at + 1], 'The payday after', ICONS.next)}</div>`;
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
            ${section('Bills', html`${billsToShow(c).map(bill => billLine(c, book.pay, bill, bill.paid))}
                ${!now.toPay.length && html`<p class="muted">All paid. Nothing more goes off before payday.</p>`}`, now.toPay.length > 0 && rand(now.billsTotal))}
            ${everyday.length > 0 && section('Budgets', everyday.filter(line => !line.skipped).map(line => budgetLine(c, book.pay, line)))}
            ${now.typed.length > 0 && section('Added by you', fold(now.typed.map(row => paymentLine(c, row, shortDay(row.date) + ' · ' + categoryLabel(row.category))), 3))}
            <section class="ways">
                ${toSort.length > 0 && goRow('#/sort', 'To sort', plural(toSort.length, 'payment') + ' without a category')}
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

/** The one number that matters, how many days it has to last, and how it was made. */
function standing(c) {
    const {book, now} = c;
    const {pay} = book;
    const plans = book.budgets.filter(b => b.perDay && !b.fixed);
    const kept = plans.length === 1 ? plans[0].category.toLowerCase() : 'your daily budgets';
    const paydays = html`<button type="button" class="link" data-open="paydays">${day(pay.end, book.today)}</button>`;

    if (isWaitingForPay(book)) {
        const has = now.balance + now.added;
        return html`${dateline(c)}${figure(has, html`data-count="${has}" data-part="waiting"`)}
            <p class="lead">${pay.start === book.today ? 'It is payday' : 'It was payday on ' + day(pay.start, book.today)}. This is without your new salary.</p>
            <button type="button" data-open="entry" data-kind="payday">I was paid</button>`;
    }
    const short = now.afterBills < 0;
    const rest = now.free - now.everydayLeft; // what no budget has a claim on
    return html`${dateline(c)}${figure(Math.abs(now.afterBills), html`data-count="${now.afterBills}"`)}
        <p class="lead">${short ? html`short for the bills before payday, ${paydays}.` : html`${pay.known ? 'until payday,' : 'until about'} ${paydays}.`}
            ${!short && (now.free < 0 ? html`<strong class="over">But ${kept} needs ${whole(-now.free)} more than that.</strong>`
                : html`<strong>${whole(now.perDay)} a day</strong>${now.setAside > 0 ? ` for everything but ${kept}` : ''}${now.daysLeft === 1 ? ', one day to go' : `, ${now.daysLeft} days to go`}.`)}</p>
        ${!pay.known && html`<p class="muted">Your next payday is not on the list, so this counts on a month. <button type="button" class="link" data-open="paydays">Add it</button></p>`}
        ${ruler(book, now, c.arriving)}
        <details class="working"><summary>How this is worked out</summary><dl>
            <div><dt>At FNB${now.statementDate && ' on ' + shortDay(now.statementDate)}</dt><dd>${rand(now.balance)}</dd></div>
            ${now.typed.length > 0 && html`<div><dt>Added by you since</dt><dd>${rand(now.added)}</dd></div>`}
            ${now.toPay.length > 0 && html`<div><dt>Bills to come</dt><dd>${rand(-now.billsTotal)}</dd></div>`}
            ${now.toPassOn > 0 && html`<div><dt>Received for someone else</dt><dd>${rand(-now.toPassOn)}</dd></div>`}
            <div class="sum"><dt>${short ? 'Short' : 'Until payday'}</dt><dd>${rand(now.afterBills)}</dd></div>
            ${now.setAside > 0 && html`<div><dt>Kept for ${kept}</dt><dd>${rand(-now.setAside)}</dd></div>
                <div class="sum"><dt>Free</dt><dd>${rand(now.free)}</dd></div>`}
            ${now.everydayLeft > 0 && html`<div><dt>Left in your other budgets</dt><dd>${rand(-now.everydayLeft)}</dd></div>
                <div class="sum"><dt>${rest < 0 ? 'More planned than you have' : 'Not planned for'}</dt><dd class="${rest < 0 ? 'over' : ''}">${rand(Math.abs(rest))}</dd></div>`}</dl>
            ${now.countedFrom < book.today && html`<p class="muted">Nothing is known after ${day(now.lastKnown, book.today)}, so the days count from there.</p>`}</details>`;
}

/** What needs your attention, worst first. Nothing here means nothing is wrong. */
function attention(c) {
    if (isWaitingForPay(c.book)) return '';
    const list = warnings(c.book, c.now).map(w => html`<li class="${w.over ? 'over' : ''}">${icon(ICONS.warning)}
        <span>${w.category ? html`<a href="${toCategory(w.category)}">${w.title}</a>` : html`<strong>${w.title}</strong>`} ${w.text}</span></li>`);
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
    const net = data.moneyIn - data.moneyOut - data.saved;
    const biggest = data.categories[0]?.spent;
    const count = book.rows.filter(row => isIn(pay, row.date)).length;
    return html`${stepper(book, pay, 'spending')}<h1 class="hidden">Spending</h1>
        ${figure(data.moneyOut)}
        <p class="lead">went out${data.saved > 0 ? ` and ${whole(data.saved)} went to savings` : ''}. That is <strong class="${net < 0 ? 'over' : ''}">${
            whole(Math.abs(net))} ${net < 0 ? 'more' : 'less'}</strong> than the ${whole(data.moneyIn)} that came in.</p>
        <div class="split"><div>
            ${section('Where it went', data.categories.length ? fold(data.categories.map(item => html`<a class="line stacked" href="${toCategory(item.category, pay)}">
                <span class="line-main"><span class="line-top"><span class="line-name">${item.category === UNSORTED ? 'Not sorted yet' : item.category}</span><span class="line-amount">${rand(item.spent)}</span></span>
                <span class="meter plain"><span data-bar="spent ${item.category}" style="width:${item.spent * 100 / biggest}%"></span></span></span></a>`), 7) : html`<p class="muted">Nothing yet.</p>`)}
        </div><div>
            ${data.history.length > 1 && section('In and out, per payday', bars(data.history.map(h => ({pay: h.pay, values: [h.moneyIn, h.moneyOut]})), pay, p => link('spending', {pay: p.start}), ['In', 'Out']))}
            <section class="ways">${goRow(link('payments', {pay: pay.start}), 'Every payment', plural(count, 'payment') + ', with search')}
                ${data.leftOut.map(left => goRow(toCategory(left.name, pay), left.name, 'Not counted', rand(left.moneyOut || left.moneyIn)))}</section>
        </div></div>`;
}

// ---------- One category: everything about it in one place ----------

export function category(c) {
    const {book, params} = c;
    const pay = findPay(book, params.pay);
    const name = categoryNames(book).find(other => same(other, params.name)) ?? params.name ?? '';
    const budget = book.budgets.find(b => same(b.category, name));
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
        <h1>${name}</h1>${figure(income ? moneyIn : line ? line.spent : moneyOut)}
        <p class="lead">${income ? 'came in.' : line ? standingOf(book, line, current) : bills.length ? billsOf(c, bills, current) : html`went out.${isOut(book, name) ? ' It does not count in your totals.' : usual !== null ? ` Lately about ${whole(usual)} a month.` : ''}`}</p>
        ${line && !line.byDay && !line.skipped && html`<div class="big-meter">${meter(line, name)}</div>`}
        <div class="buttons">${current && bills.filter(isOpen).slice(0, 1).map(bill => html`<button type="button" data-open="entry" data-bill="${budget.id}" data-due="${bill.due ?? ''}">I paid this</button>`)}
            ${!income && html`<button type="button" class="quiet" data-open="budget" ${budget ? html`data-id="${budget.id}" data-month="${bills[0]?.key ?? ''}"` : html`data-category="${name}"`}>${
            budget?.fixed ? 'Edit this bill' : budget ? 'Edit this budget' : 'Set a budget'}</button>`}</div>
        <div class="split"><div>
            ${line?.byDay && line.begun && !line.skipped && byDay(book, line)}
            ${history.length > 1 && history.some(h => h.values[0]) && section('Per payday', bars(history, pay, p => link('category', {name, pay: p.start})))}
        </div><div>
            ${section('Payments', here.length ? here.map(row => paymentLine(c, row, day(row.date, book.today))) : html`<p class="muted">None in these days.</p>`)}
            ${line?.small.length > 0 && html`<p class="muted">${plural(line.small.length, 'small buy')}, ${rand(sum(line.small, row => -row.amount))} together, ${line.small.length === 1 ? 'does' : 'do'} not count.</p>`}
        </div></div>`;
}

/** One sentence about a bill, or two if it goes off twice before payday. */
function billsOf({book}, bills, current) {
    const usual = usualSpending(book).perMonth(bills[0].budget.category);
    return html`went out.${bills.map(bill => bill.skipped ? ' Left out this time.' : bill.paid ? '' : !current ? ' It was not paid.'
        : html` <strong>${rand(bill.left)}</strong> ${bill.spent ? 'is still open' : bill.due ? `is due ${day(bill.due)}, ${when(bill.due, book.today)}` : 'is due right after payday'}.`)}${
        usual !== null && ` Lately about ${whole(usual)} a month.`}`;
}

/** One sentence about an everyday budget. */
function standingOf(book, line, current) {
    const of = html`of ${whole(line.limit)}`;
    if (line.skipped) return html`${of}. Left out this time.`;
    if (line.over) return html`${of}. <strong class="over">${rand(line.over)} over.</strong>`;
    if (!current) return html`${of}. ${rand(line.left)} was not used.`;
    if (!line.begun) return html`${of}. It starts ${when(line.from, book.today)}, on ${shortDay(line.from)}, at ${whole(line.budget.perDay)} a day.`;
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
    return section(`Next to ${whole(line.budget.perDay)} a day`, html`${pace(plan)}<details><summary>Day by day</summary><table>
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
    const pay = findPay(book, params.pay);
    const current = pay === book.pay && !isWaitingForPay(book);
    const data = budgetsIn(book, pay);
    // For now: what you have, minus everything you promised to a budget. For earlier
    // paydays: what came in, minus the plan and what went out next to it.
    const rest = current ? now.free - now.everydayLeft : data.unplanned;
    const count = data.bills.filter(b => !b.skipped);
    return html`${stepper(book, pay, 'budget')}<h1 class="hidden">Budget</h1>
        ${figure(Math.abs(rest))}
        <p class="lead">${current ? rest < 0 ? html`<strong class="over">more planned than you have.</strong> Lower a budget, or keep one for next time.` : 'has no plan yet.'
            : rest < 0 ? 'more planned and spent than came in.' : 'was not planned for.'}</p>
        <div class="buttons"><button type="button" class="quiet" data-open="budget">Add a budget or bill</button></div>
        <div class="split"><div>
            ${data.everyday.length > 0 && section('Everyday', data.everyday.map(line => budgetLine(c, pay, line)))}
            ${data.unbudgeted.length > 0 && section('Without a budget', fold(data.unbudgeted.map(u => goRow(toCategory(u.category, pay), u.category === UNSORTED ? 'Not sorted yet' : u.category, '', rand(u.spent))), 5),
                rand(sum(data.unbudgeted, u => u.spent)))}
        </div><div>
            ${count.length > 0 && section('Bills', data.bills.map(bill => billLine(c, pay, bill)), count.filter(b => b.paid).length + ' of ' + count.length + ' paid')}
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
    return html`<h1>${goal.name}</h1>${figure(goal.saved)}
        <p class="lead">of ${whole(goal.target)}. ${progress.months === 0 ? html`<strong>You made it.</strong>` : html`${whole(progress.remaining)} to go.`}</p>
        <div class="big-meter" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress.percent}" aria-label="Saved so far">${meter(progress, 'goal')}</div>
        <div class="buttons"><button type="button" data-open="entry" data-kind="save">Add to savings</button><button type="button" class="quiet" data-open="goal">Edit goal</button></div>
        ${progress.months !== 0 && html`<section><h2>When</h2>
            <form class="what-if" data-form="what-if" data-remaining="${progress.remaining}"><p id="finish">${finish(goal.monthly, progress.remaining, book.today)}</p>
                <input type="range" name="monthly" min="250" step="250" max="${Math.max(10000, goal.monthly / 50)}" value="${goal.monthly / 100 || 1000}" aria-label="What if I saved this much every payday">
                <button type="submit" class="quiet" hidden>Make this my plan</button></form>
            <p class="muted">${goal.monthly > 0 && `${whole(Math.max(0, saved))} of ${whole(goal.monthly)} saved since payday. `}${
                usual.leftOver !== null && usual.leftOver < goal.monthly && (usual.leftOver > 0 ? `Lately only about ${whole(usual.leftOver)} was left at payday.` : 'Lately nothing was left at payday.')}</p></section>`}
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
    const open = (name, title, note) => html`<button type="button" class="line go" data-open="${name}"><span class="line-main"><span class="line-name">${title}</span><span class="line-note">${note}</span></span></button>`;
    const look = (choice, name) => html`<label class="chip"><input type="radio" name="theme" value="${choice}" ${c.theme === choice && 'checked'}><span>${name}</span></label>`;
    return html`<h1>Settings</h1>
        <fieldset class="look"><legend>Light or dark</legend><div class="chips">${look('light', 'Light')}${look('dark', 'Dark')}${look('auto', 'Same as my device')}</div></fieldset>
        <section>
            ${open('import', 'Update from FNB', now.statementDate ? 'Your statement goes up to ' + shortDay(now.statementDate) : 'No statement yet')}
            ${open('paydays', 'Paydays', next ? 'Next on ' + day(next, book.today) : 'The next one is not known')}
            ${goRow('#/rules', 'Rules', book.rules.length + ' that put payments in a category')}
            ${goRow('#/totals', 'What counts', book.leftOut.length ? book.leftOut.join(', ') + ' left out of your totals' : 'Everything counts in your totals')}</section>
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
