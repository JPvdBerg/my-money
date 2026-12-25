// Runs while the page is still being read, so before you see anything. It gives the empty page the shape
// of the one you are opening: the right tab, or on a page further in the bar with its name. Then
// nothing jumps when your numbers come in. app.js does the same again, with all that it knows.
//
// That is why this is a plain script, like theme.js. It knows no more than the address.

function takeShape() {
    const nav = document.querySelector('.shell nav'), tabs = [...nav.querySelectorAll('a')];
    const page = location.hash.match(/^#\/(\w+)/)?.[1] ?? 'home';
    const own = tabs.findIndex(tab => tab.dataset.page === page); // -1 on a page further in
    const at = Math.max(own, tabs.findIndex(tab => tab.dataset.page === history.state?.tab && own < 0), 0);
    document.body.dataset.page = page;
    document.body.classList.toggle('further', own < 0);
    document.querySelector('.brand .where').textContent = own > 0 ? tabs[own].textContent : '';
    nav.querySelector('[aria-current]')?.removeAttribute('aria-current');
    tabs[at].setAttribute('aria-current', 'page');
    nav.dataset.at = at;
    nav.style.setProperty('--at', at);
    nav.style.setProperty('--column', at + (at > 1)); // the Add button sits in the middle
}
takeShape();
window.takeShape = takeShape;

// Nothing of yours on this device? Then you probably still have to sign in, so begin with the name.
const copy = localStorage.getItem('my-money:copy') ?? localStorage.getItem('my-money:docs');
if (!copy) document.body.classList.add('signed-out');
// Update is for people with a statement. Only what comes from the bank has a balance.
document.querySelector('.tool[data-open=import]').hidden = !/"balance":-?\d/.test(copy);

// From now on the mark in the menu slides. The first time it is simply there.
requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector('.shell nav').classList.add('ready')));
