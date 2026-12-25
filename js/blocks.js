// The building blocks. Every page and every drawer is made of these few pieces, so they all look
// and work the same. Change one here and it changes everywhere. style.css says how they look.
//
//   heading, strip      the bar on top: where you are, and the button that belongs to it
//   top, block          a white box. The first has the number, the others have a title and rows
//   headline(s)         the big number of a page. A tap can show the next way to look at it
//   goRow, openRow      a whole row you can tap. The arrow says there is more behind it
//   outRow              the same, for a page that is not of this app
//   foldRow, fold       a row, or the rest of a list, that opens right where it is
//   field               something to fill in: its name, what you have to know about it, the box
//   choose, switcher    something to choose: chips, or two or three side by side
//   notice              a sentence on its own: something to know, or something that is wrong
//   edit, add, pill     a small button next to a title
//   press               a button that does something right away
//   title, actions      the bar on top of a drawer, and at the bottom: what saving does, and the buttons
//
// Nothing lies loose: a word is always in one of these. test/files.test.js checks that.

import {html, icon, ICONS} from './html.js';

const FIRST = 5; // how many rows of a long list you see at first

// ---------- The bar on top ----------

/** Of every page further in: the way back, what it is, and a button to change it. */
export const heading = ({back}, title, button = '') => html`<header class="heading">${back && html`<a class="round back" href="${back.href}" data-back aria-label="Back to ${back.title}">${icon(ICONS.back)}</a>`}
    <h1>${title}</h1>${button}</header>`;

/** The upper part of the block below it, on Home and Savings. The days between two paydays are one too. */
export const strip = (content, button = '') => html`<div class="strip">${content}${button}</div>`;

// ---------- White boxes ----------

/**
 * The answer of the page: a number, its sentence, a picture and the main button.
 * @param face of what the page is about, the same as on the row that brought you here. See faces.js
 */
export const top = (content, face = '') => html`<section class="block top">${face}${content}</section>`;

/**
 * Everything else. An empty one is not shown.
 * @param side  what goes on the right of the title: a button, or a few words
 * @param intro one sentence under the title
 */
export const block = (content, title = '', side = '', intro = '') => html`<section class="block">${title && html`<h2>${title}${typeof side === 'string' ? side && html`<span class="side">${side}</span>` : side}</h2>`}${intro && html`<p class="intro">${intro}</p>`}${content}</section>`;

/** The big number, with one word that says what it is. style.css puts that above it. */
export const headline = (text, word = '', kind = '', extra = '') => html`<p class="figure" ${extra}><span>${text}</span>${word && html` <em class="${kind}">${word}</em>`}</p>`;

/**
 * The big number when there are more ways to look at it: one button, and a tap shows the next one. The dots
 * say how many there are. Their sentences lie on top of each other, so nothing moves when one is longer.
 * @param all  a list of {count, text, word, kind, note}. count is the number in cents, and text how it is written
 * @param view how many times you tapped
 * @param part what it is about. As long as that is the same, the app says how much the number changed
 */
export function headlines(all, view, part) {
    const at = view % all.length, {count, text, word, kind = '', note} = all[at];
    const counts = html`data-count="${count}" data-part="${part} ${at}"`;
    const inside = html`<span>${text}</span> <em class="${kind}">${word}</em><span class="says">${all.map((one, i) => html`<span ${i !== at && html`aria-hidden="true"`}>${one.note}</span>`)}</span>`;
    return all.length === 1 ? html`<p class="figure" ${counts}>${inside}</p>`
        : html`<button type="button" class="figure" data-view ${counts} aria-label="${text} ${word}, ${note}. Show the next number">${inside}
            <span class="dots" aria-hidden="true">${all.map((_, i) => html`<i class="${i === at ? 'on' : ''}"></i>`)}</span></button>`;
}

/**
 * One bar under it: how much is gone, or how far you are.
 * @param ends what is on the left and on the right of it, each a word and an amount
 */
export const gauge = (percent, name, ends = [], over = false) => html`<div class="gauge"><span class="meter ${over ? 'is-over' : ''}"><span data-bar="${name}" style="width:${Math.min(100, Math.max(0, percent)).toFixed(2)}%"></span></span>
    ${ends.length > 0 && html`<p class="ends">${ends.map(([word, amount]) => html`<span>${word} <strong>${amount}</strong></span>`)}</p>`}</div>`;

/** The one sentence under it. A single one is a caption, so it has no full stop. */
export const lead = text => text && html`<p class="lead">${typeof text === 'string' ? text.replace(/^([^.]*)\.$/, '$1') : text}</p>`;

/** A sentence that stands on its own gets a box and an icon. */
export const notice = (text, over = false, button = '') => text && html`<div class="notice ${over ? 'over' : ''}">${icon(over ? ICONS.warning : ICONS.info)}<span>${text}</span>${button}</div>`;

/** What a list says when there is nothing in it. */
export const nothing = text => html`<p class="nothing">${text}</p>`;

// ---------- Rows ----------

export const inRow = (name, note, amount) => html`<span class="line-main"><span class="line-name">${name}</span>${note && html`<span class="line-note">${note}</span>`}</span>
    ${amount !== '' && html`<span class="line-amount">${amount}</span>`}`;

/** A row that takes you to another page. The arrow comes from style.css. before: the face of what it is about, see faces.js */
export const goRow = (href, name, note = '', amount = '', before = '') => html`<a class="line" href="${href}">${before}${inRow(name, note, amount)}</a>`;

/** A row that opens a page of somebody else, next to this app. They don't get to know where you came from. */
export const outRow = (url, name, note = '') => html`<a class="line" href="${url}" target="_blank" rel="noopener noreferrer">${inRow(name, note, '')}</a>`;

/** A row that opens a drawer. */
export const openRow = (open, name, note = '', amount = '', before = '') => html`<button type="button" class="line go" ${open}>${before}${inRow(name, note, amount)}</button>`;

/** A row that does something right away. Its icon says what. */
export const doRow = (action, name, amount, path) => html`<button type="button" class="line" data-do="${action}">${inRow(name, '', amount)}${icon(path)}</button>`;

/** A row that only tells you something. */
export const plainRow = (name, amount, kind = '') => html`<div class="line ${kind}">${inRow(name, '', amount)}</div>`;

/** A row that opens right where it is. */
export const foldRow = (name, amount, content, before = '', kind = '', note = '') => html`<details class="part ${kind}"><summary class="line">${before}${inRow(name, note, amount)}</summary>${content}</details>`;

/** The rest of a list, behind a button that stays at the end of it. */
export const rest = (text, rows) => html`<details class="rest"><summary><span class="closed">${text}</span><span class="opened">Show less</span></summary>${rows}</details>`;

/** Shows the first few, and the rest after a tap. One more is not worth a button. */
export const fold = (items, count = FIRST, more = 'more') => items.length <= count + 1 ? items
    : html`${items.slice(0, count)}${rest(`Show ${items.length - count} ${more}`, items.slice(count))}`;

/** An amount with a word that says what it is, or only the word. */
export const small = text => html`<small>${text}</small>`;
export const withWord = (amount, word, kind = '') => html`<span class="${kind}">${amount}</span> ${small(word)}`;

// ---------- Buttons ----------

/** Small, on the right of a title or a sentence. what: more about it, for who can't see the page. */
export const pill = (open, text, what = '', kind = 'quiet') => html`<button type="button" class="small ${kind}" ${open} ${what && html`aria-label="${what}"`}>${text}</button>`;
export const edit = (open, what) => pill(open, 'Edit', 'Edit ' + what);
export const add = (open, what) => pill(open, html`${icon(ICONS.plus)}Add`, 'Add ' + what);

/** The main button of a block. */
export const buttons = content => html`<div class="buttons">${content}</div>`;

// ---------- To fill in ----------

/** @param input the box itself. @param hint what you have to know before you fill it in, as short as it can be */
export const field = (name, input, hint = '', kind = '') => html`<label class="field ${kind}"><span>${name}</span>${hint && html`<span class="hint">${hint}</span>`}${input}</label>`;

/** An amount of money, or another number with a comma in it. extra: attributes such as required. */
export const amountInput = (name, value, extra = '') => html`<input type="text" inputmode="decimal" name="${name}" value="${value}" placeholder="0" autocomplete="off" ${extra}>`;

/** A block with boxes to fill in. Only if there are several does it need a title. */
export const fields = (content, kind = '', title = '', intro = '') => html`<div class="block fields ${kind}">${title && html`<h2>${title}</h2>`}${intro && html`<p class="intro">${intro}</p>`}${content}</div>`;

export const textInput = (name, value, extra = '') => html`<input type="text" name="${name}" value="${value}" autocomplete="off" ${extra}>`;
export const dateInput = (name, value, extra = '') => html`<input type="date" name="${name}" value="${value ?? ''}" ${extra}>`;
export const hidden = values => Object.entries(values).map(([name, value]) => value != null && html`<input type="hidden" name="${name}" value="${value}">`);

export const radio = (name, value, label, checked) => html`<label class="chip"><input type="radio" name="${name}" value="${value}" ${checked && html`checked`}><span>${label}</span></label>`;

/** Something to choose, with its question above it. A question that is clear without words is only read out. */
export const choose = (question, chips, {quiet = false, more = '', kind = '', off = false} = {}) => html`<fieldset class="${kind}" ${off && html`hidden`}><legend class="${quiet ? 'hidden' : ''}">${question}</legend><div class="chips">${chips}</div>${more}</fieldset>`;

/** Two or three that exclude each other, side by side. */
export const switcher = (question, name, options, chosen, kind = '', off = false) => html`<fieldset class="switcher ${kind}" ${off && html`hidden`}><legend class="hidden">${question}</legend>${options.map(([value, label]) =>
    html`<label><input type="radio" name="${name}" value="${value}" ${value === chosen && html`checked`}><span>${label}</span></label>`)}</fieldset>`;

// ---------- Drawers ----------

/** The name of the drawer, and in small what it is about. */
export const title = (text, about = '') => html`<h1 id="sheet-title">${text}${about && html` <small>${about}</small>`}</h1>`;

export const save = (text = 'Save') => html`<button type="submit">${text}</button>`;
/** A button that does something right away. Red if it takes something away. */
export const press = (action, text, data = '', kind = 'quiet') => html`<button type="button" class="${kind}" data-do="${action}" ${data}>${text}</button>`;

/** Rows that add up, with the outcome in the last one. */
export const sums = (rows, name = '') => html`<section class="block working">${name && html`<h2>${name}</h2>`}${rows}</section>`;

/** What saving would do. app.js fills it in while you type, see effects.js. */
const effect = html`<div class="effect" data-effect aria-live="polite" hidden></div>`;

/** Always in sight at the bottom of a drawer, however long it is. */
export const actions = content => html`<div class="actions">${effect}${content}</div>`;
