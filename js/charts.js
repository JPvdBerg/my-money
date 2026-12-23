// Four small charts in plain HTML and SVG. A chart library would be bigger than the whole
// rest of the app, and this has to open fast on a phone.

import {html} from './html.js';
import {rand, sum, whole} from './money.js';
import {addDays, day, shortDay, when} from './dates.js';
import {daysUntilPay, inAndOut} from './engine.js';

/**
 * Money as one bar, cut into what it went to or is for. What is left over is in colour at the
 * end. If the parts come to more than there is, the part you don't have is striped red.
 *
 * One stacked bar and not a gauge or a pie: people compare lengths best, and in a test with
 * users of a pay app it was the picture that made overspending clearest.
 *
 * A tap always leads to what it is made of: either every part has its own address, or a tap
 * anywhere opens one drawer with all of it.
 *
 * @param total  {name, amount, href}: what there is to divide
 * @param parts  a list of {name, kind, amount, href}. kind is its colour, see style.css
 * @param open   attributes for the drawer that a tap anywhere opens
 * @param yours  kinds that get the colour of what is yours, because the number above is about them
 * @param legend false if the rows under it already say what the colours are
 */
export function moneyBar({total, parts, open = null, yours = [], legend = true}) {
    const have = Math.max(0, total.amount);
    const shown = parts.filter(part => part.amount > 0);
    const used = sum(shown, part => part.amount);
    const all = Math.max(have, used) || 1;
    const width = amount => (amount * 100 / all).toFixed(2) + '%';
    const colour = kind => yours.includes(kind) ? 'yours' : kind;
    const bar = html`<span class="money-bar">${shown.map(({kind, amount, href}) => open ? html`<i class="${colour(kind)}" data-bar="money ${kind}" style="width:${width(amount)}"></i>`
            : html`<a class="${kind}" href="${href}" tabindex="-1" aria-hidden="true" data-bar="money ${kind}" style="width:${width(amount)}"></a>`)}
            ${have > used && html`<i class="yours" data-bar="money yours" style="width:${width(have - used)}"></i>`}
            ${used > have && html`<b style="width:${width(used - have)}"></b>`}</span>`;
    const names = legend && html`<span class="money-parts">${[total, ...shown].map(({name, kind, amount, href}) => {
            const text = html`<small>${kind && html`<i class="${kind}"></i>`}${name}</small>${whole(amount)}`;
            return open ? html`<span>${text}</span>` : html`<a href="${href}">${text}</a>`;
        })}</span>`;
    return open ? html`<button type="button" class="money ${!legend && 'go'}" ${open} aria-label="How this is worked out">${bar}${names}</button>` : html`<div class="money">${bar}${names}</div>`;
}

/** What you have, and everything that already has a claim on it. Home has its names in rows. */
export const claims = (now, yours) => moneyBar({open: html`data-open="working"`, legend: false, yours, total: {name: 'You have', amount: now.balance + now.added}, parts: [
    {name: 'Bills', kind: 'bills', amount: now.billsTotal},
    {name: 'Not yours', kind: 'others', amount: now.toPassOn},
    {name: 'Budgets', kind: 'budgets', amount: now.setAside},
]});

const NUMBER_EVERY = 3; // days between two numbers, or they would touch on a small phone

/**
 * Like a ruler from payday to payday, with a mark for every day. Dark days are behind you,
 * the coloured one is today, and a long one has a bill. Drag along it and it tells you about
 * each day, see feel.js. Everything it says is also in a list somewhere, so screen readers can
 * skip this.
 */
export function ruler(book, now, arriving) {
    const days = daysUntilPay(book, now);
    const at = days.findIndex(day => day.when === 'today') * 100 / (days.length - 1);
    let last = -NUMBER_EVERY;
    return html`<div class="ruler ${arriving ? 'arriving' : ''}" aria-hidden="true">
        <div class="ruler-top">${at > 16 && html`<span>${shortDay(book.pay.start)}</span>`}
            ${at < 80 && html`<span class="now" style="left:clamp(1.3rem, ${at}%, 100% - 1.3rem)">Today</span>`}<span class="end">${shortDay(book.pay.end)}</span><button type="button" class="readout" data-open="day" tabindex="-1"></button></div>
        <div class="ticks">${days.map((day, i) => {
            const numbered = day.due && i - last >= NUMBER_EVERY && i < days.length - 1;
            if (numbered) last = i;
            return html`<i class="${day.when} ${day.due ? 'due' : ''} ${day.payday ? 'payday' : ''}" style="--i:${i}" data-date="${day.date}" data-say="${say(book, now, day)}">${numbered && html`<b>${Number(day.date.slice(8))}</b>`}</i>`;
        })}</div></div>`;
}

/** What the ruler says about one day. */
function say(book, now, {date, when: time}) {
    const about = text => day(date, book.today) + ', ' + text;
    if (date === book.pay.end) return about('payday');
    const bills = now.toPay.filter(bill => bill.due === date);
    if (bills.length) return about(bills.map(bill => bill.budget.category + ' ' + whole(bill.left)).join(' and '));
    if (time === 'coming') return about(when(date, book.today));
    const spent = inAndOut(book.rows.filter(row => row.date === date && book.counts(row))).moneyOut;
    if (spent) return about(whole(spent) + ' spent');
    return about(time === 'today' ? 'today' : date <= now.statementDate ? 'nothing spent' : 'nothing added');
}

const short = cents => cents >= 100000 ? 'R' + (cents / 100000).toFixed(cents >= 1000000 ? 0 : 1).replace('.0', '') + 'k' : whole(cents);

/**
 * One or two bars for every stretch between paydays. Tap one to open it. With two bars each
 * has its own address, and a tap anywhere above or beside a bar counts too.
 * @param history a list of {pay, values}
 * @param linkTo  gets the payday, and which of the two bars. That is null for the date
 */
export function bars(history, selected, linkTo, names = null) {
    const most = Math.max(1, ...history.flatMap(h => h.values));
    if (names) return html`<div class="bars">${history.map(({pay, values}) => html`
        <div aria-current="${pay === selected ? 'true' : 'false'}"><b>${short(values.at(-1))}</b>
            <span class="columns two">${values.map((value, i) => html`<a href="${linkTo(pay, i)}" aria-label="${shortDay(pay.start)}, ${names[i]}: ${rand(value)}"><i style="height:${value * 100 / most}%"></i></a>`)}</span>
            <a class="date" href="${linkTo(pay, null)}" data-replace>${shortDay(pay.start)}</a></div>`)}</div>
        <p class="key"><i></i>${names[0]} <i></i>${names[1]}</p>`;
    return html`<div class="bars">${history.map(({pay, values}) => html`
        <a href="${linkTo(pay)}" data-replace aria-current="${pay === selected ? 'true' : 'false'}" aria-label="${shortDay(pay.start)}: ${rand(values[0])}">
            <b>${short(values[0])}</b><span class="columns"><i style="height:${values[0] * 100 / most}%"></i></span>
            <span>${shortDay(pay.start)}</span></a>`)}</div>`;
}

/** What you spent so far next to the daily plan. */
export function pace(plan) {
    const {list, line} = plan;
    const most = Math.max(line.limit, plan.spent);
    const x = i => list.length === 1 ? 300 : i * 300 / (list.length - 1);
    const y = cents => 100 - cents * 94 / most;
    const spent = list.filter(day => day.soFar !== null).map((day, i) => x(i) + ',' + y(day.soFar));
    const here = spent.at(-1)?.split(',') ?? [];
    return html`<figure class="pace">
        <svg viewBox="0 0 300 102" preserveAspectRatio="none" role="img" aria-label="What you spent next to the plan, day by day">
            <polyline class="planned" points="${list.map((day, i) => x(i) + ',' + y(day.plan)).join(' ')}"/>
            <polyline class="spent" points="${spent.join(' ')}"/></svg>
        <span class="here" style="left:${here[0] / 3}%;top:${here[1] * 100 / 102}%"></span>
        <figcaption><span>${shortDay(line.from)}</span><span>${whole(line.limit)} by ${shortDay(addDays(line.from, line.days))}</span></figcaption></figure>`;
}
