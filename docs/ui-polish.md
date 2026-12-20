# UI polish

Dec 20, 2026 · **Status: the first round (PR #42) is live on chintaless.com, and V42 ran there: both shops moved to mint. Not yet tried on a real phone or with sellers.** Add later changes to this document's change log.

A polish of Today, Orders, an order and Products, run with the [unslop](https://github.com/heydamir/unslop) skill by Damir Sokolovsky (CC BY 4.0). Its audit found a screen that was already designed: no gradients, glows, emoji or looping motion, one icon set, real Bangla copy. So this was a polish, not a redesign: the palette, the font, the layout and every section stay.

## Direction

| | |
|---|---|
| Product | An order and stock book for Bangladeshi online sellers who take orders by phone and chat and ship by courier with cash on delivery |
| Character | Steady, plain-spoken, exact like a ledger |
| World | The khata and the courier counter: the ledger green and marigold already in `styles.css` |
| Moments | The order path (অর্ডারের পথ) on Today, and the money figures set large |
| Signature | The marigold rule down the left edge of the dark ledger panel, like a khata's margin line, once per screen |

## Rules this sets

- **One dark ledger panel per screen**, for the screen's moment: the order path on Today, the progress of an order. Search bars are not moments, so lists use the soft mint search panel by default.
- **Size carries the hierarchy, not weight.** Headings, buttons, names and emphasis in a row are 600, and so are `<strong>` and `<b>` (`styles.css`). 700 is for figures set at `text-title` or larger: the order path counts, the money and counts in a page's summary, an order's total, the COD due, a price, and a staff login shown once. The logo stays 700.
- **One type scale** (`styles.css`): `text-meta` 13, `text-body` 15, `text-lead` 17, `text-heading` 19, `text-title` 22, `text-display` 28, `text-display-lg` 32, and `text-figure` 38 for the ledger counts from 768 px (phones take 28 or 32, as each panel did before). A new step goes in `styles.css` and in `cn`'s list in `lib/utils.ts`: tailwind-merge otherwise reads `text-meta` as a colour and drops it when `text-foreground` follows. Tailwind's `text-sm` (14) stays for notes and `text-base` (16) for inputs, which phones would zoom in on below 16. Don't type sizes like `text-[15px]`: the sign-in page's 44 px headline is the one left.
- **Accent where it means something.** A row's ordinary number is plain text; only the low stock number gets warning ink, with a warning sign so it doesn't rest on colour alone.
- **Floating things** (popovers, menus, search suggestions) use `shadow-float`, neutral. Hovers use the `primary-hover`, `ledger-hover` and `mint-hover` tokens, not hex.
- **Dates on screen are in the screen's language.** Every date input is a `DateField`: it shows `useFormat().date` over an invisible native date input, which still opens the browser's own picker and is what the keyboard and screen readers reach.
- **Numbers.** Hind Siliguri has no tabular figures (`tabular-nums` changes nothing: ৮ is wider than ১), so columns of amounts stay right-aligned.

## As built

**Search look.** `MINT` is the default for new businesses (`BusinessSettings.defaults`, and the column default in V42). V42 also moves every business that never touched the setting to mint. One that picked the ledger look keeps it: `changeSearchTheme` writes an audit entry only when the look really changes, so a business on `LEDGER` with any `searchTheme` entry chose it. The migration lets go of `FORCE ROW LEVEL SECURITY` on `business_settings` and `audit_logs` for its own transaction so the owner role sees every row, and puts it back before committing. Tried by hand on the embedded database: two untouched shops moved to mint, a shop that picked the ledger look kept it, a shop that went back to mint stayed mint, and both tables were forced again afterwards.

**Today.** Needs attention takes a third of the row and the business figures two thirds, each card as tall as its content: the attention card used to stretch to the chart's height and stand mostly empty. A day without sales keeps a 2 px mark on the chart's baseline, so one day of sales no longer reads as a broken chart. The day picker is a `DateField`.

**Orders.** The date range in the search panel uses `DateField` (on every list with a date filter, since they share `ListSearch`).

**Products.** The "স্টক কম" (low stock) tag under nearly every row is gone; the low number is in warning ink with a warning sign, and screen readers still hear "স্টক কম". In-stock numbers are plain text instead of green.

**Everywhere.** The type scale and heading weights above; `transition-all` on buttons became named properties; the dashboard's "highest return rate" is now semibold in warning ink rather than bold.

## Second round

**Dates.** The last two browser-drawn date inputs are `DateField`s: the date range on Reports (in its dark panel) and the admin's "plan until" date.

**Weights.** The other 245 `font-bold` outside the first four screens moved to 600: buttons, row names, small amounts in lists, empty-state lines, tabs. 36 stay at 700, all figures at `text-title` or larger (and the logo). `<strong>` in running text, on the activity log, staff and delivery pages, is 600 too.

## Third round

An audit of every screen the first round left out (Customers, a customer, New order, COD, Reports, Damages, Low stock, Plans and payment, Business, Categories, Delivery charges, Team, Activity log, Profile, Notifications, sign-in), at 1440 and 390 px. No gradients, glows, emoji or looping motion; these were the signs left:

- **Sign-in** was titled "আবার স্বাগতম" (Welcome back), a greeting that a first-time visitor saw too. It's "লগ ইন করুন" (Sign in to your shop). The new staff member's first login keeps its welcome, without the "!", and the payment thank-you lost its "!" too.
- **Deleting a customer** was a full-width solid red button, the loudest thing on the page. It's outlined in red now, like deleting a business.
- **Plans and payment.** An unlimited metric drew a full bar, which read as "at the limit"; it has no bar now. The used figures there are `<strong>`, so the second round's 600 rule had made them lighter; they're 700 again, as figures.
- **Team.** The permission table's ticks were typed "✓" and "–"; they're the same lucide `Check` and `Minus` as the plan cards. The phone field's "01XXXXXXXXX" hint is gone, as on every other phone field.
- **Activity log.** Every row had a coloured avatar: marigold for you, the action's colour for others, twenty times a page. Avatars are one quiet mint now; the row's own text already says who.
- **Phones.** The floating "+" for a new order showed on Customers, a customer and Damages, next to each page's own "+" (on Damages it looked like "record a damage"). It shows on Today only.

Not changed: number inputs show the digits typed, usually English ones, since that's what sellers type and `parseTaka` reads either; showing Bangla while someone types English would mix the two in one box. The native dropdowns (delivery charges, activity log, page size) work and appear on 9 screens; restyling them is a job of its own.

## Left for later

- 700 now only sets figures and the logo. It still costs a font file (about 80 KB) on a first visit, and every figure sits at 22 px or more, where 600 would still read as a figure. Dropping 700 is a decision about how the money looks, so try it on a phone first.
- The native `<select>` dropdowns look unlike the app's own pickers (the district picker on New order).
- The README screenshots' product pictures are emoji on gradients, painted by `scripts/screenshots.mjs`. Real shops upload photos, but the README would look more like the real thing with photo-like pictures.

## Change log

- Dec 20, 2026: first version.
- Dec 20, 2026: second round, the last date inputs and the weights outside the first four screens.
- Dec 20, 2026: third round, an audit of the remaining screens and its fixes.
