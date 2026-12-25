# Vasbyt

A small app that says what you have left until payday, and what that is per day. You add what you
spend as it happens. You can begin by typing what is on your account. When you import a statement
from FNB, the bank's version takes over. On Android you can share the file with the app straight away.

One trip to the shop, and more than one kind of thing in the bag? Split the payment, and every category
gets its part. Want to know what goes to hair products, without a second budget next to your groceries?
Put it inside that one, with a limit of its own if you like.

Have a credit card? Say what you owe and what your limit is. Every repayment slices it down, and your
plan says when it is paid off. What you pay off is one amount with the minimum in it: say
R5 000 and that is what goes off, and a tap shows how much of it FNB asks and on which day.
Bought something with it? Then it counts in its budget at once, and the money for it is kept aside.

Saving for more than one thing? Every savings account has its own balance, goal and interest: the rate,
higher rates for more money, and the day your bank adds it.
Move money between them, pay from them, and see what you will have on any day: tap the big number
for what it becomes, or press a bar to see what that is made of. Make a list of what you will buy from
each, with a price, a description and a link to the shop, and tick off what you bought.

**Every month** finds what goes off by itself, such as a subscription you stopped noticing: what it costs a
year, whether it went up, and whether your plan has the money for it. One tap makes it a bill.

**Next to last time** holds what you spent since payday against the same day of the payday before, once
there is enough to compare.

**All together** adds it all up: your bank account and savings, minus what you owe on your card. Now,
and at every payday to come if you stick to your plan. A test does everything the plan says and checks
that you then really have what it promised.

Don't know yet when you are paid in six months? The app estimates it from the paydays you do know, and
says so. Plan for it anyway: when you set the real day, your plan moves along.

It runs in the browser, on your phone and your PC. Plain HTML, CSS and JavaScript: no framework,
no build step, and no chart library.

**The code is public. Your money is not.** It lives in a Firebase database where everyone has a folder
of their own, or only in your browser if you have not connected one. Whoever owns the Firebase
project can see everything in it, so tell the people you share the app with.

## Run it on your computer

You need [Node](https://nodejs.org) 22 or newer.

```
npm start        opens the app on http://localhost:8090
npm test         checks the sums, the colours and what the app says
npm run stamp    run this after every change, before you publish
```

## Put it on the internet

1. Push this folder to GitHub. In the repository: **Settings > Pages > Deploy from a branch**, `main`.
2. Open the address on your phone and choose **Add to Home screen**.

## The same numbers on your phone and PC

1. In the [Firebase console](https://console.firebase.google.com), make a project. The free plan is enough.
2. **Authentication**: switch on Google. Under **Settings > Authorised domains**, add your
   `github.io` address, without `https://` and without the folder.
3. **Firestore**: create a database in production mode.
4. Under **Rules**, paste `firestore.rules`. It lets anyone with a Google account in, each in a folder
   of their own. The file says how to keep it to yourself.
5. **Project settings > Your apps**: add a web app, and copy its `firebaseConfig` into
   `js/firebase-config.js`. It is not a secret. The rules decide who gets in.
6. **Before you publish that:** if you already used the app, open **Settings > Save a backup**. Once the
   config is filled in, the app reads from Firebase and no longer from this browser.
7. Run `npm run stamp`, publish, and sign in on your PC. Choose **Put a backup back**. Then sign in on
   your phone.
8. Test it. Sign in with a *different* Google account: it must start empty.

With Firebase filled in, `npm start` also asks you to sign in. That only works on your own computer if
you add `localhost` to the authorised domains too.

## How it works

```
your data (docs)  ->  makeBook()  ->  a page  ->  the screen
       ^                                             |
       └──────────  a list of changes  <─────────────┘   you press something
```

There is no other way for a number to reach the screen. That is why one payment changes your
balance, its budget, the warnings and your savings at the same time. Only what you or the bank said is
saved. Everything else is worked out again each time, so it can't disagree with itself.

**Undo** is the same list of changes, the other way around.

## The files

| File | What it does |
|---|---|
| `index.html` | The frame: menu, an empty page, an empty drawer. Also says which code may run |
| `css/style.css` | How it looks. The rules and the colours are at the top |
| `js/app.js` | Ties everything together: draws pages, opens the drawer, saves, goes back |
| **The sums** | |
| `js/money.js` | Amounts, in whole cents. Reading and writing them |
| `js/dates.js` | Days and months, as text like `2026-06-12` |
| `js/book.js` | Turns the saved documents into one "book": payments, paydays, budgets, savings |
| `js/paydays.js` | When you are likely to be paid, for the months you did not fill in |
| `js/plan.js` | Budgets, income and savings: as usual, just this time, or from a payday on |
| `js/rules.js` | Which words put a payment in which category |
| `js/engine.js` | What is left, bills, budgets, the daily plan, looking back |
| `js/card.js` | Your credit card: what each statement asks, the interest, and when it is paid off |
| `js/savings.js` | Your savings: what is in each, the interest, and what you will have later |
| `js/together.js` | Your bank account, savings and card as one, now and at every payday |
| `js/regular.js` | What goes off every month: finds subscriptions and the like in your payments |
| `js/warnings.js` | When you spend too much or too fast |
| `js/bank.js` | Reads FNB's CSV or zip, and replaces what you typed with the bank's version |
| `js/changes.js` | Everything that can change your data, as lists of changes |
| **The screen** | |
| `js/html.js` | Makes safe HTML, so a name can never become code |
| `js/blocks.js` | The building blocks: every page and every drawer is made of these |
| `js/pages.js` | The pages |
| `js/savings-screens.js` | The pages and drawers about your savings |
| `js/drawers.js` | What slides in when you add or edit something |
| `js/effects.js` | What a change would do, shown before you save it |
| `js/forms.js` | What happens when you save a form or press a button |
| `js/charts.js` | The ruler, the bars and the two lines of a pace |
| `js/voice.js` | What the app says, and when it keeps quiet |
| `js/faces.js` | The small picture and the colour of every category |
| `js/feel.js` | How it moves and buzzes, what you press, and the ruler you can drag along |
| `js/theme.js` | Light or dark |
| `js/start.js` | The right empty page before your numbers are there |
| **Keeping it** | |
| `js/store.js` | Keeps your data in this browser, and the copy that the app opens with |
| `js/cloud.js` | Keeps it in Firestore, the same on every device |
| `js/firebase-config.js` | Which Firebase project to use. Empty: this browser only |
| `firestore.rules` | Who may read and write: only you |
| `sw.js`, `stamp.mjs` | Open at once and without a signal, and know when there is a new version |
| `manifest.webmanifest`, `icons/` | Make it an app on your phone's home screen |
| `serve.mjs` | Shows the app on your own computer |
| `test/` | The tests. All the money in there is made up |

A good order to read them: `money.js`, `dates.js`, `book.js`, `engine.js`, `pages.js`, `app.js`.

## How it is designed

- **One number, one picture, a few rows.** Every page starts with the answer. A list shows the
  first few rows, and the rest opens with a tap.
- **The number you tap is the big number on the page it opens.** A test follows the rows
  to check it.
- **A tap shows, a button edits.** Rows, bars and figures go further in: overview, category, payment. Never deeper.
- **Nothing floats.** Everything stands in a white block with its heading inside it, on every page and
  in every drawer. A test looks for words outside a block.
- **You can see what you can press.** A button has a filled shape, an outline is something to choose or
  fill in, and a row with an arrow goes further. Words alone are never a button. A test checks that too.
- **You see what it does before you save.** Next to the button it says what changes, from what to what.
- **Easy to read.** Text has a contrast of at least 7 to 1, in light and dark. A test checks it.
- **Small when you do it daily, bigger when it is rare.** Adding a payment gets two words. Payday
  gets a new ruler.
- **Honest.** It does not call a day "without spending" unless your statement covers it, and bad
  news is always plain.

Ideas came from [common regions](https://www.nngroup.com/articles/common-region/),
[buttons that look like buttons](https://www.nngroup.com/articles/flat-ui-less-attention-cause-uncertainty/),
[progressive disclosure](https://www.nngroup.com/articles/progressive-disclosure/),
[Family Values](https://benji.org/family-values),
[Invisible Details of Interaction Design](https://rauno.me/craft/interaction-design),
[You Don't Need Animations](https://emilkowal.ski/ui/you-dont-need-animations) and
[Monzo's writing principles](https://monzo.com/tone-of-voice/).
