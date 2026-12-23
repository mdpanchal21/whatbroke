# Theme guide

Read this before adding or changing any page. WhatBroke should feel familiar to people who use the AWS console: a dark
navy top bar, white boxes on a light grey page, clear tables, and one orange button.

## Familiar, but never pretending to be AWS

People give WhatBroke access to their AWS account, so they must always know who they are dealing with.

- The top bar always says **WhatBroke**.
- The footer on every page, and the PDF, say that WhatBroke is not affiliated with Amazon Web Services.
- Never use the AWS or Amazon logo, the smile, AWS service icons, the Amazon Ember font, or screenshots of the console.
- Never use names such as "AWS WhatBroke" or "Amazon WhatBroke", or a page that looks like the AWS sign-in page.

## Where the theme lives

| File | What it holds |
|---|---|
| `apps/web/app/globals.css` | Every colour and style. This is the only place with colour codes. |
| `apps/web/components/layout.tsx` | Top bar, public page, breadcrumbs, page header, container |
| `apps/web/components/status.tsx` | Status icons and labels |
| `apps/web/components/theme-button.tsx` | Choosing light or dark, and the button for visitors |
| `apps/web/components/account-menu.tsx` | The menu behind the user's name: settings, theme, log out |
| `apps/api/src/modules/connections/setup-guide.ts` | The PDF. It uses the light colours below. |

## Colours

Use the name, for example `var(--link)`, and never the code. A test fails if this table and `globals.css` differ, or if
text would be hard to read.

| Name | Light | Dark | Use it for |
|---|---|---|---|
| `--bg` | `#f2f3f3` | `#0f1b2a` | Page background |
| `--panel` | `#ffffff` | `#192534` | Boxes, inputs, buttons |
| `--text` | `#16191f` | `#e4e9ee` | Normal text |
| `--muted` | `#545b64` | `#9fb0c0` | Less important text, table headings |
| `--line` | `#d5dbdb` | `#33424f` | Borders of boxes and rows |
| `--field-line` | `#7d8998` | `#7f8f9f` | Borders of inputs |
| `--link` | `#0a5fb0` | `#75b8f5` | Links, normal buttons, focus outline |
| `--accent` | `#ff9900` | `#ff9900` | The one main button |
| `--accent-hover` | `#ffb03b` | `#ffb03b` | The main button under the mouse |
| `--on-accent` | `#16191f` | `#16191f` | Text on orange |
| `--good` | `#1d6b22` | `#7fd48a` | Connected, online |
| `--bad` | `#b3261e` | `#ff9d94` | Errors, offline, remove |
| `--warn` | `#7a5600` | `#f2d675` | Not finished |
| `--bar` | `#232f3e` | `#232f3e` | Top bar |
| `--bar-text` | `#ffffff` | `#ffffff` | Text in the top bar |
| `--bar-muted` | `#c3ccd6` | `#c3ccd6` | Outline under the mouse in the top bar, times in the log |
| `--log` | `#0f1924` | `#0f1924` | Log box |
| `--log-text` | `#d9e1e8` | `#d9e1e8` | Log lines |
| `--log-bad` | `#ffaba3` | `#ffaba3` | Text of an error line |
| `--log-bad-row` | `#43191e` | `#43191e` | Background of an error line |
| `--log-notice` | `#f2d675` | `#f2d675` | Our own messages in the log |
| `--log-match` | `#6b5200` | `#6b5200` | Search matches |

**Colour rules**

- **Orange is only for the main button**, once per page. Never use it for text, borders or warnings.
- **Red means something is wrong**, or that an action removes something. Nothing else is red.
- The top bar and the log box stay dark in both modes.
- Never show meaning with colour alone. A status always has an icon and a word.

## Text and shape

- Font: Open Sans if the computer has it, otherwise the system font. Logs, paths, IDs and codes use `code`.
- Sizes: page title 1.5rem, box title 1.125rem, text 0.9375rem, log 0.8125rem.
- Boxes have a 12px corner, inputs 8px, and buttons are fully round.
- No shadows, gradients or decoration. Borders separate things.

## How to build a page

Use these parts in this order:

1. `TopBar`, which comes from the layout. Visitor pages use `PublicPage` instead.
2. `Breadcrumbs`, on every page below **Connections**.
3. `PageHeader`: the title, a short description or status, and the page's buttons on the right.
4. `notice`, for one important message. Add `role="alert"` for errors.
5. One or more `Container` boxes, each with a title. Add `count` for lists and `table` when it holds a table.

```tsx
<Breadcrumbs items={[{ text: 'Connections', href: '/connections' }, { text: 'Production' }]} />
<PageHeader title="Production" description={<Status value="connected" />} actions={<div className="row">…</div>} />
<Container title="Servers" count={2} table>
  <table>…</table>
</Container>
```

| Need | Use |
|---|---|
| Main action | `<button className="primary">`, or `className="button primary"` on a link |
| Other action | `<button>`, or `className="button"` on a link |
| Remove something | `<button className="danger">`, and ask first |
| Buttons side by side | `<div className="row">`, with the main one last |
| A list of things | A `table` in a `Container`. The name comes first and links to the item. |
| A table column that a phone has no room for | `className="wide-only"` on its `th` and `td`. If it matters, repeat it below the name in a `<small className="phone-only">`. |
| Online, connected and similar | `Status`. Add new words there, not in the page. |
| Turn something on or off | `<button className="switch" role="switch">`, with its label next to it |
| A question with more than yes or no | A `dialog`, with Cancel first and the safest choice as the main button |
| Two views of the same thing | `<nav className="tabs">` with links. `ServerPage` and `ConnectionPage` show how. |
| Settings of one thing | Its own **Settings** tab, never mixed with the main content |
| Settings of the whole account | A `Container` on `/settings`, which opens from the account menu |
| A choice that needs explaining | A `fieldset` with `<label className="choice">` around each radio button |
| A field that must be filled in | `required` on the field, and `<span className="required">` around its name for the red star. Not on the login form. |
| A password | `PasswordField`, which has the eye button and the star |
| Two short fields on one line | `<div className="side-by-side">` around the labels. On a phone they go below each other. |
| Facts about one thing | `<dl className="facts">`, with a name above each value |
| Lines of a log | `LogLine` inside `<div className="log">` |
| A value to copy | `CopyValue` |

## Words

- Short and plain. Say what happened and what to do next.
- Buttons start with a verb: **Connect AWS**, **View log**, **Check servers again**.
- Only the first word has a capital letter, except names such as AWS and CloudFormation.

## Before you finish a page

- [ ] It uses the parts above, and has no colour codes of its own
- [ ] It has one orange button at most
- [ ] It looks right in light mode, in dark mode, and on a phone
- [ ] Everything works with the keyboard, and the focus outline is visible
- [ ] Empty, loading and error states are shown
