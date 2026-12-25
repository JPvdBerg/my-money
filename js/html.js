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

/** The name: a V with a bite out of it, and heavy letters that match it. They are drawn in index.html, and the V also in icons/icon.svg. */
export const logo = html`<span class="brand"><svg class="mark" viewBox="0 0 958 1108" aria-hidden="true"><use class="jaw" href="#jaw"/><use href="#tooth"/></svg><svg class="letters" viewBox="800 0 3054 1108" aria-hidden="true"><use href="#letters"/></svg></span>`;

/** The gear of the settings. style.css turns it. */
export const gear = html`<svg class="gear" viewBox="0 0 24 24" aria-hidden="true"><path d="M10.45 5.28L10.58 2.51L13.42 2.51L13.55 5.28L15.66 6.15L17.71 4.28L19.72 6.29L17.85 8.34L18.72 10.45L21.49 10.58L21.49 13.42L18.72 13.55L17.85 15.66L19.72 17.71L17.71 19.72L15.66 17.85L13.55 18.72L13.42 21.49L10.58 21.49L10.45 18.72L8.34 17.85L6.29 19.72L4.28 17.71L6.15 15.66L5.28 13.55L2.51 13.42L2.51 10.58L5.28 10.45L6.15 8.34L4.28 6.29L6.29 4.28L8.34 6.15zM12 8.9a3.1 3.1 0 1 0 0 6.2 3.1 3.1 0 0 0 0-6.2z"/></svg>`;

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
