// The building blocks. Every page and every drawer is made of these few pieces, so they all look
// and work the same. Change one here and it changes everywhere. style.css says how they look.
//
//   heading, strip      the bar on top: where you are, and the button that belongs to it
//   top, block          a white box. The first has the number, the others have a title and rows
//   goRow, openRow      a whole row you can tap. The arrow says there is more behind it
//   foldRow, fold       a row, or the rest of a list, that opens right where it is
//   field               something to fill in: its name, what you have to know about it, the box
//   notice              a sentence on its own: something to know, or something that is wrong
//   edit, add, pill     a small button next to a title
//   actions             the bar at the bottom of a drawer: what saving does, and the buttons
//
// Nothing lies loose: a word is always in one of these. test/files.test.js checks that.

import {html, icon, ICONS} from './html.js';

const FIRST = 5; // how many rows of a long list you see at first

// ---------- The bar on top ----------

/** Of every page further in: the way back, what it is, and a button to change it. */
export const heading = ({back}, title, button = '') => html`<header class="heading">${back && html`<a class="round back" href="${back.href}" data-back aria-label="Back to ${back.title}">${icon(ICONS.back)}</a>`}
    <h1>${title}</h1>${button}</header>`;

/** The upper part of the block below it, on Home and Goal. The days between two paydays are one too. */
export const strip = (content, button = '') => html`<div class="strip">${content}${button}</div>`;

// ---------- White boxes ----------

/** The answer of the page: a number, its sentence, a picture and the main button. */
export const top = content => html`<section class="block top">${content}</section>`;

/**
 * Everything else. An empty one is not shown.
 * @param side  what goes on the right of the title: a button, or a few words
 * @param intro one sentence under the title
 */
export const block = (content, title = '', side = '', intro = '') => html`<section class="block">${title && html`<h2>${title}${typeof side === 'string' ? side && html`<span class="side">${side}</span>` : side}</h2>`}${intro && html`<p class="intro">${intro}</p>`}${content}</section>`;

/** The big number, with one word that says what it is. */
export const headline = (text, word = '', kind = '', extra = '') => html`<p class="figure" ${extra}><span>${text}</span>${word && html` <em class="${kind}">${word}</em>`}</p>`;

/** The one sentence under it. A single one is a caption, so it has no full stop. */
export const lead = text => text && html`<p class="lead">${typeof text === 'string' ? text.replace(/^([^.]*)\.$/, '$1') : text}</p>`;

/** A sentence that stands on its own gets a box and an icon. */
export const notice = (text, over = false, button = '') => text && html`<div class="notice ${over ? 'over' : ''}">${icon(over ? ICONS.warning : ICONS.info)}<span>${text}</span>${button}</div>`;

/** What a list says when there is nothing in it. */
export const nothing = text => html`<p class="nothing">${text}</p>`;

// ---------- Rows ----------

export const inRow = (name, note, amount) => html`<span class="line-main"><span class="line-name">${name}</span>${note && html`<span class="line-note">${note}</span>`}</span>
    ${amount !== '' && html`<span class="line-amount">${amount}</span>`}`;

/** A row that takes you to another page. The arrow comes from style.css. */
export const goRow = (href, name, note = '', amount = '', before = '') => html`<a class="line" href="${href}">${before}${inRow(name, note, amount)}</a>`;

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
export const fold = (items, count = FIRST) => items.length <= count + 1 ? items
    : html`${items.slice(0, count)}${rest(`Show ${items.length - count} more`, items.slice(count))}`;

/** An amount with a word that says what it is, or only the word. */
export const small = text => html`<small>${text}</small>`;
export const withWord = (amount, word, kind = '') => html`<span class="${kind}">${amount}</span> ${small(word)}`;

/** The colour of a part of the bar above, next to its name. */
export const patch = kind => html`<i class="patch ${kind}"></i>`;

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

/** What saving would do. app.js fills it in while you type, see effectOf() in drawers.js. */
const effect = html`<div class="effect" data-effect aria-live="polite" hidden></div>`;

/** Always in sight at the bottom of a drawer, however long it is. */
export const actions = content => html`<div class="actions">${effect}${content}</div>`;
