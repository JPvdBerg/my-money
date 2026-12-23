// How the app feels. What you do every day answers at once and stays small. Only the rare
// moments, like payday, get something more. Everything here explains something: which way you
// went, what became less, or which day is under your finger.
//
// If you asked your phone or computer for less motion, nothing here moves.

const still = matchMedia('(prefers-reduced-motion: reduce)');
const SOFT = 'cubic-bezier(0.32, 0.72, 0, 1)'; // quick at the start, soft at the end

// ---------- Touch ----------

/** Android phones can tap back. An iPhone does not let websites do that, so there it is quiet. */
const BUZZ = {tick: 8, done: 14, big: [14, 70, 24], no: [22, 50, 22]};
export const buzz = kind => navigator.vibrate?.(BUZZ[kind]);

// ---------- Moving ----------

/** A page comes in from the side you are going to: 1 is from the right, -1 from the left. */
export function slideIn(box, direction) {
    if (still.matches || !direction) return;
    box.animate([{opacity: 0, transform: `translateX(${direction * 14}px)`}, {opacity: 1, transform: 'none'}], {duration: 190, easing: SOFT});
}

/** Remembers how full every bar is. Call what you get back when the page is drawn again. */
export function watchBars(box) {
    const bars = () => [...box.querySelectorAll('[data-bar]')];
    const before = new Map(bars().map(bar => [bar.dataset.bar, bar.style.width]));
    return () => {
        if (still.matches) return;
        for (const bar of bars()) {
            const was = before.get(bar.dataset.bar);
            if (was && was !== bar.style.width) bar.animate([{width: was}, {width: bar.style.width}], {duration: 500, easing: SOFT, delay: 100, fill: 'backwards'});
        }
    };
}

/** New words in the same place. */
export function changeText(box, text) {
    if (box.textContent === text) return;
    box.textContent = text;
    if (!still.matches) box.animate([{opacity: 0.3}, {opacity: 1}], {duration: 160});
}

/** No. The form shakes its head, once. */
export function shake(box) {
    buzz('no');
    if (!still.matches) box.animate([0, -5, 4, -2, 0].map(x => ({transform: `translateX(${x}px)`})), {duration: 260, easing: 'ease-out'});
}

// ---------- The ruler ----------
//
// Drag your finger along it, or move the mouse over it. The marks come up to meet you, and it
// says what happened on that day or what is still to come. charts.js puts those words on
// every mark, as data-say.

const REACH = 5;           // how far around your finger the marks come up
const STAY = 4000;         // how long the words stay after you let go: long enough to tap them
let held = null;           // the ruler your finger is on
let at = -1;               // the mark it is on
let resting = null;

function follow(ruler, x) {
    clearTimeout(resting);
    const marks = [...ruler.querySelectorAll('.ticks i')];
    const box = ruler.querySelector('.ticks').getBoundingClientRect();
    const part = Math.min(1, Math.max(0, (x - box.left) / box.width));
    const nearest = Math.round(part * (marks.length - 1));
    if (nearest === at && ruler.classList.contains('held')) return;
    at = nearest;
    ruler.classList.add('held');
    marks.forEach((mark, i) => mark.style.setProperty('--near', Math.exp(-((i - at) ** 2) / REACH).toFixed(3)));
    const words = ruler.querySelector('.readout');
    words.textContent = marks[at].dataset.say;
    words.dataset.date = marks[at].dataset.date; // a tap on the words opens that day
    const room = box.width - words.offsetWidth;
    words.style.left = Math.min(room, Math.max(0, at / (marks.length - 1) * box.width - words.offsetWidth / 2)) + 'px';
    if (held) buzz('tick');
}

function letGo(ruler, after = 0) {
    clearTimeout(resting);
    held = null;
    resting = setTimeout(() => {
        at = -1;
        ruler.classList.remove('held');
        ruler.querySelectorAll('.ticks i').forEach(mark => mark.style.removeProperty('--near'));
    }, after);
}

export function listenToRuler(box) {
    const rulerOf = event => event.target.closest?.('.readout') ? null : event.target.closest?.('.ruler');
    box.addEventListener('pointerdown', event => {
        held = rulerOf(event);
        if (held) follow(held, event.clientX);
    });
    box.addEventListener('pointermove', event => {
        const ruler = held ?? (event.pointerType === 'mouse' && rulerOf(event));
        if (ruler) follow(ruler, event.clientX);
    });
    box.addEventListener('pointerout', event => {
        const ruler = event.target.closest?.('.ruler');
        if (ruler && event.pointerType === 'mouse' && !held && !ruler.contains(event.relatedTarget)) letGo(ruler);
    });
    window.addEventListener('pointerup', () => held && letGo(held, STAY));
    window.addEventListener('pointercancel', () => held && letGo(held)); // you were scrolling
}
