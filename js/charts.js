// Three small charts in plain HTML and SVG. A chart library would be bigger than the whole
// rest of the app, and this has to open fast on a phone.

import {html} from './html.js';
import {rand, whole} from './money.js';
import {addDays, day, shortDay, when} from './dates.js';
import {daysUntilPay, inAndOut} from './engine.js';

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
            ${at < 80 && html`<span class="now" style="left:clamp(1.3rem, ${at}%, 100% - 1.3rem)">Today</span>`}<span class="end">${shortDay(book.pay.end)}</span><span class="readout"></span></div>
        <div class="ticks">${days.map((day, i) => {
            const numbered = day.due && i - last >= NUMBER_EVERY && i < days.length - 1;
            if (numbered) last = i;
            return html`<i class="${day.when} ${day.due ? 'due' : ''} ${day.payday ? 'payday' : ''}" style="--i:${i}" data-say="${say(book, now, day)}">${numbered && html`<b>${Number(day.date.slice(8))}</b>`}</i>`;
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
 * One or two bars for every stretch between paydays. Tap one to open it.
 * @param history a list of {pay, values}
 */
export function bars(history, selected, linkTo, names = null) {
    const most = Math.max(1, ...history.flatMap(h => h.values));
    return html`<div class="bars">${history.map(({pay, values}) => html`
        <a href="${linkTo(pay)}" data-replace aria-current="${pay === selected ? 'true' : 'false'}" aria-label="${shortDay(pay.start)}: ${values.map((value, i) => (names ? names[i] + ' ' : '') + rand(value)).join(', ')}">
            <b>${short(values.at(-1))}</b><span class="columns ${names ? 'two' : ''}">${values.map(value => html`<i style="height:${value * 100 / most}%"></i>`)}</span>
            <span>${shortDay(pay.start)}</span></a>`)}</div>
        ${names && html`<p class="key"><i></i>${names[0]} <i></i>${names[1]}</p>`}`;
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
