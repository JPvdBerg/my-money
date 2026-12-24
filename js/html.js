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

/** The name: a V with a bite out of it, and heavy letters that match it. It is also in index.html, and the V in icons/icon.svg. */
export const logo = html`<span class="brand"><svg class="mark" viewBox="0 0 958 1108" aria-hidden="true"><path class="jaw" d="M0 0H272L436 283 300 518Z"/><path class="tooth" d="M686 0H958L479 827 331 572 427 408A81 81 0 0 0 559 320 80 80 0 0 0 590 164Z"/></svg><svg class="letters" viewBox="800 0 3054 1108" aria-hidden="true"><path d="M1176 827L1176 737L1174 737Q1115 841 994 841Q911 841 863 792Q816 742 816 659Q816 485 1030 457L1176 438Q1176 409 1150 391Q1125 373 1081 373Q982 373 871 429L871 269Q919 249 991 235Q1063 222 1115 222Q1265 222 1333 286Q1401 351 1401 501L1401 827ZM1031 626Q1031 651 1046 666Q1062 682 1090 682Q1129 682 1153 653Q1176 624 1176 579L1176 557L1093 568Q1031 578 1031 626ZM1975 631Q1975 731 1899 786Q1823 841 1686 841Q1646 841 1587 833Q1529 825 1492 814L1492 641Q1601 690 1674 690Q1746 690 1746 652Q1746 637 1730 627Q1713 617 1642 593Q1564 568 1528 527Q1492 486 1492 420Q1492 329 1565 275Q1638 222 1770 222Q1847 222 1934 245L1934 410Q1897 394 1854 384Q1811 374 1782 374Q1757 374 1743 382Q1729 390 1729 404Q1729 421 1744 431Q1760 442 1806 456Q1897 483 1936 524Q1975 566 1975 631ZM2720 514Q2720 611 2688 685Q2656 760 2597 801Q2538 841 2464 841Q2407 841 2366 820Q2326 799 2302 766L2300 766L2300 827L2054 827L2054 -47L2300 -47L2300 317L2302 317Q2331 273 2380 247Q2429 222 2489 222Q2601 222 2660 296Q2720 371 2720 514ZM2471 521Q2471 462 2448 432Q2425 402 2383 402Q2345 402 2320 433Q2295 465 2295 515L2295 551Q2295 602 2317 631Q2340 661 2378 661Q2422 661 2447 625Q2471 588 2471 521ZM2905 1104Q2870 1104 2831 1098Q2791 1092 2760 1081L2760 896Q2774 907 2803 916Q2831 925 2857 925Q2925 925 2948 871L2967 825L2720 236L2992 236L3063 521Q3084 601 3086 629L3088 629Q3090 616 3093 600Q3096 585 3182 236L3421 236L3204 844Q3155 983 3082 1044Q3010 1104 2905 1104ZM3854 819Q3838 827 3799 834Q3761 841 3708 841Q3605 841 3547 785Q3489 728 3489 624L3489 407L3396 407L3396 236L3489 236L3489 121L3731 54L3731 236L3854 236L3854 407L3731 407L3731 584Q3731 661 3793 661Q3822 661 3854 649Z"/></svg></span>`;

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
