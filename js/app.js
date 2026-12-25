// Starts everything and ties it together:
//
//     your data changes  ->  makeBook  ->  the page is drawn again
//
// There is no other way for a number to get on the screen. That is why one payment changes
// your balance, its budget, the warnings, your savings and the trip to payday all at once.

import {makeBook} from './book.js';
import {forecast} from './engine.js';
import {reversed, saveThousands, suggestCategory} from './changes.js';
import {today} from './dates.js';
import {html, icon, ICONS, logo} from './html.js';
import {centsPart, readAmount, THOUSANDS, whole, writeThousands} from './money.js';
import {arrived, forgetCopy, keepCopy, keptCopy, localStore, sharedFile, standIn, waitingFor} from './store.js';
import {connect, isCloudReady} from './cloud.js';
import {notice} from './blocks.js';
import {DRAWERS, placeOf, preview, shareNote} from './drawers.js';
import {effectOf, effectOfCard, effectOfInside, effectOfPart, effectOfPlan, effectOfPot, effectOfSpend} from './effects.js';
import {BUTTONS, FORMS, ratesIn, readEntry} from './forms.js';
import {answer, buzz, changeInside, changeText, glideHeight, keepPressed, listenToCharts, listenToPresses, nextNumber, pick, shake, turnPage, watchBars, watchSwitches} from './feel.js';
import * as pages from './pages.js';
import {finish, goal, pot, prospect} from './savings-screens.js';
import {findPot, isRateOn} from './savings.js';

const {home, allTogether, spending, budget, bills, flow, paidWith, income, others, unplanned, category, payments, ahead, planning, card, sort, settings, rules, totals, regular, compare} = pages;
const PAGES = {home, together: allTogether, spending, budget, goal, pot, bills, flow, with: paidWith, income, others, unplanned, category, payments, ahead, planning, card, sort, settings, rules, totals, regular, compare};
const TITLES = {home: 'Home', together: 'All together', spending: 'Spending', budget: 'Budget', goal: 'Savings', pot: 'Savings', bills: 'Bills', flow: 'In and out', with: 'Paid with', income: 'Came in', others: 'Besides bills', unplanned: 'Without a budget',
    category: 'Category', payments: 'Payments', ahead: 'Plan ahead', planning: 'Plan', card: 'Credit card', sort: 'To sort', settings: 'Settings', rules: 'Sorting rules', totals: 'What counts', regular: 'Every month', compare: 'Next to last time'};
// The pages further in, and where they belong if you open one straight from its address.
const PARENTS = {together: 'home', pot: 'goal', bills: 'home', flow: 'spending', with: 'flow', income: 'flow', others: 'flow', unplanned: 'budget', category: 'spending', payments: 'spending', ahead: 'budget', planning: 'ahead',
    card: 'home', sort: 'home', settings: 'home', rules: 'settings', totals: 'settings', regular: 'spending', compare: 'spending'};

const main = document.querySelector('main');
const drawer = document.getElementById('drawer');
const drawerBody = drawer.querySelector('.drawer-body');
const menu = document.querySelector('.shell nav');
const calmly = matchMedia('(prefers-reduced-motion: reduce)');

let store = null;
let docs = null;
let context = null;           // what every page and drawer gets, see refresh()
let open = null;              // the drawer that is open: {name, data}
let fresh = null;             // the payment you just added, to light it up
let view = 0;                 // which of its numbers the top shows, see headlines() in blocks.js
let arriving = true;          // the ruler of the bills only fills in once
const search = {text: '', all: false, big: false};

// ---------- Drawing ----------

let worked = {}; // the last book, so that only going to another page does not work it all out again

function refresh() {
    if (worked.docs !== docs || worked.day !== today()) {
        const book = makeBook(docs, today());
        worked = {docs, day: today(), book, now: forecast(book)};
    }
    const {book, now} = worked;
    writeThousands(book.thousands);
    context = {docs, book, now, params: context?.params ?? {}, search, store, fresh, view, arriving, theme: window.theme.choice()};
}

function route() {
    const [name, query] = location.hash.replace(/^#\//, '').split('?');
    if (context) context.params = Object.fromEntries(new URLSearchParams(query));
    return PAGES[name] ? name : 'home';
}

function draw() {
    if (!docs) return;
    refresh();
    const page = route();
    const {from = PARENTS[page], tab = tabOf(page)} = history.state ?? {};
    context.back = page in PARENTS ? {href: '#/' + from, title: TITLES[from]} : null;
    const moves = [watchBars(main), watchSwitches(main)];
    show(PAGES[page](context));
    keepPressed(main);
    moves.forEach(move => move());
    document.body.classList.toggle('further', page in PARENTS);
    document.body.dataset.page = page;
    document.title = (context.params.name ? context.book.called(context.params.name) : TITLES[page]) + ' - Vasbyt';
    document.querySelector('.brand .where').textContent = TABS.includes(page) && page !== 'home' ? TITLES[page] : '';
    document.querySelector('.tool[data-open=import]').hidden = !context.book.hasStatement; // without one there is nothing to update
    markTab(tab);
    countUp();
    if (page === 'bills') arriving = false;
}

/** Everything on a page sits in one box, so it can move as a whole. */
const show = content => main.innerHTML = html`<div class="page">${content}</div>`;

const TABS = ['home', 'spending', 'budget', 'goal'];
function markTab(tab) {
    const link = menu.querySelector(`[data-page=${tab}]`);
    if (link.ariaCurrent) return;
    menu.querySelector('[aria-current]')?.removeAttribute('aria-current');
    link.setAttribute('aria-current', 'page');
    pick(menu, link, TABS.indexOf(tab));
}

// ---------- Finding your way back ----------
//
// Every place you visit gets a note in the browser's history: which page you came from, how
// far in you are, and an id. With that id we remember how far you had scrolled and what you
// had folded open, so Back really brings you back to where you were.

//
// A phone that is short of room throws the app away while you are doing something else. The place
// where you were survives that, so it opens again right there.

history.scrollRestoration = 'manual';
const PLACE = 'my-money:place';
const places = new Map(JSON.parse(sessionStorage.getItem(PLACE) ?? '[]')); // id -> {scroll, open}
document.addEventListener('visibilitychange', () => {
    if (document.hidden && docs) sessionStorage.setItem(PLACE, JSON.stringify([[here.id, {scroll: window.scrollY, open: unfolded()}]]));
});

/** What you had folded open. By its name without numbers, because "2 done" can become "3 done". */
const nameOf = fold => (fold.querySelector('summary :is(.line-name, .closed)') ?? fold.querySelector('summary')).textContent.replace(/\d+/g, '');
const unfolded = () => [...main.querySelectorAll('details[open]')].map(nameOf);

/** Without a place you were there for the first time: then everything is as the page made it. */
function bringBack(place) {
    if (place) for (const fold of main.querySelectorAll('details')) fold.open = place.open.includes(nameOf(fold));
    window.scrollTo(0, place?.scroll ?? 0);
}

/** The tab a page belongs to. */
const tabOf = page => page in PARENTS ? tabOf(PARENTS[page]) : page;

/** The place we are at now. history.state already points at the next one when we leave. */
let here;
function beginHere() {
    here = {page: route(), ...history.state};
    if (!here.id) history.replaceState(here = {id: crypto.randomUUID(), depth: 0, page: here.page, tab: tabOf(here.page)}, '');
}
beginHere();

function go() {
    if (!docs) { // your numbers are still on their way, but the menu already answers
        beginHere();
        return window.takeShape();
    }
    const was = shownPay();
    places.set(here.id, {scroll: window.scrollY, open: unfolded()});
    const page = route(), from = here;
    here = history.state;
    if (!here?.id) { // a new place, and not one we go back to
        const sideways = page === from.page && page in PARENTS; // another payday on the same page
        here = {id: crypto.randomUUID(), depth: from.depth + 1, page, from: sideways ? from.from : from.page, tab: page in PARENTS ? from.tab : page};
        history.replaceState(here, '');
    }
    view = 0; // a page always opens with the number that counts
    const way = swiped ? {} : wayFrom(from, was);
    swiped = false;
    turnPage(main, way, () => {
        draw();
        bringBack(places.get(here.id));
    });
    if ((here.page === 'settings') !== (from.page === 'settings')) turnGear(here.page === 'settings' ? main.querySelector('.gear') : settingsButton, here.page === 'settings' ? 1 : -1);
}

const settingsButton = document.querySelector('.settings');
/** The gear goes along with you: it comes to rest on the page, and turns back when you leave. */
function turnGear(gear, way) {
    if (!gear) return;
    gear.style.setProperty('--way', way);
    answer(gear);
}

/** Which way you go, see turnPage() in feel.js. */
function wayFrom(from, was) {
    const tabs = TABS.indexOf(here.tab) - TABS.indexOf(from.tab);
    if (tabs) return {kind: 'aside', direction: Math.sign(tabs)};
    if (here.page === from.page && TABS.includes(here.page)) return {kind: 'step', direction: later(was)};
    return {kind: 'deeper', direction: TABS.includes(here.page) || here.depth < from.depth ? -1 : 1};
}

/** 1 if the page is now about a later payday than it was, -1 if it is an earlier one. */
const later = was => shownPay() > was ? 1 : shownPay() < was ? -1 : 0;

// Swiping back from the edge of a phone already slides the page by itself. Not twice.
let swiped = false;
window.addEventListener('popstate', event => swiped = Boolean(event.hasUAVisualTransition));
window.addEventListener('hashchange', () => {
    go();
    openAsked();
});

/** From the icon on your home screen: hold it for Add a payment, or share a statement with the app. */
async function openAsked() {
    const add = new URLSearchParams(location.hash.split('?')[1]).get('add');
    const isShared = location.search === '?shared';
    if (!add && !isShared) return;
    history.replaceState(history.state, '', location.pathname + (add ? '#/home' : location.hash)); // once is enough
    if (add) return openDrawer('entry', {kind: add});
    const file = await sharedFile();
    if (file) openDrawer('import', {file});
}

/** Draws the same page again, because your data changed. */
function redraw() {
    if (!docs) return draw();
    const place = {scroll: window.scrollY, open: unfolded()};
    draw();
    bringBack(place);
}

/** When the big number changes, it counts to the new one, and says how much it changed. */
let shown = null; // the number you saw last, on which page, and what it was about
function countUp() {
    const box = main.querySelector('[data-count]');
    if (!box) return;
    const to = Number(box.dataset.count);
    const {part} = box.dataset;
    const from = shown?.page === here.page ? shown.number : to; // another page is about something else
    const samePart = shown?.part === part;
    shown = {number: to, page: here.page, part};
    if (from === to || calmly.matches) return;
    const rands = box.children[0];
    if (samePart) { // after a payday the difference means nothing
        box.append(Object.assign(document.createElement('span'), {className: 'change', ariaHidden: 'true', textContent: (to > from ? '+' : '\u2212') + whole(Math.abs(to - from))}));
    }
    const started = performance.now() + (drawer.open ? 160 : 0); // let the drawer get out of the way
    requestAnimationFrame(function step(time) {
        const done = Math.min(1, Math.max(0, time - started) / 450);
        const now = Math.abs(Math.round(from + (to - from) * (1 - (1 - done) ** 3))); // fast, then settling
        rands.textContent = whole(now);
        if (done < 1 && box.isConnected) requestAnimationFrame(step);
    });
}

// ---------- Saving ----------

/** Saves, tells you what happened, and offers to undo it. */
function commit({changes, message, fresh: row, page, stay, big, newPay}) {
    buzz(big ? 'big' : 'done');
    if (newPay) arriving = true; // a new ruler
    if (changes.length) {
        const undo = reversed(docs, changes);
        fresh = row ?? null;
        clearTimeout(freshTimer);
        freshTimer = setTimeout(() => fresh = null, 2500); // it is only new for a moment
        store.save(changes).catch(error => {
            console.error(error);
            toast('That could not be saved. ' + (error.code === 'permission-denied' ? 'This account has no access.' : 'Try again.'));
        });
        toast(message, () => store.save(undo));
    } else {
        toast(message);
    }
    if (stay) {
        fillDrawer(); // the list of paydays stays open, so that you can add more
        return;
    }
    closeDrawer(() => {
        if (page && route() !== page) location.hash = '#/' + page;
    });
}

let freshTimer;
let toastTimer;
function toast(message, undo = null) {
    const box = document.getElementById('toast');
    box.innerHTML = html`<div class="toast" role="status"><span>${message}</span>${undo && html`<button type="button" data-undo>Undo</button>`}
        <button type="button" class="toast-close" aria-label="Close this message">&times;</button></div>`;
    const leave = () => {
        clearTimeout(toastTimer);
        const message = box.firstElementChild;
        message?.classList.add('going-down');
        setTimeout(() => message?.remove(), 170); // only this one, there may be a new one by then
    };
    box.querySelector('.toast-close').onclick = leave;
    if (undo) box.querySelector('[data-undo]').onclick = () => {
        undo();
        toast('Undone. It never happened.');
    };
    // A drawer lies over everything, so the message has to be in there while one is open.
    (drawer.open ? drawer : document.body).append(box);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(leave, undo ? 9000 : 6000); // longer when there is an Undo
}

// ---------- The drawer ----------

function fillDrawer() {
    drawerBody.innerHTML = DRAWERS[open.name](context, open.data);
    keepPressed(drawerBody);
    drawerBody.querySelectorAll('form').forEach(form => live(form, null));
    fitDrawer();
}
const fitDrawer = glideHeight(drawer);

/** Puts a file in the box where you would choose it yourself. The app only reads it when you press the button. */
function fillIn(file) {
    const list = new DataTransfer();
    list.items.add(file);
    drawerBody.querySelector('[type=file]').files = list.files;
}

let asked = null; // the drawer you asked for before your numbers were there. It opens as soon as they are
function openDrawer(name, data) {
    if (!docs) return asked = [name, data];
    open = {name, data};
    fillDrawer();
    if (data.file) fillIn(data.file);
    drawer.classList.remove('leaving');
    if (!drawer.open) {
        history.pushState({...history.state, drawer: true}, ''); // so that Back closes the drawer
        drawer.showModal();
    }
    drawerBody.scrollTop = 0;
    const part = data.at && drawerBody.querySelector(`[name=${data.at}]`).closest('.block'); // what you came for is further down
    if (part) drawerBody.scrollTop = part.getBoundingClientRect().top - drawerBody.querySelector('h1').getBoundingClientRect().bottom - 12;
}

// Closing always goes through Back, so the history stays right however you close it.
let afterClosing = null;
function closeDrawer(then = null) {
    afterClosing = typeof then === 'function' ? then : null;
    history.state?.drawer ? history.back() : hideDrawer();
}

function hideDrawer() {
    afterClosing?.();
    afterClosing = null;
    if (!drawer.open) return;
    const finish = () => {
        document.body.append(document.getElementById('toast'));
        drawer.classList.remove('leaving');
        drawer.close();
        drawerBody.replaceChildren();
        open = null;
    };
    if (calmly.matches) finish();
    else {
        drawer.classList.add('leaving'); // from wherever your finger left it
        drawer.style.transform = '';
        drawer.style.setProperty('--pulled', 0);
        setTimeout(finish, 210); // as long as the animation in style.css
    }
}
window.addEventListener('popstate', hideDrawer);
drawer.querySelector('.drawer-close').addEventListener('click', () => closeDrawer());
drawer.addEventListener('cancel', event => { // the Escape key
    event.preventDefault();
    closeDrawer();
});
drawer.addEventListener('click', event => {
    const box = drawer.getBoundingClientRect();
    if (event.target === drawer && (event.clientY < box.top || event.clientX < box.left)) closeDrawer(); // the dark part
});

// On a phone: drag the top down to close it. A quick flick is enough.
const grip = drawer.querySelector('.drawer-top');
const FAR = 110;  // pixels
const FAST = 0.4; // pixels in a millisecond
let dragStart = null; // where and when your finger came down
const draggedBy = event => Math.max(0, event.clientY - dragStart.y);
grip.addEventListener('pointerdown', event => {
    if (matchMedia('(max-width: 59.99rem)').matches && !event.target.closest('button')) {
        dragStart = {y: event.clientY, time: event.timeStamp};
        grip.setPointerCapture(event.pointerId);
    }
});
grip.addEventListener('pointermove', event => {
    if (!dragStart) return;
    drawer.style.transform = `translateY(${draggedBy(event)}px)`;
    drawer.style.setProperty('--pulled', Math.min(1, draggedBy(event) / drawer.offsetHeight).toFixed(3)); // the page behind it gets lighter
});
for (const type of ['pointerup', 'pointercancel']) {
    grip.addEventListener(type, event => {
        if (dragStart === null) return;
        const y = draggedBy(event);
        const flick = y > 20 && y / (event.timeStamp - dragStart.time) > FAST;
        const enough = type === 'pointerup' && (y > FAR || flick);
        dragStart = null;
        if (enough) return closeDrawer();
        drawer.style.transform = '';
        drawer.style.setProperty('--pulled', 0);
        if (!calmly.matches) drawer.animate([{transform: `translateY(${y}px)`}, {transform: 'none'}], {duration: 260, easing: 'cubic-bezier(0.32, 0.72, 0, 1)'});
    });
}

// A phone's keyboard lies over the page. Lift the drawer above it, so the button stays in sight.
if (window.visualViewport) {
    const makeRoom = () => {
        const covered = window.innerHeight - visualViewport.height - visualViewport.offsetTop;
        drawer.style.setProperty('--keyboard', (covered > 80 ? covered : 0) + 'px');
    };
    visualViewport.addEventListener('resize', makeRoom);
    visualViewport.addEventListener('scroll', makeRoom);
}

// ---------- Forms that answer while you fill them in ----------

/** @param changed the name of the box you just changed, or null when the form opens */
function live(form, changed) {
    const boxes = form.elements;
    if (form.dataset.form === 'entry') liveEntry(form, boxes, changed);
    if (['categorise', 'part', 'inside'].includes(form.dataset.form)) { // typing a new category un-picks the old one, and the other way around
        if (changed === 'newCategory' && boxes.newCategory.value) unpick(form);
        if (changed === 'category') boxes.newCategory.value = '';
    }
    if (form.dataset.form === 'inside') {
        const result = FORMS.inside(context, new FormData(form));
        showEffect(form, result.mistake ? {} : effectOfInside(context, result));
    }
    if (form.dataset.form === 'part') {
        const result = FORMS.part(context, new FormData(form));
        showEffect(form, result.mistake ? {} : effectOfPart(context, result));
    }
    if (form.dataset.form === 'categorise') {
        const row = context.book.rows.find(other => other.id === boxes.id.value);
        // As long as it stays where it is, there is nothing to ask and nothing to save. Unless you
        // sorted it by hand: then you may still want the same for others like it.
        const asIs = (!row.byHand || row.parts) && !boxes.newCategory.value.trim() && (boxes.category.value || placeOf(row)) === placeOf(row);
        form.querySelectorAll('[data-then]').forEach(part => part.hidden = asIs);
        if (!row.parts) form.querySelector('[data-preview]').innerHTML = preview(context,
            {row, keyword: boxes.keyword.value, scope: boxes.scope.value, margin: Number(boxes.margin.value)});
    }
    if (['budget', 'once', 'regular'].includes(form.dataset.form)) {
        const result = FORMS[form.dataset.form](context, new FormData(form));
        showEffect(form, result.mistake ? {} : effectOfPlan(context, result.changes, result.plan));
        const note = form.querySelector('[data-share]');
        if (note) changeText(note, shareNote(context, new FormData(form)));
    }
    if (form.dataset.form === 'rename') showEffect(form, FORMS.rename(context, new FormData(form)));
    if (form.dataset.form === 'card') {
        const more = form.querySelector('[data-more]'), owed = readAmount(boxes.owed.value.replace('-', '')), known = context.book.card?.owed;
        if (more) {
            more.hidden = !(owed > known);
            if (changed === 'owed') boxes.bought.value = owed - known < SMALL_CHANGE ? 'no' : 'yes';
        }
        const result = FORMS.card(context, new FormData(form));
        showEffect(form, result.mistake ? {} : effectOfCard(context, result.changes));
    }
    if (form.dataset.form === 'pot') {
        const since = form.querySelector('[data-new-rate]'), own = findPot(context.book, boxes.id?.value);
        if (since) since.hidden = isRateOn(own, context.book.today, ratesIn(new FormData(form)));
        const result = FORMS.pot(context, new FormData(form));
        showEffect(form, result.mistake ? {} : effectOfPot(context, result.changes, result.id));
    }
    if (form.dataset.form === 'spend') {
        const result = FORMS.spend(context, new FormData(form));
        showEffect(form, result.mistake ? {} : effectOfSpend(context, result.changes, boxes.pot.value, {date: boxes.date.value, amount: readAmount(boxes.amount.value)}));
    }
    if (form.dataset.form === 'what-if' && changed) {
        document.getElementById('finish').innerHTML = finish(context, findPot(context.book, boxes.pot.value), Number(boxes.monthly.value) * 100);
        form.querySelector('[type=submit]').hidden = false;
    }
}
const SMALL_CHANGE = 2000; // R20: a difference like that on your card is interest or a fee, and not something you bought

const unpick = form => form.querySelectorAll('[name=category]').forEach(radio => radio.checked = false);

function liveEntry(form, boxes, changed) {
    if (changed === 'category') {
        form.dataset.chosen = 'yes';
        boxes.newCategory.value = '';
    }
    if (changed === 'newCategory') {
        form.dataset.chosen = boxes.newCategory.value ? 'yes' : '';
        unpick(form);
    }
    if (changed === 'text' && !form.dataset.chosen && !boxes.id && !boxes.due) { // guess, until you pick one yourself
        const guess = suggestCategory(context.book, boxes.text.value, false);
        form.querySelectorAll('[name=category]').forEach(radio => {
            radio.checked = Boolean(guess) && radio.value === guess;
            if (radio.checked && radio.closest('details')) radio.closest('details').open = true;
        });
    }
    if (!boxes.id) {
        const amount = readAmount(boxes.amount.value);
        const words = boxes.due ? ['Mark', 'as paid'] : boxes.kind.value === 'move' ? ['Move'] : ['Add'];
        if (amount) words.splice(1, 0, whole(amount) + (amount % 100 ? centsPart(amount) : ''));
        form.querySelector('[data-add]').textContent = words.join(' ');
    }
    const result = readEntry(context.book, new FormData(form));
    showEffect(form, result.mistake ? {} : effectOf(context, result.changes, result.row));
}

/** What saving this would do, just above the button: what it is now, and what it becomes. */
function showEffect(form, {rows = []}) {
    const box = form.querySelector('[data-effect]');
    const line = ({says, name, was, is, over}) => !name ? html`<p>${says}</p>`
        : html`<p class="becomes"><span>${name}</span><span>${was && was !== is && html`<span class="was">${was}</span>${icon(ICONS.becomes)}`}<strong class="${over ? 'over' : ''}">${is}</strong></span></p>`;
    box.hidden = !rows.length;
    changeInside(box, String(html`${rows.map(line)}`));
}

// ---------- Listening ----------

listenToPresses();
listenToCharts();
// Holding your finger on something is not a question for the browser. In a box it still is, to paste.
document.addEventListener('contextmenu', event => {
    if (matchMedia('(pointer: coarse)').matches && !event.target.closest('input')) event.preventDefault();
});

document.addEventListener('input', event => {
    if (event.target.matches('[type=radio], [type=checkbox], [type=range]')) buzz('tick');
    const form = event.target.closest('form[data-form]');
    form?.querySelector('.mistake')?.remove(); // you are doing something about it
    if (form) live(form, event.target.name);
    if (drawer.contains(form)) fitDrawer();
    if (event.target.name === 'theme') window.theme.choose(event.target.value);
    if (event.target.name === 'thousands') { // saving draws the page again, so let the mark slide over first
        const how = event.target.value;
        setTimeout(() => commit({changes: saveThousands(how), message: `From now on: R1${THOUSANDS[how]}000.`}), calmly.matches ? 0 : 260);
    }
    if (event.target.name === 'repay') document.getElementById('finish').innerHTML = pages.paidOff(context, Number(event.target.value) * 100);
    if (['horizon', 'until'].includes(event.target.name) && event.target.closest('.prospect')) { // what you will have on another day
        const {horizon, until, pot} = event.target.form.elements;
        document.getElementById('prospect').innerHTML = prospect(context, pot?.value, horizon.value === 'other' ? until.value : horizon.value);
        fitDrawer();
    }
    if (event.target.name === 'time') { // another payday has its own answers
        const scope = drawerBody.querySelector('[name=scope]:checked')?.value;
        open.data = {...open.data, key: event.target.value, pay: undefined, scope};
        fillDrawer();
        drawerBody.querySelector('[name=time]:checked').focus();
    }
    const looking = event.target.closest('.search');
    if (looking) {
        const {text, all, big} = looking.elements;
        Object.assign(search, {text: text.value, all: all.checked, big: big.checked});
        document.getElementById('found').innerHTML = pages.foundPayments(context);
    }
});

/** The plus next to an amount: 45 and then 30, and the app adds them up. */
function addAnother(box) {
    if (!/[\d]\s*$/.test(box.value)) return box.focus();
    box.value = box.value.trim() + '+';
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
    box.dispatchEvent(new Event('input', {bubbles: true}));
}
// Your keyboard stays open while you press it, so you can go on typing.
document.addEventListener('mousedown', event => event.target.closest('[data-plus]') && event.preventDefault());

document.addEventListener('submit', async event => {
    event.preventDefault(); // never leave the page
    const form = event.target.closest('form[data-form]');
    if (!form) return;
    if (form.dataset.busy) return; // a double tap must not save twice
    form.dataset.busy = 'yes';
    const result = await FORMS[form.dataset.form](context, new FormData(form));
    delete form.dataset.busy;
    form.querySelector('.mistake')?.remove();
    if (result.mistake) { // next to the button that you pressed, because that is where you are looking
        (form.querySelector('.actions') ?? form).insertAdjacentHTML('afterbegin', html`<p class="mistake" role="alert">${result.mistake}</p>`);
        form.querySelector('.mistake').scrollIntoView({block: 'nearest'});
        if (drawer.contains(form)) fitDrawer();
        shake(form);
    } else {
        commit(result);
    }
});

document.addEventListener('click', async event => {
    const link = event.target.closest('a[data-back], a[data-replace]');
    if (link) {
        // The way back is the real Back when you came from there. Stepping through paydays
        // takes the place of the page you were on, so Back does not step through them again.
        if ('back' in link.dataset && here.depth > 0) {
            event.preventDefault();
            history.back();
        } else if ('replace' in link.dataset) {
            event.preventDefault();
            history.replaceState(here, '', link.getAttribute('href'));
            places.delete(here.id);
            const was = shownPay();
            route(); // reads the new payday from the address
            turnPage(main, {kind: 'step', direction: later(was)}, redraw);
        }
        return;
    }
    if (event.target.closest('.settings')) {
        turnGear(settingsButton, 1);
        return;
    }
    const brand = event.target.closest('.shell .brand');
    if (brand) { // it bites
        buzz('bite');
        answer(brand);
    }
    const tab = event.target.closest('.shell nav a, .shell .brand');
    if (tab) {
        if (tab.hash === (location.hash || '#/home')) { // you are already there: back to the top
            event.preventDefault();
            if (!brand) answer(tab);
            window.scrollTo({top: 0, behavior: calmly.matches ? 'auto' : 'smooth'});
        } else markTab(tab.dataset.page ?? 'home'); // at once, before the page is drawn
        return;
    }
    if (event.target.closest('[data-view]')) {
        view++;
        redraw();
        nextNumber(main);
        main.querySelector('[data-view]').focus({preventScroll: true});
        return;
    }
    if (event.target.closest('[data-plus]')) return addAnother(event.target.closest('.big-amount').querySelector('input'));
    const button = event.target.closest('[data-open], [data-do], [data-go]');
    if (!button) return;
    const {open: name, do: action, go: page, ...data} = button.dataset;
    if (button.matches('.add')) answer(button);
    if (name) openDrawer(name, data);
    else if (page) closeDrawer(() => location.hash = '#/' + page);
    else if (action === 'download') download();
    else if (action === 'leave') await store.leave();
    else if (action === 'again') location.reload();
    else commit(BUTTONS[action](context, data));
});

/** The payday that the page is about, as text that sorts by date. */
const shownPay = () => context.params.pay ?? context.book.pay.start;

/** All your data in one file. It stays between you and your device. */
function download() {
    const file = new Blob([JSON.stringify({app: 'my-money', saved: today(), docs})], {type: 'application/json'});
    const link = Object.assign(document.createElement('a'), {href: URL.createObjectURL(file), download: `my-money-${today()}.json`});
    link.click();
    URL.revokeObjectURL(link.href);
}

// ---------- Starting ----------
//
// You never look at an empty screen. index.html has the shape of a page in it, and start.js picks the
// right one. Then the copy on this device fills it with your numbers, and only after that does
// the app go and ask Google who you are and what is new.

const shape = [...main.children]; // the page without words from index.html
const SLOW = 10000;               // milliseconds: from here on you want to know why
let last = '';                    // the data on the screen, as text

/** Shows that shape, and says something if it stays for too long. */
function showShape() {
    main.replaceChildren(...shape);
    setTimeout(() => shape[0].isConnected && show(html`<section class="block empty"><h1>This takes long</h1><p>There is no answer yet. Do you have a signal?</p>
        <button type="button" data-do="again">Try again</button></section>`), SLOW);
}

/** The same data is the same text, whatever order it came in. */
const asText = data => JSON.stringify(data, (_, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1)) : value);

function use(newStore) {
    store = newStore;
    document.body.classList.remove('signed-out');
    if (!docs) showShape();
    let waiting = store === stand ? [] : waitingFor(store.uid);
    if (waiting.length) store.save(waiting).catch(console.error); // first this, so the first answer has it in it
    store.listen((newDocs, status) => {
        document.getElementById('sync').hidden = !status?.waiting; // still has to be sent
        // Nothing at all from this device only means that the real answer is still on its way.
        if (status?.offline && !Object.keys(newDocs).length && (docs || navigator.onLine)) return;
        if (waiting.length) arrived(store.uid, waiting.length);
        waiting = [];
        const text = asText(newDocs);
        if (text === last) return;
        last = text;
        if (store.uid) keepCopy(store, newDocs);
        const isFirst = !docs;
        docs = newDocs;
        if (!isFirst) return redraw();
        draw();
        bringBack(places.get(here.id));
        if (asked) openDrawer(...asked);
        asked = null;
    }, error => {
        console.error(error);
        forgetCopy();
        docs = null;
        show(html`<section class="block empty"><h1>This account can't open it</h1><p>${error.code === 'permission-denied'
            ? 'This account has no access. Ask whoever runs the app, or sign in with another one.' : 'The database did not answer. Try again in a moment.'}</p>
            <button type="button" data-do="leave">Sign out</button></section>`);
    });
}

function askToSignIn(cloud) {
    forgetCopy();
    docs = null;
    document.body.classList.add('signed-out');
    show(html`<section class="block empty">${logo}<h1 class="hidden">Vasbyt</h1><p>What you have left until payday, the same on every device.</p>
        <button type="button" id="sign-in">Sign in with Google</button><p class="mistake" role="alert" hidden></p>
        ${notice('Other people who use the app can\u2019t see your numbers. Whoever runs it can, in the database.')}</section>`);
    document.getElementById('sign-in').onclick = () => cloud.signIn().catch(error => {
        if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(error.code)) return;
        const box = main.querySelector('.mistake');
        box.hidden = false;
        box.textContent = error.code === 'auth/popup-blocked' ? 'Your browser blocked the sign-in window. Allow pop-ups for this page and try again.'
            : 'Signing in did not work (' + (error.code ?? error.message) + ').';
    });
}

const copy = isCloudReady ? keptCopy() : null;
const real = Promise.withResolvers(); // the store of cloud.js
const stand = copy && standIn(copy, real.promise);

function askGoogle() {
    connect(Boolean(copy)).then(cloud => cloud.whoIsThere(found => {
        if (copy && copy.uid !== found?.uid) { // you signed out somewhere else: begin again, without the copy
            forgetCopy();
            location.reload();
        } else if (found) {
            use(found);
            real.resolve(found);
        } else askToSignIn(cloud);
    })).catch(error => {
        console.error(error);
        if (!docs) show(html`<section class="block empty"><h1>No connection</h1><p>The first time, the app needs the internet.</p>
            <button type="button" data-do="again">Try again</button></section>`);
    });
}

openAsked();
if (!isCloudReady) use(localStore());
else if (stand) {
    try {
        use(stand);
    } catch (error) { // whatever is wrong with the copy, it may never stand in the way
        console.error(error);
        forgetCopy();
        location.reload();
    }
    // First your numbers on the screen, then the rest: Google's part is ten times as big as the app.
    if (document.hidden) askGoogle();
    else requestAnimationFrame(() => setTimeout(askGoogle));
} else {
    showShape();
    askGoogle();
}

// The day can change while the app is open on your phone, and with it the payday.
let drawnOn = today();
document.addEventListener('visibilitychange', () => {
    if (!document.hidden && today() !== drawnOn) {
        drawnOn = today();
        redraw();
    }
});

// sw.js keeps a copy of the app itself, so that it opens at once and without a signal. When there is a
// newer version it is fetched while you go on. The app only changes over when you are not looking.
if ('serviceWorker' in navigator && location.hostname !== 'localhost') {
    const {serviceWorker} = navigator;
    let hadOne = Boolean(serviceWorker.controller), isNewer = false;
    const changeOver = () => isNewer && document.hidden && docs && !drawer.open && location.reload();
    serviceWorker.register('sw.js').then(worker => document.addEventListener('visibilitychange', () => {
        if (document.hidden) changeOver();
        else worker.update().catch(() => {}); // no signal: then the next time
    })).catch(console.error);
    serviceWorker.addEventListener('controllerchange', () => {
        isNewer = hadOne;
        hadOne = true;
        changeOver();
    });
}

