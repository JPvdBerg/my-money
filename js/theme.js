// Light or dark. This small file runs before the page is drawn, otherwise a dark app would
// flash white every time you open it. That is also why it is a plain script and not a module.
//
// The choice belongs to this device and not to your data: dark on your phone at night does not
// have to mean dark on your PC.

const theme = {
    choice: () => localStorage.getItem('my-money:theme') ?? 'auto', // 'auto', 'light' or 'dark'
    choose(choice) {
        localStorage.setItem('my-money:theme', choice);
        const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (document.startViewTransition && !calm) document.startViewTransition(theme.apply); // fades over
        else theme.apply();
    },
    apply() {
        const dark = theme.choice() === 'dark' || (theme.choice() === 'auto' && theme.device.matches);
        document.documentElement.dataset.theme = dark ? 'dark' : 'light'; // style.css does the rest
        document.querySelector('meta[name=theme-color]').content = dark ? '#1a1c1f' : '#ffffff'; // the bar around the app, like the bar on top of a page
    },
    device: matchMedia('(prefers-color-scheme: dark)'),
};
theme.apply();
theme.device.addEventListener('change', theme.apply); // your phone switches in the evening
window.theme = theme;
