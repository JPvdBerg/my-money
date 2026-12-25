// How the app feels. What you do every day answers at once and stays small. Only the rare
// moments, like payday, get something more. Everything here explains something: which way you
// went, what became less, or which day is under your finger.
//
// If you asked your phone or computer for less motion, nothing here moves.

const still = matchMedia('(prefers-reduced-motion: reduce)');
const SOFT = 'cubic-bezier(0.32, 0.72, 0, 1)'; // quick at the start, soft at the end

// ---------- Touch ----------

/** Android phones can tap back. An iPhone does not let websites do that, so there it is quiet. */
const BUZZ = {tick: 8, bite: [6, 60, 16], done: 14, big: [14, 70, 24], no: [22, 50, 22]};
export const buzz = kind => navigator.vibrate?.(BUZZ[kind]);

// Everything you can press works the same way. It goes down the moment your finger lands on it, it
// stays down long enough to see, also after a quick tap, and it comes smoothly back up. While
// it is down it has the class "pushed", and style.css says how each thing looks then. (:active from
// the browser comes a moment too late on a phone, and is gone before you saw it.)

const PRESSABLE = 'button:enabled, a[href], summary, .chip, .choice, .switcher label, [type=file]';
const WIDE = '.line, .figure, .money, .money *, .bars *, .choice'; // you also touch these when you only want to scroll
const HOLD = 90;           // milliseconds. Shorter can also be a finger that scrolls past
const DOWN = 110;          // so long you see it go down, however quick you are
let pressed = null;        // {thing, since, timer}: what your finger is on

function push(thing) {
    // A big button goes down as many pixels as a small one, so they all feel equally deep.
    thing.style.setProperty('--deep', Math.min(0.975, Math.max(0.9, 1 - 8 / thing.offsetWidth)).toFixed(3));
    thing.classList.add('pushed');
}

function letUp() {
    clearTimeout(pressed?.timer);
    if (!pressed?.thing.closest('.old-page')) pressed?.thing.classList.remove('pushed'); // on a page that slides away it stays lit
    pressed = null;
}

export function listenToPresses() {
    const goDown = () => {
        pressed.since = performance.now();
        push(pressed.thing);
    };
    document.addEventListener('pointerdown', event => {
        letUp();
        const thing = event.button ? null : event.target.closest?.(PRESSABLE);
        if (!thing) return;
        pressed = {thing};
        if (event.pointerType !== 'mouse' && thing.matches(WIDE)) pressed.timer = setTimeout(goDown, HOLD);
        else goDown();
    });
    document.addEventListener('pointerup', () => {
        if (!pressed) return;
        clearTimeout(pressed.timer);
        if (!pressed.since) goDown(); // a short tap
        pressed.timer = setTimeout(letUp, Math.max(30, pressed.since + DOWN - performance.now())); // first the click, then up
    });
    document.addEventListener('pointercancel', letUp); // you were scrolling
    document.addEventListener('pointermove', event => { // off the button it comes up: letting go there does nothing
        if (pressed?.since && event.buttons) pressed.thing.classList.toggle('pushed', pressed.thing.contains(document.elementFromPoint(event.clientX, event.clientY)));
    });
    // Once for every press. If something is saved or refused, that takes over from this one.
    // What you pick from has a label, and that buzzes when the choice changes. See app.js.
    document.addEventListener('click', event => {
        const thing = event.target.closest?.(PRESSABLE);
        if (thing && thing.localName !== 'label') buzz('tick');
    });
}

/** The page was drawn again under your finger. What you pressed is a new element now, and that one comes up. */
export function keepPressed(box) {
    if (!pressed || pressed.thing.isConnected && !pressed.thing.closest('.old-page')) return;
    const says = thing => 'view' in thing.dataset ? 'the number' : thing.localName + (thing.ariaLabel ?? thing.textContent);
    const same = [...box.querySelectorAll(PRESSABLE)].find(other => says(other) === says(pressed.thing));
    if (!same) return;
    pressed.thing = same;
    if (pressed.since) push(same);
}

// ---------- Moving ----------

let oldPage = null; // the page that is on its way out

/**
 * Turns to another page. The old one stays in sight until the new one is there, so there is
 * never an empty moment, and you can tap on while it moves. How it moves says where you go:
 *
 *   aside   another tab: a short step to the left or the right
 *   deeper  something inside this page: on a phone it slides over it, and Back slides it off
 *   step    the same page for another payday: the name, the arrows and the white blocks stay, and
 *           only what is in them changes
 *
 * The old page moves in a layer of its own, and <main> cuts off what sticks out. Without that
 * a phone zooms out for a moment to show what is past the edge, and everything jumps.
 * @param direction 1 is to the right or further in, -1 is to the left or back
 */
export function turnPage(main, {kind, direction}, drawNew) {
    oldPage?.remove();
    oldPage = null;
    const old = main.firstElementChild;
    if (still.matches || !direction || !old) return drawNew();

    const moveBars = watchBars(main);
    const box = main.getBoundingClientRect();
    const {transform, opacity} = getComputedStyle(old); // it may still have been coming in itself
    const slides = kind === 'deeper' && matchMedia('(max-width: 40rem)').matches;
    const layer = oldPage = Object.assign(document.createElement('div'), {className: 'old-page', inert: true, ariaHidden: 'true'});
    if (slides && box.top > -window.scrollY) layer.append(copyOfTop());
    layer.append(old);
    main.after(layer);
    Object.assign(old.style, {position: 'absolute', top: box.top + 'px', left: box.left + 'px', width: box.width + 'px', transform, opacity});

    drawNew();
    const page = main.firstElementChild;
    const top = [...document.querySelectorAll('body > .shell > :not(nav)')];
    const timing = {duration: 280, easing: SOFT, delay: 45, fill: 'backwards'}; // just after the old one, so words don't run through each other
    let gone;
    if (slides) {
        const over = {duration: direction > 0 ? 400 : 340, easing: SOFT};
        const under = [{transform: 'translateX(-28%)', opacity: 0.5}, {transform: 'none', opacity: 1}];
        if (direction > 0) {
            main.classList.add('sliding-over');
            page.animate([{transform: 'translateX(100%)'}, {transform: 'none'}], over).finished.catch(() => {}).then(() => main.classList.remove('sliding-over'));
            gone = layer.animate(under.toReversed(), {...over, fill: 'forwards'});
            const pressed = layer.querySelector('.gear'), gear = page.querySelector('.heading .gear');
            if (pressed && gear) { // the gear you pressed stays where it is and turns, and the page comes in under it
                pressed.style.visibility = 'hidden';
                gear.animate([{translate: `-${page.offsetWidth}px`}, {translate: 'none'}], over);
                page.querySelector('.heading h1').animate([{opacity: 0}, {opacity: 1}], {duration: 160, delay: 70, fill: 'backwards'}); // not through the gear
            }
        } else {
            layer.classList.add('on-top');
            for (const part of [page, ...top]) part.animate(under, over);
            gone = layer.animate([{transform: 'none'}, {transform: 'translateX(100%)'}], {...over, fill: 'forwards'});
        }
    } else {
        const comes = [{opacity: 0, transform: `translateX(${direction * 28}px)`}, {opacity: 1, transform: 'none'}];
        const parts = kind === 'step' ? page.querySelectorAll('.block > *, .page > .notice') : [page];
        for (const part of parts) part.animate(comes, timing);
        if (kind === 'step') layer.classList.add('bare');
        if (box.top < 0) for (const part of top) part.animate([{opacity: 0}, {opacity: 1}], timing); // it was scrolled away
        gone = layer.animate([{opacity: 1, transform: 'none'}, {opacity: 0, transform: `translateX(${direction * -18}px)`}], {duration: 90, easing: 'ease-out', fill: 'forwards'});
    }
    gone.finished.catch(() => {}).then(() => layer.remove());
    if (kind === 'step') moveBars();
    else if (direction > 0 || kind === 'aside') grow(page);
}

/** The top bar goes away on a page further in, so the old page takes a copy with it. */
function copyOfTop() {
    const bar = document.querySelector('body > .shell');
    const copy = bar.cloneNode(true);
    const {top, left, width} = bar.getBoundingClientRect();
    copy.querySelector('nav').remove();
    copy.querySelectorAll('[id]').forEach(part => part.removeAttribute('id'));
    Object.assign(copy.style, {position: 'absolute', top: top + 'px', left: left + 'px', width: width + 'px'});
    return copy;
}

/** On a page you just opened the charts fill up, one after the other. Only the ones in sight. */
function grow(page) {
    const kinds = {
        '.money-bar': [{clipPath: 'inset(0 100% 0 0)'}, {clipPath: 'inset(0 0 0 0)'}],
        '.meter span': [{transform: 'scaleX(0)'}, {transform: 'none'}],
        '.columns i': [{transform: 'scaleY(0)'}, {transform: 'none'}],
    };
    const shown = [...page.querySelectorAll(Object.keys(kinds).join())].filter(part => part.getBoundingClientRect().top < window.innerHeight);
    shown.forEach((part, i) => part.animate(kinds[Object.keys(kinds).find(kind => part.matches(kind))],
        {duration: 460, easing: SOFT, delay: 70 + Math.min(i, 10) * 28, fill: 'backwards'}));
}

/** The menu: the mark slides to the tab you picked, stretches a little on its way, and the icon answers. */
export function pick(nav, link, at) {
    const from = Number(nav.dataset.at); // start.js said where it began
    nav.dataset.at = at;
    nav.style.setProperty('--at', at);
    nav.style.setProperty('--column', at + (at > 1)); // the Add button sits in the middle
    if (from !== at && !still.matches) {
        const far = Math.abs(at - from);
        nav.querySelector('.marker').animate([{scale: '1 1'}, {scale: `${1 + far * 0.09} 0.92`, offset: 0.3}, {scale: '1 1'}], {duration: 360, easing: 'ease-out'});
    }
    answer(link);
}

const answering = new Map();

/** The icon in a button does its own little move, once. style.css says which. */
export function answer(button) {
    clearTimeout(answering.get(button));
    if (button.classList.contains('picked')) { // still busy with the last one: start again
        button.classList.remove('picked');
        void button.offsetWidth;
    }
    button.classList.add('picked');
    answering.set(button, setTimeout(() => button.classList.remove('picked'), 700));
}

/** The next number comes up: its word, the sentence below it and its dot come with it. */
export function nextNumber(box) {
    if (still.matches) return;
    box.querySelectorAll('.figure em, .figure .says').forEach(part => part.animate([{opacity: 0, transform: 'translateY(0.35rem)'}, {opacity: 1, transform: 'none'}], {duration: 240, easing: SOFT}));
    box.querySelector('.dots .on')?.animate([{transform: 'scale(0.4)'}, {transform: 'scale(1.35)', offset: 0.5}, {transform: 'none'}], {duration: 300, easing: 'ease-out'});
}

/** Remembers how the switches stood. The one you tapped slides over, and rows glide to their new place. */
export function watchSwitches(box) {
    const rows = () => [...box.querySelectorAll('[role=switch]')];
    const before = new Map(rows().map(row => [row.dataset.category, {on: row.ariaChecked, top: row.offsetTop}]));
    return () => {
        if (still.matches) return;
        for (const row of rows()) {
            const was = before.get(row.dataset.category);
            if (!was) continue;
            if (was.top !== row.offsetTop) row.animate([{transform: `translateY(${was.top - row.offsetTop}px)`}, {transform: 'none'}], {duration: 340, easing: SOFT, delay: 140, fill: 'backwards'});
            if (was.on === row.ariaChecked) continue;
            const places = ['none', 'translateX(1.15rem)'];
            row.querySelector('.switch').animate((row.ariaChecked === 'true' ? places : places.toReversed()).map(transform => ({transform})),
                {duration: 240, easing: SOFT, pseudoElement: '::after'});
        }
    };
}

/** When a form gets longer or shorter, the drawer glides to its new height. */
export function glideHeight(drawer) {
    let height = 0;
    let moving = null;
    new ResizeObserver(() => height = drawer.offsetHeight).observe(drawer);
    return () => {
        const was = height;
        moving?.cancel();
        const now = drawer.offsetHeight;
        if (still.matches || !drawer.open || !was || Math.abs(was - now) < 2) return;
        moving = drawer.animate([{height: was + 'px'}, {height: now + 'px'}], {duration: 260, easing: SOFT});
    };
}

/** Remembers how full every bar is, and its colour. Call what you get back when the page is drawn again. */
export function watchBars(box) {
    const bars = () => [...box.querySelectorAll('[data-bar]')];
    const look = bar => ({width: bar.style.width, backgroundColor: getComputedStyle(bar).backgroundColor});
    const before = new Map(bars().map(bar => [bar.dataset.bar, look(bar)]));
    return () => {
        if (still.matches) return;
        for (const bar of bars()) {
            const [was, is] = [before.get(bar.dataset.bar), look(bar)];
            if (!was) continue;
            if (was.width !== is.width) bar.animate([{width: was.width}, {width: is.width}], {duration: 500, easing: SOFT, delay: 100, fill: 'backwards'});
            if (was.backgroundColor !== is.backgroundColor) bar.animate([{backgroundColor: was.backgroundColor}, {backgroundColor: is.backgroundColor}], {duration: 260, easing: 'ease-out'});
        }
    };
}

/** New words in the same place. */
export function changeText(box, text) {
    if (box.textContent === text) return;
    box.textContent = text;
    if (!still.matches) box.animate([{opacity: 0.3}, {opacity: 1}], {duration: 160});
}

/** The same for something with more in it than words. */
export function changeInside(box, content) {
    if (box.lastContent === content) return;
    box.lastContent = box.innerHTML = content;
    if (!still.matches) box.animate([{opacity: 0.3}, {opacity: 1}], {duration: 160});
}

/** No. The form shakes its head, once. */
export function shake(box) {
    buzz('no');
    if (!still.matches) box.animate([0, -5, 4, -2, 0].map(x => ({transform: `translateX(${x}px)`})), {duration: 260, easing: 'ease-out'});
}

// ---------- The ruler and the bars ----------
//
// Drag your finger along them, or move the mouse over them. On the ruler the marks come up to meet
// you, and it says what happened on that day or what is still to come. A bar gets a small card that
// says more about it, and that stays until you tap somewhere else. charts.js puts those words on
// every mark, as data-say, and in every bar, as a template.

const REACH = 5;           // how far around your finger the marks come up
const STAY = 4000;         // how long the words of the ruler stay after you let go: long enough to tap them
const card = Object.assign(document.createElement('div'), {className: 'about-bar', ariaHidden: 'true'});
let held = null;           // the chart your finger is on
let speaking = null;       // the chart that says something, also after you let go
let at = -1;               // the mark or the bar it is about
let resting = null;

/** The mark or the bar that is the closest to your finger answers. */
function follow(chart, x) {
    clearTimeout(resting);
    const isRuler = chart.matches('.ruler'), isNew = speaking !== chart, box = chart.getBoundingClientRect();
    const marks = [...chart.querySelectorAll(isRuler ? '.ticks i' : ':scope > span')];
    const middles = marks.map(mark => mark.getBoundingClientRect()).map(({left, width}) => left + width / 2 - box.left);
    const nearest = middles.reduce((best, middle, i) => Math.abs(middle - x + box.left) < Math.abs(middles[best] - x + box.left) ? i : best, 0);
    if (nearest === at && !isNew) return;
    if (isNew) letGo();
    speaking = chart;
    at = nearest;
    chart.classList.add('held');
    const place = words => Math.max(0, Math.min(box.width - words.offsetWidth, middles[at] - words.offsetWidth / 2)) + 'px';
    if (isRuler) {
        marks.forEach((mark, i) => mark.style.setProperty('--near', Math.exp(-((i - at) ** 2) / REACH).toFixed(3)));
        const words = chart.querySelector('.readout');
        words.textContent = marks[at].dataset.say;
        words.dataset.date = marks[at].dataset.date; // a tap on the words opens that day
        words.style.left = place(words);
    } else {
        const was = card.style.left;
        marks.forEach((bar, i) => bar.classList.toggle('at', i === at));
        card.innerHTML = marks[at].querySelector('template').innerHTML;
        if (isNew) chart.append(card);
        // Right above the chart, but never so high that a part of it is cut off.
        const highest = Math.max(4, ...['.block', '.drawer-body'].map(around => chart.closest(around)?.getBoundingClientRect().top + 4 || 0));
        card.style.top = Math.max(highest - box.top, -card.offsetHeight - 6) + 'px';
        card.style.left = place(card);
        if (!still.matches) card.animate(isNew ? [{opacity: 0, transform: 'translateY(0.35rem)'}, {opacity: 1, transform: 'none'}] : [{left: was}, {left: card.style.left}], {duration: isNew ? 180 : 120, easing: SOFT});
    }
    if (held) buzz('tick');
}

/** Everything as it was. */
function letGo() {
    clearTimeout(resting);
    speaking?.classList.remove('held');
    speaking?.querySelector('.at')?.classList.remove('at');
    speaking?.querySelectorAll('.ticks i').forEach(mark => mark.style.removeProperty('--near'));
    card.remove();
    speaking = null;
    at = -1;
}

export function listenToCharts() {
    const chartOf = event => event.target.closest?.('.readout') ? null : event.target.closest?.('.ruler, .stairs .bars') ?? null;
    let from = 0, waiting = null; // where your finger came down, and as long as we don't know yet whether you are scrolling
    const answerAt = x => {
        clearTimeout(waiting);
        waiting = null;
        follow(held, x);
    };
    document.addEventListener('pointerdown', event => {
        held = chartOf(event);
        if (held !== speaking && !event.target.closest?.('.readout')) letGo();
        if (!held) return;
        from = event.clientX;
        if (event.pointerType === 'mouse') answerAt(from);
        else waiting = setTimeout(answerAt, HOLD, from);
    });
    document.addEventListener('pointermove', event => {
        if (held) {
            if (!waiting || Math.abs(event.clientX - from) > 8) answerAt(event.clientX);
        } else if (event.pointerType === 'mouse' && chartOf(event)) follow(chartOf(event), event.clientX);
    });
    document.addEventListener('pointerout', event => {
        if (event.pointerType === 'mouse' && !held && speaking && chartOf(event) === speaking && !speaking.contains(event.relatedTarget)) letGo();
    });
    document.addEventListener('pointerup', () => {
        if (!held) return;
        if (waiting) answerAt(from); // a short tap
        if (held.matches('.ruler')) resting = setTimeout(letGo, STAY);
        held = null;
    });
    document.addEventListener('pointercancel', () => { // you were scrolling
        if (held && !waiting) letGo();
        clearTimeout(waiting);
        held = waiting = null;
    });
}
