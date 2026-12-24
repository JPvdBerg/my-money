// html`<b>${name}</b>` makes a piece of page. Everything you put in with ${} is made safe
// first, so a shop called "<script>" stays a name and never becomes code.

class Html {
    constructor(text) {
        this.text = text;
    }
    toString() {
        return this.text;
    }
}

const SAFE = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};

function write(value) {
    if (value === null || value === undefined || value === false || value === true) return '';
    if (value instanceof Html) return value.text;
    if (Array.isArray(value)) return value.map(write).join('');
    return String(value).replace(/[&<>"']/g, character => SAFE[character]);
}

export function html(strings, ...values) {
    return new Html(strings.reduce((text, string, i) => text + write(values[i - 1]) + string));
}

/** The address of a page on the web, or null. Nothing else, because an address can also be a piece of code. */
export function webPage(text) {
    try {
        const url = new URL(/^https?:/i.test(text) ? text : 'https://' + text);
        return url.hostname.includes('.') ? url : null;
    } catch {
        return null;
    }
}

/** An icon: only the lines, style.css gives them their colour. */
export const icon = path => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;

/** The V with a bite out of it. Its shape is also in index.html and in icons/icon.svg. */
export const logo = html`<svg class="logo" viewBox="0 0 958 827" aria-hidden="true"><path d="M0 0H272L436 283 300 518Z"/><path d="M686 0H958L479 827 331 572 427 408A81 81 0 0 0 559 320 80 80 0 0 0 590 164Z"/></svg>`;

export const ICONS = {
    back: 'M19 12H5.5M11.5 5.5 5 12l6.5 6.5',
    earlier: 'M14.5 5.5 8 12l6.5 6.5',
    later: 'M9.5 5.5 16 12l-6.5 6.5',
    tick: 'M5 12.5 10 17l9-10',
    plus: 'M12 5.5v13M5.5 12h13',
    info: 'M12 11.2v5M12 7.7v.1M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z',
    warning: 'M12 9.8v4M12 16.7v.1M12 4 3.2 19.5h17.6z',
    becomes: 'M5 12h13.5M13 6.5l5.5 5.5-5.5 5.5',
    download: 'M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14',
    leave: 'M10 4.5H5v15h5M14 8l4 4-4 4M17.5 12H9.5',
};
