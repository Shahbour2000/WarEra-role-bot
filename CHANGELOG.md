# Changelog

## One card style for every answer, and an approved ticket that stays
No migration. New text in Arabic and English. Branch `feat/cards-and-ticket-channels` (not merged).
**Added**
- `cards.ts`: one frame for every answer that is not a data card (tone icon and colour, heading, sentence, fields, footer) with a plain-text fallback. The help menu is a card with one section per audience; the verification ticket, link status and the admin answers are cards with real fields.
**Changed**
- A server that approves new citizens writes TWO verification-log entries ("linked, waiting for administrator approval" with the request number, then "approved, roles granted"). Every verification-log entry carries the player's game profile link.
- An APPROVED application keeps its review channel; the **Close channel** button on the review message removes it. Rejected / expired tickets still close by themselves, and the orphan sweep never deletes a kept channel.

## Embassy log

**Migration 0030** (additive; not applied to any real database). A second switch and channel on the audit page. Not deployed.

## Sync: one member's link is looked up, not the whole server's

No migration. `packages/db/src/guild-repo.ts`, `packages/sync/src/guild-sync.ts`.

`getActiveLinkForUser` was `listActiveLinks(...).find(...)`: it read every active link in the server to answer a question about one member, and
`/sync me` and the dashboard's per-member resync both went through it. On a 1000-member server each of those did a 1000-row read and then
discarded all but one row. It is now a real single-row query (the partial unique index on `(guild_id, discord_user_id)` guarantees at most one
active link per member, so the result is identical). `syncGuild`'s own pass still uses `listActiveLinks`, which is what it needs.

## Bot: the rest of the setup, from inside Discord

No migration. `packages/bot/src/{commands,handlers,messages}.ts`, `packages/bot/test/{bot-harness,setup.test}.ts`.

`/setup` covered the identity of a server, the panel and the embassy settings; what was left still needed the dashboard. Now, in Discord:

- `/setup language language:<en|ar>` — the language every reply uses, answered in the new language immediately.
- `/setup community type:<country|party|military_unit|alliance>` and `/setup game-id kind:<party|unit|alliance> id:<id>` — what the server is and who it plays for. Both are **Manage Server only**, matching the dashboard, where the server's identity is owner-level and a trusted bot administrator may change everything else.
- `/setup unverified-role role:<role>|state:off` and `/setup log-channel channel:<channel>|state:off` — the two optional verification settings, through `setUnverifiedRole` / `setVerificationLog`, so the role-conflict and same-as-panel rules still refuse what they always refused.
- `/setup role-log channel:<channel>|state:off` — the role-change log added in `0029`, which until now could only be switched on from the dashboard.
- `/setup sync [state:on|off] [every:<3|6|12|24>]` — automatic sync and its interval.
- `/setup admin-role [action:<add|remove>] role:<role>` — the trusted bot-administrator roles; without options it lists them.
- `/setup roles` and `/setup unmap office:<kind>` — a server can finally see what it mapped and undo a mapping without the dashboard. An ambiguous kind (several mappings of the same kind, each with its own game reference) is refused with an explanation rather than guessed at.
- `/setup status` now also reports the server type and the sync state/interval, and `/help` lists the whole command set.

Fixed while wiring these: `/setup country` and `/setup verification-channel` awaited a settings write that can be **refused** (a country reserved by another server, or the panel channel doubling as the staff log). The refusal escaped the command, so the administrator got the generic "Something went wrong. Nothing was changed." instead of the reason. Both now answer with the refusal code and save nothing.

`/setup office` also stopped answering with a bare code when it refuses: a position that has its own rules, needs the game's own value, is not a position this bot knows, or is not offered by this server type now says so in words and, where it applies, what to do next.

Tests cover each command, the Manage Server rule for the identity commands (a trusted role is not enough), the SAME_AS_PANEL and CHANNEL_IS_LOG_CHANNEL refusals, the office refusals, and the list/unmap round trip.

## Bot: `/setup approval` and `/setup panel`

No migration. `packages/bot/src/{commands,handlers,messages}.ts`, plus `packages/bot/test/setup.test.ts`.

An administrator can now finish the setup from inside Discord without the dashboard:

- `/setup approval kind:<embassy|citizenship> state:<on|off>` writes the same two flags the dashboard writes
  (`setApprovalSettings`), and `/setup status` now reports both of them, so "is a reviewer in the loop" is answerable
  from the server itself.
- `/setup panel panel:<verification|embassy|both>` calls `publishVerificationPanel` / `publishEmbassyPanel`, the exact
  functions the dashboard's publish buttons call, so a command and the dashboard can never produce two different panels
  or disagree about which message is current. Each panel reports its own result line (posted / updated / no channel yet /
  missing permissions), and one panel failing does not stop the other.

Tests cover the flag round-trip, that changing one kind leaves the other alone, the Manage Server check, and the
no-channel and single-panel paths.

## Bot: /help explains every command, in sections

No migration. One server file (`packages/bot/src/messages.ts`), both languages.

The old help text was one line of commands with no setup path, and it predated `/setup`. It now has three sections — your account, administrators,
embassies — with one line per command, the setup commands an administrator actually needs, and a note that every reply is private unless the command is
meant for the channel.

## Role change log

**Migration 0029** (additive; not applied to any real database). A switch and channel on the audit page; the bot posts added and removed roles there. Not deployed.

## Sync: 1000-member acceptance test

Test only; no behaviour change. Closes the code items of hardening-plan stage 3.

## Sync: skill and unit reads in groups of 10

No migration, no UI change. Servers with build roles or unit roles need far fewer game requests per run. Not deployed.

## Bot: setting a server up from inside Discord (`/setup`)

No migration. `packages/bot/src/commands.ts` (the new command), `packages/bot/src/handlers.ts` (the handler and a role option accessor), `packages/bot/src/interactions.ts`,
and the new texts in both languages.

`/setup status` lists, in the order an administrator has to do them, what is set and what is missing: the server's country, the role mappings, the general
Ambassador role and the embassy category, the verification channel, and how many roles the bot can actually manage. It works on a server that was never
configured. `/setup office <office> <role>` maps a government office to a Discord role and **refuses a role the bot could never assign** (at or above its
own role, or managed by Discord), naming the role and what to change: the check whose absence let an embassy approval finish with no roles granted.

## Embassy: the reviewer is told when a grant fails

No migration. `packages/sync/src/application-ports.ts` (the notice kind), `packages/sync/src/embassy.ts` (the failure path), `packages/bot/src/embassy-gateway.ts`
and the two new texts in both languages.

An embassy grant that keeps failing only left a row in the database, so an approval could look done while the member held neither ambassador role. The
reviewer who approved the application now gets one direct message the first time the grant fails (and again if it turns permanent) naming the country and
the reason, so the hierarchy or permission problem is visible where the decision was made. A DM that cannot be sent never blocks the retry.

## Bot: the not-configured answer says where to configure

No migration. One server file (`packages/bot/src/messages.ts`), both languages.

`/sync all` on a server that was never set up answered "This server is not configured yet." and stopped there, which leaves a new administrator with
nowhere to go. It now says an administrator sets the server up in the dashboard first.

## Bot: bound the command-cooldown map

No migration. One server file (`packages/bot/src/handlers.ts`).

The per-member command cooldown kept one entry per member and command for the life of the process. Expired entries are now dropped once the map reaches
5000, and the oldest go next if any remain; a dropped entry only means that member's next command is not throttled.

## Bot: /sync all reports in the channel

No migration. `packages/bot/src/handlers.ts` (the `sync/all` branch), `packages/bot/src/interactions.ts` (new optional `Invocation.announce`, sent by the bot
through the channel object so it does not depend on the interaction token), and the `syncall_result_in_channel` text in both languages.

Discord keeps an interaction reply editable for 15 minutes; a large server's sync outlasts that and the whole report was lost. The report now goes to the
channel and the command answers with one short line; when the channel cannot be posted in, the report still reaches the admin in the reply.

## Bot: bound the pending-confirmation map

No migration. One server file (`packages/bot/src/handlers.ts`).

Every confirmation button (`/unlink`, `/force-link`) parks a token in an in-memory map that only a sweep by expiry ever emptied, so a busy server could grow
it for the life of the process. It now holds at most 500 tokens and drops the oldest first (`putPending`); a dropped token only means that confirmation has
to be asked for again.
## Client: bound the response cache

No migration. `packages/aon-client/src/http.ts` and its test.

The HTTP cache is keyed by whole URLs (one per player, per entity) and nothing ever removed an entry, so a large server grew it for the life of the
process. It now keeps at most `maxCacheEntries` responses (default 2000) and drops the oldest first; behaviour inside the TTL is unchanged. Test:
`aon-client/test/http.test.ts` (oldest evicted, a recent entry still served).

## Embassy: a grant that did not land is a failure, not a success

No migration. One server file (`packages/sync/src/embassy.ts`), the sync harness and the embassy tests.

An embassy approval could finish with the authorization `active` while the member held neither the general Ambassador role nor the country's role: the
grant treated a resolved `addRole` as proof that the role was applied. It now reads the member again after adding and refuses to record the grant until
both roles are really on the member (`role_not_applied: <ids>`), so the authorization stays `granting` and the worker retries the assignment itself
instead of reporting a success that never happened. Every attempt is logged with its outcome and its error, so a grant that keeps failing leaves a line
in the bot log next to the error in `embassy_authorizations.grant_error`. Test: `sync/test/embassy.test.ts` (an add that resolves without applying the
role stays pending, then succeeds on the retry).

## Sync: servers take turns

No migration. A large server no longer makes every other due server wait for its whole run. No UI change. Not deployed.

## Dashboard: preview before changing the server's country

No migration. `PUT .../settings` answers 409 with the affected mappings until `confirmCountryChange` is sent; the setup page shows them in a confirmation dialog. 14 languages. Not deployed.

## Dashboard: government positions board

No migration. The role mappings page of a WarEra country server has a *Government positions* card; new `GET /api/guilds/:guildId/government-board`. 14 languages. Not deployed.

## Dashboard: switch for removing the role of a vacant custom position

No migration (uses 0027). The *Custom government positions* card has an off-by-default switch; `PUT .../settings` accepts `vacancyRemoval`. 14 languages. The engine's behaviour is unchanged. Not deployed.

## Site: the login hop page carries its own CSP nonce

No migration. One server file (`packages/web/src/app.ts`), one OAuth URL (`packages/web/src/discord.ts`) and the tests that pin them.

The owner reported a white page with only the mark and the name at the top right, stuck on `/auth/login`, every time. The hop page added
on 2026-12-26 is one inline `<style>` plus one inline `<script>location.replace(...)`, and every response carries
`style-src 'self'; script-src 'self'`. The browser blocked both, so the canvas stayed white and the page never reached Discord: login and
add-bot were dead for everyone since that commit.

**Changed**
- `/auth/login` issues a fresh nonce per response and carries it on the `<style>` and the `<script>` only; the CSP of that one response
  holds `'nonce-...'` in `style-src` and `script-src`. Every other response, and every other script on the hop page, stays under `'self'`;
  `'unsafe-inline'` is never added.
- The canvas colour moves from the `<html>` style attribute into the `<style>` block (`html{color-scheme:dark}` plus the existing
  `html,body` rule): a nonce does not cover style attributes, which would need `'unsafe-hashes'`. The two `<noscript>` links lose their
  `style` attributes for the same reason and take `.hop a` instead.
- The Discord authorize URL drops `prompt: 'none'`. With it Discord answers `error=consent_required` and no code for an account that has
  not authorized the app yet, and the callback then lands on `/?error=login_failed`: every first-time user would fail at the consent step.

**Tests**
- `packages/web/test/auth.test.ts` pins the nonce on the hop page's `<style>` and `<script>`, the matching `style-src`/`script-src`, a fresh
  nonce per response, no `style="` anywhere in the page, no `nonce-` on `/api/session` or `/`, and no `prompt` in the authorize URL.

## Site: the guide's card, the section line, and two clipped details

No migration. Static site only (`packages/web/public/app.css`) plus the tests that pin it. No markup, `i18n.js` or data change.

The owner read the live site against `docs/BRAND_IDENTITY.md` on 2026-12-27 and called four things. The background (the game's wavy
tile over flat `#0D1416`), the danger button and the contact button's ring stay as they are: those are his own 2026-12-26 decisions.

**Changed**
- The card is the guide's card again: `--panel-fill` is the flat `#172225` of §10 instead of the game's `135deg #293D41 -> #233425`
  gradient, and `--panel-shadow` is the guide's two-part ring `0 0 0 1px #090E0F, 0 1px 0 1px #090E0F` with no soft shadow (§13.5
  asks for the ring instead of the soft shadow). Every panel that draws from those two tokens follows: card, dialog, scroll box,
  details, side panel, menu, picker, toast, FAQ.
- The server tiles were the one card that ignored the token: `.card.srv-tile` carried a hardcoded `#15181B`, so the five tiles stayed a
  shade darker than every other panel. They take `var(--panel-fill)` like the rest.
- The dashboard's nav-group colour is the guide's section rule, not a frame around every card (§4): one 2px line above the page head
  in `--sec`. Five cards each wearing a 2px red border read as one thick red grid.
- The boot screen's mark: `mix-blend-mode: lighten` on `#boot img`. The PNG carries an opaque `#02070A` square, which showed as a
  darker box on the `#0D1416` field. Lighten drops the square into the background and keeps the mark. The image itself is untouched.
- The rail's active marker is gone. It was a 4px white bar at `inset-inline-start: -14px`, so 2px of it hung outside the viewport and
  read as a stray line on the screen edge; moved inside the tile it read as a second element sitting on the icon. The guide has no
  side rail at all (section 9 defines the game's tab bar and bottom nav), so there is no marker to copy: the red tile, its ring and
  the bright icon carry the state.
- The landing sections lose their frame: `.section[class*="sec--"]` and `.final-cta[class*="sec--"]` keep the 45 degree dark fill and
  the corner wash but draw one 2px line above the section in its own colour, the guide's §4 rule, instead of a 2px box around it.
  The radius goes with the frame (no `border-radius` at all, which is what the guide's square section rule wants); writing `0`
  explicitly failed the radii allowlist in `warera-surfaces.test.ts`, and a square section needs no declaration.

**Tests**
- `warera-game.test.ts` pins the new panel tokens and checks every text ink against the flat fill; its header now records the card as
  the one place the guide beats the game.
- `warera-surfaces.test.ts` pins the section line on `.page-head`, asserts no `data-group` card border is left, and pins the landing
  section's 2px line with no frame.

## Site: the contact button in the game's own Discord blue

No migration. Static site only (`packages/web/public/app.css`). No change to `i18n.js` and no markup change.

The owner's rule (2026-12-26): a button on this site takes the colour the game gives the same action, and the developer-contact
button was still the quiet grey outline. Every button on `warera.io` was measured on 2026-12-26 by reading its computed style:

| button on the game | fill | label | corner marks |
| --- | --- | --- | --- |
| primary (JOIN NOW) | `linear-gradient(45deg, #943437, #602223)` | `#FDCBC9` | `#C6494C` |
| Discord | `linear-gradient(45deg, #193062, #0D1416)` | `#76A4FF` | `#264892` |
| X | `linear-gradient(45deg, #25373A, #0D1416)` | `#8BADB4` | `#385258` |
| TikTok | `linear-gradient(45deg, #4A2145, #0D1416)` | `#D687C9` | `#6F3267` |
| Buy Me a Coffee | `linear-gradient(45deg, #343513, #0D1416)` | `#A8AB6D` | `#4F511D` |
| iOS | `linear-gradient(45deg, #25373A, #0D1416)` | `#ACC4C9` | `#385258` |
| Android | `linear-gradient(45deg, #0F3C29, #0D1416)` | `#98CEB1` | `#155B3E` |

All seven are one shape: a 45 degree gradient from the action's own colour into the page background `#0D1416`, the label in that
action's pale tint, the corner marks one shade lighter than the fill at 90% alpha, the 6px radius and the `#090E0F` outer ring.

**Changed**
- The header contact button (Discord) and the popover's "open in Discord" link take the game's Discord button: the `#193062 ->
  #0D1416` fill, the `#76A4FF` label, the `#264892` corner marks and the outer ring. They were a transparent grey outline whose
  hover border went red.
- `.btn.discord` is the reusable variant, so a later social button takes its own row of the table above.

**Left alone, on purpose**
- The primary button (`#943437 -> #602223`, label `#FDCBC9`, marks `#C6494C`) and the quiet secondary (`#25373A -> #0D1416`,
  label `#ACC4C9`, marks `#385258`) already compute to exactly the game's red and grey rows.
- "Copy handle" in the same popover stays the primary red, and the Discord button inside the embed preview keeps Discord's
  blurple: that one is a picture of Discord's own message UI, not a button of this site.
- The site has no X, TikTok, Buy Me a Coffee, iOS or Android button, so nothing there was repainted.
## Site: the boot screen and the active nav item made CSP-safe, and the tests that pinned them brought up to date

No migration. Static site only (`packages/web/public/`) plus tests.

**Fixed**
- The first-visit boot screen no longer depends on an inline `<style>` block or two inline `<script>`s. Production sends
  `style-src 'self'` and `script-src 'self'`, so the browser dropped both: the screen would have painted as loose text and could
  never hide itself. Its rules now live in `app.css` (render-blocking in the head, so it is still styled before the body paints) and
  its behaviour in the new `/static/boot.js`, loaded from the head with `data-fallback` and `data-hide` on the tag. The `<html>`
  inline background is gone too: `app.css` already sets the background and colour scheme.
- `boot.js` keeps both behaviours: the landing hides on DOMContentLoaded with an 800 ms cap, the dashboard waits for
  `window.__bootDone` from its own session call with a 1500 ms cap, and neither has a minimum display time.

**Tests**
- `boot.test.ts` now reads the files the browser is actually served: the script tag and its cap, `boot.js` for the session logic and
  the two end modes, and `app.css` for the rules and the reduced-motion block. The old version asserted inline content, which the CSP
  forbids.
- `m4-ui.test.ts` and `redesign-ui.test.ts` assert the active nav item as it is now: a faint fill and one inset accent line, in
  both directions, instead of the old `--we-surface-2` pill.
- `ui.test.ts` lists `/static/boot.js` among the page's own scripts.
- `m4-ui.test.ts` ignores `js-*` classes in the "every class has a rule" check: they are hooks for the scripts and carry no styling.

## Site: the game's own typeface, sizes and weights

No migration. Static site only (`packages/web/public/`). No `i18n.js` change.

Measured on the live game on 2026-12-26, in English, Arabic and Russian, by reading the computed style of each element:
`warera.io` runs **Saira** for headings, body and buttons in every language; headings 36px and 30px at weight 600 on a 1.3 line
height; body 16px at weight 600 on a 1.3 line height; small text 14.4px; buttons 13.6px, weight 600, `letter-spacing: .816px`
(0.06em), `font-stretch: 95%`, uppercase. `app.warera.io` runs 14px for its app text. The game loads no Arabic and no Cyrillic
face: Saira covers Latin only, so its Arabic and Russian fall through to the system font.

**Changed**
- Headings are Saira. They were Cascadia Mono. Cascadia Mono stays where the game uses it: code, ids, timers and value chips.
- One weight across the type: 600. Secondary text was 500. The game carries a single weight through the whole page and gets its
  hierarchy from colour and size, not from a lighter face.
- The public pages take the game's body size, 16px, and its small text, 14.4px (0.9 of the base). The dashboard keeps the 14px
  the game's own app uses. The hero paragraph sits on the body's 1.3 leading, as the game's does.
- Buttons compute to exactly what the game's button computes to: 13.6px, 0.06em tracking, 95% width, uppercase, weight 600.
- The legal pages' body is 16px.
- Font stacks are set per script: Saira for Latin, `IBM Plex Sans Arabic` first for Arabic (Arabic never falls through to a Latin
  face), and `Segoe UI`/`Noto Sans` after them for Cyrillic, which the site has no locale for but a player or server name can carry.

**Not copied, on purpose**
- The game has no Arabic typeface: its Arabic renders in whatever the reader's system supplies. Arabic here keeps IBM Plex Sans
  Arabic at the game's sizes and weight, and keeps the owner's 12px floor, no tracking and 1.5 leading, because the game's 1.3
  crowds Arabic letters and its letter-spacing breaks their joins.

## Site: the marks back in each button's own colour, one baseline for the form rows, and a ranks table that reads

No migration. Static site only (`packages/web/public/`). No change to `i18n.js`: no new string was needed.

**Changed**
- The corner marks are back on a per-variant colour taken from the button's own fill, one shade lighter, as the game does it: `#385258` on the quiet button, `#C6494C` on the red, `#155B3E` on the green, `#802D30` on the dark red. The previous pass took the colour from `currentColor`, which gave a red button pale red text but its marks came out white. A `color-mix(..., white)` cannot reproduce the game's shades (the closest 90% mix is still about 128 total off the measured `#802D30`), so the exact measured hexes are used. The dark red was re-measured on app.warera.io: `#802D30`, not the earlier `#8A3133`.
- Every form control is one height: `input, select, textarea` take `min-block-size: var(--btn-h)`, so a text field and the button beside it share a baseline on every page instead of drifting by a few pixels.
- The role field is one frame: the picker box owns the border and the focus ring, and the search input inside it is transparent and borderless. Before, the input drew its own border inside the box's border, which read as a double frame.
- The military ranks table: the row's three icon buttons sit on one line (`white-space: nowrap` on the action cell, and the same rule via `:has()` so it holds before the cell class deploys), the hint under them gets its own column width so a row is two lines instead of three, headers stick while the ladder scrolls, the cells get room on a phone, and the table keeps a 520px minimum so it scrolls sideways rather than crushing.
- A notice or callout is a flex row with space between, so the "نظام الرتب العسكرية مفغل" banner no longer sits under its own button.
- The overview's four quick tiles sit on one row: the tile grid's minimum drops from 220px to 200px, which is what the 4th tile needed to stop wrapping alone.

**Tests**
- `warera-surfaces` pins the four per-face mark colours and the absence of `currentColor` in the mark layers.

## Site: one accent per page, a quiet active item, a real empty state, and a globe on a phone

No migration. Static site only (`packages/web/public/`).

**Changed**
- Card and panel title bars are neutral charcoal (`linear-gradient(90deg,#141B1D,#172225 60%,#141B1D)`) instead of the game's blue gradient. The group colour now lives only in the card frame and its wash: one accent per page.
- The active sidebar and tab item is a faint fill (`rgb(255 255 255 / .045)`) with one thin accent line on its leading edge, in place of the solid red block that read as a warning rather than a selection.
- The empty state is a status message: a quiet panel with a circular mark, the line of explanation and room around it, instead of a dashed placeholder box.
- Notices and warning callouts speak with the interface's own colours (`--line-2`, a 3% white wash, the text colour). The bronze block on the roles page was a third accent on a two-accent page.
- On a phone the language button is the globe alone; its label moves into its own span and the globe carries the accessible name. The bar gains the room the three buttons were taking.

**Tests**
- `warera-game` pins the neutral title bar and its contrast; `warera-surfaces` allows the inset accent line and nothing else new among the shadows.


## Site: each button's marks in its own colour, one page width, the role inside its field, and a calmer dashboard palette

No migration. Static site only (`packages/web/public/`).

**Changed**
- The corner marks take their colour from the button they sit on (`currentColor`), not from a fixed variable per variant. A red button can no longer carry grey marks or the reverse: red carries its pale red, green its pale green, dark red its red, and the gray and ghost buttons their steel blue. The old per-variant `--mark` values and the `--btn2-mark` token are gone.
- Both sites share one page width, wider than the AoN site was: the dashboard content is 1440px and the landing pages 1280px, on WarEra and AoN alike.
- Server tiles are one size: equal-height grid rows, a two-line name box and the install/manage action pinned to the card end, so the button never moves with the length of a server name and nothing is cut.
- The dashboard group colours are one desaturated family that belongs to the red-on-charcoal identity: general red `#8A2F32`, roles bronze `#8A6A2B`, community steel blue `#2F5566`, operations slate `#4B5058`, each as the card's 2px frame. The first four (green, purple, blue, crimson) read as four brands fighting the site.
- The chosen Discord role is drawn inside the search field itself; the second box under the input is gone from every page that uses the role picker. The field shows the role until it is focused, and an abandoned search puts the role back.
- The mapping row keeps its three controls on one line: the role-kind select, the role field and the add button share a baseline, and the button takes its own width instead of filling a column.
- The landing page gains the same anchor nav as the AoN site (features, how it works, FAQ), hidden on a phone.
- The legal pages' footer carries only the credit, the privacy policy and the terms; the read-only note and the Discord handle are gone, as the landing footer already was.

**Added**
- The legal body text is 15px on a 65ch measure (it was 12.76px), and the date line above it is larger.

**Tests**
- `warera-surfaces` pins `currentColor` in the eight mark layers, the absence of any `--mark`, and the four new group colours.

## Site: the game's own buttons, sections and card colours, a contact card, and the owner's design review

No migration. Static site only (`packages/web/public/`) plus one server route (`/auth/login`); no bot or data change.

**Changed**
- Buttons are the game's four gradients and nothing else: red `linear-gradient(45deg,#943437,#602223)` with `#FDCBC9` text, green `linear-gradient(45deg,#0F3C29,#0D1416)` with `#98CEB1`, dark red `linear-gradient(45deg,#561E1F,#0D1416)` with `#F6A7A4`, and gray `linear-gradient(45deg,#25373A,#0D1416)` with `#ACC4C9` for everything else, ghost buttons included. Each carries the game's eight-layer corner marks (two 5x2 and 2x5 bars per corner, 3px in, in the accent lifted five steps: `#C6494C` red, `#155B3E` green, `#8A3133` dark red, `#385258` gray). The outlined, locked and supporter styles are removed: the game has none.
- The five landing sections take the game's frame in order green, blue, red, purple, green, and the final call to action is red: a 2px border in the section colour, a `linear-gradient(45deg,#050607,#0D1416)` fill, and a radial wash in the top-start corner at 40% (the right in Arabic).
- Every dashboard card takes its nav group's colour: general green `#255A36`, roles purple `#58378B`, community blue `#264892`, operations red `#802D30`.
- Arabic headings use IBM Plex Sans Arabic instead of the Latin mono, which could not shape Arabic and broke every heading letter by letter.
- The footer is three things: the developer credit (Ghost, linked to the player profile), the privacy policy and the terms. The read-only note and the duplicate contact link are gone, and the two links sit in a nav so a support link is one more line. On a phone the footer is centred.
- The contact button opens a small card instead of leaving the site: the handle `@ghosts581` in a clear left-to-right line, a Copy button that becomes "Copied" for a second, an Open Discord button to the profile, and one line offering to help. It closes on Escape, on an outside click and on resize, and stays inside the viewport on a phone.
- The hero title and its paragraph share one measure (34rem), so the title no longer breaks into four ragged lines while the paragraph runs wider.
- The dashboard bar title is hidden on a phone, where the contact and language buttons had squeezed it to "Choos...".
- Server tiles on the picker are neutral dark grey with a neutral badge; a green card with a green badge on the red brand read as two accents fighting.
- The dashboard credit in the sidebar is gone; the footer already carries it.

**Added**
- `/auth/login` returns a small page in the site's colours with the boot screen's sweep and the brand mark, then replaces itself with Discord's authorize URL. A bare 302 left the browser showing its own white canvas for the whole round trip. A `<noscript>` link covers JavaScript off.

**Fixed**
- The page canvas is the site's dark colour before anything paints (`color-scheme: dark` plus the background on `<html>`), so no white frame appears on the way back from Discord.

**Tests**
- `warera-type` pins the Arabic heading rule and that the Latin heading keeps the mono.
- `warera-surfaces` pins the four gradients with their text colours, the eight-layer corner marks with one colour per button, the absence of the outlined/locked/supporter styles, the four section colours with the frame, and the four card group colours.
- `footer` pins the three footer items and their destinations.
- `auth` and `oauth-flow` read the Discord URL out of the hop page instead of a Location header, and the first auth test asserts the page is HTML in the site's colours with no redirect header.


## Site: one header bar with a contact button, the account after sign-in, a rewritten FAQ, and the cloud seam fixed

No migration. Static site only (`packages/web/public/`); no bot or API change.

**Added**
- Terms of Service and Privacy Policy pages (`terms.html`, `privacy.html`, `legal.css`, `legal.js`), served at `/terms` and `/privacy`, with the developer's Discord handle credited in both languages.
- A developer contact button in the header and the footer of the landing page and the dashboard. It opens a Discord DM with @ghosts581 directly (`https://discord.com/channels/@me/1559424134855917651`), not just the profile card.

**Changed**
- The landing header is one row. The section strip (What it does / How it works / Safety / FAQ) is gone at the owner's request, and the bar now holds the brand, the contact button, the language toggle, the dashboard link and the account.
- A signed-in visitor sees their Discord avatar and username where the sign-in button was, linking to the dashboard. The avatar hash is validated before it goes into a CDN URL and the initial is the fallback.
- On a phone the bar keeps four targets: the dashboard button is hidden (the hero and the account both lead to it) and the sign-in label shortens.
- The developer credit ("Developed by Ghost") in both footers and in the dashboard sidebar opens the player profile `app.warera.io/user/6b0d92bebf061076fddeb014`.
- FAQ rewritten from what the bot does: /link and ownership, the server types, build roles from skill points, no role removed on incomplete data, and alliance features not being available yet.

**Fixed**
- Cloud seam. Each weather sheet used to be `inset: -25%/-30%` and then translated by a full repeat, so after ~20 s the sheet's own right edge crossed into the viewport as a hard vertical line. Each sheet is now exactly one repeat wider than the viewport and starts at its left edge (`left: 0; width: calc(100% + <repeat>)`), so a drift of one repeat always covers the frame and the loop is seamless by construction. Measured on a frozen 20 s frame: a 6.6-8.0 step in brightness at one column before, nothing above texture noise after. Transform only, so the layer stays composited; `prefers-reduced-motion` still stops every sheet.

**Behaviour to know**
- The contact link needs the visitor signed in to Discord; Discord then opens the DM and keeps that redirect.
- The bar is CSS only: `.top-actions`, `.contact-btn`, `.btn.user-pill` at the end of `app.css`. The Discord mark is the one filled glyph in an otherwise stroked icon set, painted through `data-icon-fill`.

## Repository cleanup (documentation and legacy files only — no behaviour change)
- Removed the first standalone WarEra prototype (`src/`, `test/`, root `tsconfig*.json`, `vitest.config.ts`, `.env.example`); its evidence and decisions are archived under `docs/archive/legacy-prototype/`, and its unique unit-owner / party-membership evidence is now the test `packages/warera-client/test/legacy-evidence.test.ts`.
- Moved stage reports and chat hand-offs to `docs/archive/warera-stages/`; added `docs/README.md` (documentation map) and `docs/archive/README.md` (path mapping).
- Corrected comments that still said a WarEra player may be in several parties; corrected the stale links in `docs/research/`.
- `docs/WARERA_RUNTIME.md`: the four undocumented procedures are formally undocumented (not in the official OpenAPI document); a live `country.getAllCountries` response exists in the archive (not yet used).

## WarEra Role Bot integration (branch `warera/integration`, on top of Phase 6.1)
**Added**
- Independent WarEra product: `packages/warera-bot` (entry point + configuration), `packages/warera-client` (client, adapters, `WareraGame`), shared `runBot()`; per-product `.env.example` templates and `Dockerfile.warera`.
- Database product identity guard (`product_identity`, checked before any migration; WarEra never adopts an existing database). **AoN operators:** the first start adds this one table.
- Migrations `0025` (custom government positions, WarEra) and `0026` (`unit_owner` role kind). Forward-only, additive.
- Per-product profiles in `@aon/core`: brand (messages, slash-command text, card footer, dashboard text assets), government office codes, verification parameters. The default profile is Age of Nations, so AoN behaviour and stored data are unchanged.
- `unit_owner` (owner of one military unit, independent of membership), custom government positions, damage regression guard, WarEra build classification, player card from verified fields only.
- Tests: identity guard (incl. real two-connection PostgreSQL race), WarEra configuration, `WareraGame`, branding, `unit_owner`, multi-party fail-safe, AoN-coded baseline tests kept as regression tests.
**Changed**
- Neutral game types moved to `@aon/core` (`aon-client` re-exports them).
- A player listed by two or more WarEra parties is UNKNOWN for party roles (no grant, no removal) until the game rule is established.
- Player-page links are product-specific; WarEra shows none (no verified page).
**Fixed (found during integration)**
- Shared code had been switched to WarEra's office codes, verification prefix/lifetime/salt and duplicate-company guard for *both* products; each is now per product with AoN as the default.
- The identity guard created its table before checking identity and could report two simultaneous creators; it now probes read-only and claims atomically.
**Known limitations:** see `docs/WARERA_RUNTIME.md` §6–§8 (not run against real Discord / live WarEra API; Docker image not built; AoN logo assets; no country list; `lastSuccessAt` unknown).

## Phase 6.1: Application Engine across instances (claims, fencing, recovery, manual notice retry)
**Migration 0024 (additive, forward-only; see docs/MIGRATION_0024.md).** Apply it from ONE instance before starting the others; there is no migration lock between instances.
**Added**
- Review-channel, DM and completion work is **claimed atomically** (`FOR UPDATE SKIP LOCKED`) with a lease (5 / 2 / 10 minutes, database clock) and a per-row **fence** that grows with every claim. Every worker write carries its fence; a stale worker changes nothing. The fence is a required argument; `ADMIN_UNFENCED` is used only by the orphan sweep and is refused while a worker holds a live lease.
- **Intent records** before Discord calls (`channel_creating_since`, `notice_sending_since`). Channel creation adopts a channel found by its marker, waits 2 minutes after an *ambiguous* failure, withdraws the intent only after a definitive rejection by the attempt that recorded it, and reports (never deletes) a second channel with the same marker.
- A DM whose send was interrupted is **never resent automatically**: it becomes `failed / interrupted_unconfirmed`. New audited **manual retry**: `POST /api/guilds/:guildId/applications/:applicationId/retry-notice` (`{acknowledgeDuplicate: true}` required; idempotent; `write: true` authority scoped to that server) and a dashboard button with a duplicate warning (Arabic / English). The original history stays (`application_events` is append-only).
- Tests: competing claimers, lease expiry and takeover, stale fences, crash and in-flight scenarios, manual retry concurrency, per-server isolation, a source audit of fenced writes, and the upgrade from the exact 0023 schema.
**Fixed**
- The bot's role-assignment filter silently skipped roles with Administrator / Manage Server / Manage Roles although the dashboard and API already allowed mapping them (approved policy: only `@everyone`, integration roles and roles at or above the bot are excluded). Removed; regression-tested. Dead `dangerous_permissions` branches, the unused `isDangerousRole` and their strings were removed from the dashboard code. Phase 5 template permission validation is unrelated and unchanged.
- A DM delivered by Discord whose result could not be written to the database could be sent again; it is now left as an interrupted (unconfirmed) send.
- A rate-limited server kept its other claimed rows leased for the lease duration; they are now returned immediately (fenced release).
- Four web tests that still asserted the old sensitive-role restriction were rewritten to the approved policy; an intermittent `phase2-ui` failure was a test race (it acted on the page while the post-save re-render was still replacing it) and now waits for the re-rendered row; it failed 6 of 6 runs under CPU load before and passes 8 of 8 after.
**Not changed / not verified:** the panel publish guard, the scheduler, Auto-Sync, the other workers, Docker and startup/migration coordination (later Phase 6 stages). Not tested: several OS processes, Docker, real Discord, the live game API.

## Phase 5: embassy ticket (manual approval), embassy lifecycle, server template engine
**Migration 0023 (additive, forward-only; see docs/MIGRATION_0023.md).** Apply it fresh.
**Embassy ticket**
- `/embassy` is removed from the command list. Members open an **embassy ticket** with the button of a dashboard-published **embassy panel** (`em:open`, same publisher / interaction pattern as the verification panel). The old Phase 4 Apply button is answered with a pointer and acts on nothing.
- Identity (proven global link), game profile (country DERIVED), government office (President / Vice President / Minister of Foreign Affairs), own-country refusal; any unreadable answer decides nothing.
- **Always manual:** a numbered private review channel with Approve / Reject; nothing is granted or created before a reviewer decides. `embassy_approval_required` is ignored (shown as always on; the API refuses to switch it off) and the database refuses new automatic (`system`) embassy approvals / authorizations. The review message wording is configurable in the dashboard (placeholders); verified facts are always shown.
**Embassy resources:** registered embassy = used as is, a missing resource / inconsistent registry is flagged "needs attention", never silently repaired. New country: role `Ambassador | <Country>` and a private channel `<flag>│<country>-embassy` in the configured Embassies category, visible only to the country's embassy role and the server country's Foreign Minister / President / Vice President roles. Same-named existing resources are conflicts (never adopted); unknown country flag, unmapped government roles, missing general role / category are reported, nothing is created.
**Lifecycle:** each successful scheduled synchronization run is one eligibility check (the configured sync schedule; no embassy timers). Two consecutive negative runs revoke; unknown never counts and breaks a streak. Revocation is database first, then removes the general / country roles (shared ones stay), the member's channel overwrite, restores the Unverified role per the existing rules, DMs the member. Deactivation removes nothing (revoke-existing is explicit). Missing resources are detected (definite only) and recovered by an explicit admin action.
**Dashboard:** category setting, ticket panel, review-message editor, authorization history (paging, revoke, retry clean-up), health / origin badges, Recover, deactivate-with-choice; Server templates page; Arabic / English, RTL.
**Server template engine (no templates shipped):** versioned definitions with validation; preview / plan-hash confirmation / resumable execution / rate-limit and partial-failure handling; **creation-only** (conflicts instead of reuse, no delete or edit in the gateway); Country / Party / Unit kinds, all "not configured" until the owner supplies definitions (docs/SERVER_TEMPLATES.md).
**Multi-process safety (docs/CONCURRENCY.md):** database leases with fencing tokens for embassy provisioning, template runs, lifecycle checks, grants and revocation clean-up; durable intent records; evidence-based crash recovery; the unsafe startup "recovery" of running template runs is removed.
**Tests:** core 198, client 74, db 252, sync 367 (+1 real-PostgreSQL-only test, passing when `TEST_DATABASE_URL` is set), bot 196, web 477, all on PGlite; typecheck clean. Also run on a local PostgreSQL 16: embassy ticket + lifecycle (59), multi-process + templates (34), strict-membership incl. the real-PG test (12), db migrate + embassies (15), web phase 5 API (25). Mocked Discord and game API only; no real Discord, live game API or browser.

## Phase 4: embassy registry and embassy applications
**Migration 0022 (additive, forward-only):** `guilds.embassy_general_role_id`, tables `embassies` and `embassy_authorizations`. Nothing existing changes; a server that registers no embassy behaves as before. Tested by upgrading a database that already held Phase 1/2/3 data.
**Embassy registry (dashboard "Embassies")**
- Register an EXISTING embassy: represented country (picked by name from the game), ambassador role, embassy channel, optional category, active / inactive. Edit, deactivate and remove. One embassy per country and server; a role or channel serves one embassy; the general Ambassador role can never be an embassy role.
- Every write is validated against Discord for this server (role exists, is not managed / @everyone / above the bot; channel is a text channel of this server; category is a category of this server). An unreadable Discord refuses the write (503) and is shown as "could not check", never as "missing". Deleted resources are reported live. An embassy can only be activated when everything it needs exists. An embassy with live ambassadors cannot swap role or channel or be removed (deactivate it instead).
- A country server only; an embassy cannot represent the server's own country.
- Creating a new role and channel automatically is NOT included (see docs/EMBASSIES.md for what is needed to do it safely).
**Applying (`/embassy`)**
- Uses the existing global identity (a company-verified link only; forced / self-claimed links do not qualify). Eligibility comes only from the game: profile (country) + that country's government roster. President, Vice President and Minister of Foreign Affairs qualify; other ministers, Congress and anything uncertain (API error, missing country, profile and roster disagreeing, unknown office) do not. The country is derived, never chosen.
- Checked at start (`/embassy`), at submit (button), when a reviewer approves, and immediately before access is granted.
- Approval OFF: authorized at once (recorded in the database first), roles and channel access granted idempotently. Approval ON: an `embassy` application on the shared engine (same review channel, buttons, reviewer rules, expiry, duplicate and race protection as citizenship). Approval needs live game access; the dashboard refuses an embassy approval it cannot verify.
- Granting: general Ambassador role + the country role + one user overwrite on the embassy channel. Idempotent; the authorization is `active` only when all of it succeeded; failures are stored, retried with back-off by the worker and can be retried from the dashboard.
- The Applications page now shows citizenship or embassy requests and has the embassy approval switch.
**Phase 3 correction: Treasurer and Council** are invisible to every country-server consumer: `listRoleMappings` no longer returns the retired kinds, so the dashboard, APIs and sync can neither show nor act on a leftover row (the row and its Discord role are untouched). Party servers are unchanged.
**Tests:** +21 sync, +10 web API, +6 web UI, +7 bot, +7 db. Typecheck clean; all suites pass on PostgreSQL 16 (core 168, client 74, sync 296, bot 196, db 251, web 453). Mocked Discord and game only.

## Phase 3: dashboard and role-management cleanup
**No database migration.** Nothing was added to or removed from the schema; existing mappings and rank names are read as they are.
**Party roles (country servers)**
- Unchanged and now covered by tests: one membership role per party (a member gets only the role of their current party, switching removes the old one, leaving removes it) plus the ONE shared Party President role. A leader holds both; losing leadership removes only Party President.
- Party Treasurer and Party Council are removed from country servers (`RETIRED_COUNTRY_KINDS`): not offered in the dashboard, refused by the identity-roles and mappings APIs, and never evaluated by the sync. A leftover row is inert: roles are not granted, not removed, not touched. They remain a party-server feature (`party_role`).
**Game Value removed**
- Role mapping no longer has a Game Value field or column. Party roles are chosen from a list (Treasurer, Council, Officer; the API validates it, `partyRoleValues`), party / unit mappings use the named picker, and `government_role` is offered only when the game reported an office no dedicated role covers (chosen from those observed codes). Existing mappings keep working; the table shows what each applies to inside the first column.
- The raw-ID fallback of the pickers is hidden in the Country Roles and role-mapping forms.
**Military ranks**
- One localized name column. Untouched ranks show the default in the dashboard language; a name the administrator types is stored for both languages and shown exactly as written everywhere (dashboard and profile card, `rankDisplayName`). Per-row button restores the default. Older data with a single customised language is kept and shown. `GET /ranks` now also returns the default names.
- Fixed: switching language no longer overwrites an untouched default name with the previous language's text.
**Dashboard**
- Sidebar: the navigation scrolls inside its own box and the account block no longer overlaps it (Sync, Audit log and Diagnostics stay reachable). Cause: `.nav` could shrink below its content and spill under a sticky footer.
- Server rail: built once per server list instead of on every navigation; an icon that fails to load is retried once before falling back to initials.
- `pm_global_link` is translated (EN/AR); status and kind labels fall back to readable text, never a raw key.
- Party / unit / proxy forms and the mapping form share one aligned layout (input directly under its label, button level with the inputs, no height shifts when an item is selected).
**Tests:** +8 core, +8 sync (party roles rewritten), +6 web UI, +1 web API; updated tests that assumed country-level Treasurer/Council. Typecheck clean in all packages; all suites pass on PostgreSQL 16 (db 244, sync 275, bot 189, web 438, core 168, client 74).

## Phase 2: citizenship approval
Migration **0021** (additive; `0020` is unchanged from Phase 1). **Default OFF: with the setting off, verification behaves exactly as before.**
**Added**
- Per-server setting *Require administrator approval for citizenship verification* (dashboard: Community > Citizenship requests), with expiry days and an optional review-channel category.
- With it ON: verification records the global identity but creates no server link and no roles; a `citizenship-NNNN` application opens, the member is told, and a private review channel (applicant, administrator roles, trusted roles, bot) carries the review message with Approve / Reject buttons. Without Manage Channels the request is decided from the dashboard.
- Decisions from the buttons or the dashboard share one rule set (`reviewApplication`): Manage Server / Administrator or trusted role, never the applicant, one winner, same server only, approval refused if the applicant's game-account link changed. Completion (server link, role sync, Unverified role, log event) is separate and retried, so a crash cannot leave an approved member without roles. The review channel is deleted and the applicant gets a DM (closed DMs are recorded).
- discord.js `ReviewGateway` adapter (refuses to delete any channel without the application marker), `startApplicationWorker`, English and Arabic messages, dashboard page and API (`/applications`, `/applications/settings`, `/categories`, decision / retry / reopen).
- Waiting-for-approval notes in `/link status`, `/sync me` and `/profile`.
**Changed**
- Bot invite permissions: Manage Roles + Manage Channels + View Channels + Send Messages + Embed Links + Read Message History (`268520464`).
- `ensureGuildLink` / `completeVerification` return `approval_required` / `approvalRequired` when the server requires approval and the member has no link there.
**Tests:** +8 db (gate), +16 sync, +17 bot flows, +16 bot adapter / rendering, +20 web API, +6 web UI (EN/AR). Updated: migration lists (0021), sidebar item count (14), invite value. Full suites pass on real PostgreSQL 16 (core 162, aon-client 74, db 244, sync 278, bot 189, web 430). No real Discord, no live game API, no real browser.

## Phase 1: application engine and identity audit (no visible change)
Migration **0020** (additive). No existing behaviour changes: both approval switches default to OFF and nothing calls the engine yet.
**Added**
- Shared application / approval engine for citizenship and (later) embassy requests: `applications`, `application_counters`, `application_events`; atomic per-server per-type numbering (`citizenship-0001`); one open application per member / type / subject; final, race-safe decisions with reviewer, time and reason; expiry; cancellation; reopening as a new linked application; DM notice bookkeeping; completion tracking for crash recovery.
- Per-server settings `citizenship_approval_required`, `embassy_approval_required` (default false), `application_expiry_days` (7), `application_review_category_id`, with audited getters and setters.
- `ReviewGateway` port and a reconciler: creates / adopts / deletes review channels, repairs hand-deleted channels and messages, honours back-off and Discord rate limits, delivers DMs, re-runs idempotent completions, sweeps orphan channels.
- Pure rules in core: state machine, channel names, expiry, reviewer authorization (`canReview`), channel marker, button ids.
- `getProvenGlobalLinkForUser`: the only identity helper authority across servers may use.
- Docs: `docs/APPLICATIONS.md`, `docs/IDENTITY_AUDIT.md`.
**Tests:** +15 core, +37 db, +6 identity invariants, +24 sync. Existing migration-list tests updated for 0020. Full suites pass on real PostgreSQL 16 (core 162, aon-client 74, db 236, sync 262, bot 156, web 404). No real Discord and no live game API involved.
**Unchanged:** verification, linking, sync, dashboard, bot commands.

## M5c internal dashboard redesign (frontend only)
No migration, no API or backend change.
- **Shell:** server rail (real Discord icons, initials fallback), server header with blurred icon banner and access level, collapsible nav groups, solid violet current-page pill, user pill with sign-out at the bottom of the sidebar, minimal topbar (breadcrumb + language). Phones keep the drawer.
- **Visual language:** near-black neutral surfaces, violet brand, Poppins for Latin text with IBM Plex Sans Arabic for Arabic, large bold page titles with a hairline, icon section titles, restrained dot-grid + glow atmosphere.
- **Overview rebuilt:** four stat tiles with a colour baseline (green / amber / violet / blue by meaning, real values only, count-up), warnings with an *Open* shortcut to the page that fixes them, recent activity, six management shortcuts.
- **Layout and content:** Verification and Synchronization use a multi-column layout for their small cards; empty sync reports are one line instead of three headings + "None"; the review queue has a warm accent and alert icon; ~20 long descriptions shortened in Arabic and English (meaning unchanged); table words no longer break mid-word.
- **Tests:** new M5c cases in `redesign-ui.test.ts`; `m4-ui`, `m5c-ui`, `ui` updated for the new markup / wording.

## Redesign v2 — complete dashboard + landing redesign (frontend only)
No migration, no API change, no backend behaviour change. The only server-side edit is two entries in the static MIME map (`.woff2`, `.txt`) so the self-hosted fonts and their licence are served correctly.
**Added**
- New design system (`app.css` rewritten): tokens, components, shell, page patterns, landing, responsive, scrollbar. One dark theme, logical properties only (Arabic RTL and English LTR from the same rules), no inline styles, no remote assets.
- Self-hosted **IBM Plex Sans Arabic** (Arabic + Latin, 4 weights, OFL licence included) and **GSAP 3.15.1 + ScrollTrigger** (`public/vendor`, no-charge standard licence).
- `motion.js`: optional GSAP layer (page entrance, dialog / toast / menu entrances, landing scroll reveal). Absent GSAP or `prefers-reduced-motion` ⇒ no animation, nothing breaks; transform + opacity only; no inline styles left behind.
- Data presentation helpers in `common.js`: unified `fmtDate`, `fmtRel`, `fmtCompact`, `timeNode`, `numNode`, copyable technical-ID chips (`idChip`), automatic table labelling for the phone card layout.
- Topbar breadcrumb (server › page) and per-page document title.
**Changed**
- Sidebar, topbar, page heads, stat tiles, cards, tables, forms, switches, dialogs (bottom sheets on phones), toasts, pickers, verification panel editor, landing page.
- Tables become labelled cards below 641 px. Job status / kind show localized labels; game-API counters on Diagnostics are labelled rows; the API data probe is collapsed under Diagnostics; raw IDs appear only as a discreet copy chip (or in full when a name cannot be resolved).
- Landing: asymmetric hero, anchor navigation, scroll reveal; the duplicate "Dashboard" button is hidden when signed in.
**Tests**
- New `test/redesign-ui.test.ts` (11). Updated: `m3-ui` and `ui` (script list now includes the two deferred motion scripts), `m4-ui` (CSS layer markers).
**Unchanged:** backend, database, authentication, Discord / game integration, sync and role logic, M5b / M5c behaviour.

## M5c — party roles, nickname sync, players / diagnostics / review queue, profile card, Arabic review
Migrations **0017** (country-wide Party Treasurer / Council role kinds), **0018** (`guilds.nickname_sync_enabled`, default false), **0019** (`verification_attempts.review_dismissed_at`, `guilds.profile_card_settings`, table `profile_card_messages`). All additive.
**Added**
- Country-wide **Party Treasurer** and **Party Council Member** roles from the player's `party.role` (fallback `roles.party`); the leader gets only the President role; no Officer role.
- **Nickname sync** (opt-in, off by default): exact in-game username, never truncated (> 32 characters skipped and reported), skips members the bot cannot edit, idempotent, unlink leaves the nickname; sync results report `nicknames` per kind.
- **Players**: search by name / game id / Discord id; per-player explanation (read-only dry run of the real sync code) and per-player re-sync. **Diagnostics**: last sync, role problems (deleted / unmanageable), bot permissions, nickname outcomes. **Admin review queue** (pending approvals and locked verification attempts; approve through the existing force-link safeguards, dismiss).
- **Profile card** customisation (hidden sections, accent colour, footer) and admin-written player messages; new "Profile card" dashboard tab.
**Changed**
- Profile card shows the party role with a label (Treasurer / Council member / Officer) and a label for the Foreign Affairs minister.
- Arabic: Latin digits in the verification ticket, Discord-role terminology, translated job status, card labels aligned with the bot; regression test added.
- Sync: `member-sync` can run explain-only (`dryRun`), the gateway gained `setNickname`, member reads carry the nickname and the bot's edit access.
**Verified against the live API:** party member roles, government role codes (incl. `ministerForeignAffairs`), profile `party.role`.
**Not included (owner decision):** staff-visible ticket threads, linking on member join.
**Unchanged:** M5b build classification, existing role mappings and sync behaviour, Unit Owner (country-specific), government roles.

## M5b — skill-point War / Economy / Hybrid classification
**Changed**
- `@aon/core` `classifyBuild` now classifies from skill POINTS: war / economic points from the wiki cost schedule (1,1,2,3,4,5,6,8,9,10 per level) against the budget `4 × (level − 1)`, 70 % inclusive, integer arithmetic only. Groups: economic = energy, companies, entrepreneurship, production, management; war = health, hunger, attack, criticalChance, criticalDamages, armor, precision, dodge, lootChance; `stamina` counts for neither. Result: `war` | `eco` | `hybrid` | `insufficient` (with a machine-readable `reason`). The old level-progress formula and the `unclassified` class are removed.
- Sync build block (`member-sync.ts`) passes `skills`, `level` and `prestige`; unchanged safety: only a definite class changes roles, one role granted and the other two removed, nothing on doubt, nothing when the class's role is not configured. Skipped reasons are `build_insufficient:<reason>`.
- `@aon/client` `PlayerProfile` gains `level` and `prestige` (JSON numbers only, else `null`).
- `/profile` card: class plus war / eco share of the budget (whole percent). Dashboard "How is the build decided?" texts (AR + EN) describe the new rule.
**Added**
- `scripts/preview-builds.mts`: read-only operator preview of the classification for real usernames (no database, no Discord).
- `docs/M5B_BUILD_CLASSIFICATION.md`.
**Prestige:** not supported by owner decision (2026-11-28): `prestige > 0`, missing or invalid ⇒ `insufficient`, roles untouched.
**Tests:** core 30 new (file replaced), sync 22 new, client +3, bot 2 replace 2. Replaced assertions of the removed formula: `core/test/builds.test.ts`, `bot/test/profile-card.test.ts` (block "skill-based build on the card").
**Unchanged:** database (no migration), role mappings, every other role family, M5c, `minister_foreign`, `government_role`.

## M4 — dashboard redesign and scrollbar
**Added**
- Custom scrollbar: thin, dark, themed (standard `scrollbar-width` / `scrollbar-color`), hover colour on inner scrollers, `scrollbar-gutter: stable`, WebKit fallback where needed, forced-colours reset; shared by dashboard and landing page.
- Page head with server eyebrow, gradient icon tile and divider on every dashboard page; the eyebrow is refreshed when server names arrive.
- Toggle-switch styling for existing checkboxes, custom select chevron (mirrored in RTL), sticky table headers, row hover / zebra, stat-card icon tiles, active-nav edge indicator, username chip, styled diagnostics code blocks.
- Tests: `test/m4-ui.test.ts` (stylesheet, scrollbar, CSP-safe styling, RTL rules, "every used class is styled"), `test/m4-pages.test.ts` (page head in AR / EN, language switch, malformed-history guard).
- `docs/M4_DASHBOARD_REDESIGN.md`.

**Changed**
- `app.css`: additive M4 layer (sections 8–15); refined paddings / sizes for tablet and phone; phone top bar no longer wraps or clips.
- `common.js` `el()`: `style` declarations are applied through the CSSOM instead of a `style` attribute.
- Three older assertions (`panel-ui`, `phase2-ui`) read the CSSOM value instead of the `style` attribute.

**Fixed**
- Role colour dots and the panel embed-preview colour were blocked by the production CSP (`style-src 'self'`) and never rendered; invisible to jsdom, caught in a real browser.
- Verification history: a malformed 200 response raised an unhandled rejection and left the status stuck; it now shows the localised error (this also removes the 4 unhandled rejections the M3 baseline suite reported).
- Classes used by the scripts without any rule (`probe-pre`, `probe-part`, `role-chip`, `rp-search`, `picker-value`) are now styled.

**Unchanged:** database (no migration), API, translations, M5b / M5c, `minister_foreign`, `government_role`.

## M3 — names instead of IDs; searchable verification history
**Added**
- Migration `0016` (additive): `verification_log_events.discord_username / discord_display_name / search_key` (length CHECKs), SQL function `aon_search_norm`, trigger `verification_log_search_key_bi`, indexes `verification_log_history_idx`, `_member_idx`, `_player_idx`.
- `@aon/core`: `normalizeSearch`, `parseSearchQuery`, `escapeLike`, `buildSearchKey`, `auditTargetKind`, `shortId`.
- `@aon/db`: `searchVerificationHistory` (keyset pagination, filters, whitelist payload), `getVerificationHistoryEvent`, `playerNamesForGuild`, `discordUsersKnownToGuild`; `enqueueVerificationEvent` records Discord names.
- `@aon/web`: `GET /api/guilds/:g/names`, `GET /api/guilds/:g/verification/history[/:eventId]`, quiet `userInfo` Discord lookup, `targetKind` on audit rows; verification history card; localised audit action labels.
- Bot: Discord username / display name of the caller are captured from the interaction and stored with verification events.
- `docs/M3_NAMES_AND_HISTORY.md`.

**Changed**
- Raw ids replaced by names on Players, Role mappings, Sync errors, Audit, Overview, Verification, Proxy countries, the staff log embed and 7 bot messages (AR + EN); unresolvable names show a localised fallback plus the id.
- Entity pickers use the shared Arabic-aware normaliser.

**Unchanged on purpose**: `minister_foreign`, `government_role`, M5b specification, all M1–M2b behaviour.

## M2b — verification log channel + durable outbox; shared sync-result embeds; general Ministers role; Dashboard Discord reliability fix
**Added**
- Migration `0014` (additive): `guilds.verification_log_enabled / verification_log_channel_id` (CHECKs: enabled needs a channel, id format), table `verification_log_events` (event history AND outbox: status, attempts, `next_attempt_at`, lease, last error, message id; no code / hash column; unique `(guild, attempt, kind)` for idempotency). Existing servers: log disabled, behaviour unchanged.
- `@aon/db`: `setVerificationLog` (guild lock; channel must differ from the ticket panel channel, both directions via `PanelChannelIsLogChannelError`), outbox repository (`enqueueVerificationEvent`, `claimDueVerificationEvents` with lease + per-server cap, `markEvent*`, `requeueFailedEvents`, `getOutboxSummary`, `pruneVerificationEvents`), `GlobalLink.verifiedInGuild`.
- `@aon/sync` `verification-log.ts`: `recordVerificationEvent` (never throws), `deliverDueVerificationEvents` (backoff 30 s ... 6 h, 7 attempts, permanent vs transient classification reusing `classifyDiscordError`, rate limit delays only that server), `sendVerificationLogTest`.
- Bot: events `verified` / `activated` / `locked` recorded from the real ticket flow (Discord nonce for duplicate suppression); discord.js sink with channel-ownership and permission checks; in-process worker (15 s + wake-up) with 90-day retention; AR / EN log embeds; `onVerificationEvent` hook.
- Dashboard *Verification*: **Verification log** card (toggle, channel picker, delivery status, test message that reports the exact missing permission); API `GET|PUT /api/guilds/:g/verification/log`, `POST .../log/test` (5 per minute per server).
- Shared sync-result embeds (`bot/src/sync-embed.ts`, `embed-kit.ts`): `/sync all`, `/sync me`, the link-confirmation note and both verification success replies now send an embed (status, totals, updated / unchanged / partial / failed / skipped / not processed, roles added / removed, blocked members, error and reason breakdowns, RTL-anchored Arabic, Discord limits enforced). `sendWithEmbedFallback` re-sends the ORIGINAL plain sentence if the embed is invalid or refused. Public / ephemeral behaviour unchanged.
- Migration `0015` (additive): role kind `ministers` (one per server); `@aon/core` `MINISTERIAL_OFFICES`, `isMinisterialOffice`, `MINISTRY_KIND_OFFICE`. A player holding at least one ministerial office gets `Ministers` in addition to the ministry role; leaving one ministry keeps it, leaving the last removes it; unreadable / incomplete / empty rosters and unrecognised offices never remove anything; the same Discord role cannot be both `Ministers` and a ministry role. Roster mapper knows `ministerForeignAffairs`; profile mapper also reads `roles.offices` when top-level `offices` is absent. Dashboard: AR / EN labels, `Ministers` in the country group.
- Docs: `docs/INVESTIGATIONS_M2b.md` (Dashboard errors, scalability, Ministers, M5b / Prestige), `docs/VERIFICATION.md`, `docs/ROADMAP.md` (status, section 10).
**Changed**
- Dashboard reliability (`web/src/discord.ts`, `app.ts`): single in-flight request per route / session, one bounded retry (429 / 5xx / timeout / network), last-known-good fallback only on transient failure (bot reads < 5 min, user guild list < 2 min), 3 s fresh cache, `botTopRolePosition` reuses the roles read, every failure classified + logged (no token) + returned as `reason` in the 503 body; reason-specific AR / EN messages.
- `minister_foreign` no longer requires an administrator-typed game value (default code `ministerForeignAffairs`; its absence is used for removal only after the roster has shown that code); the dashboard no longer insists on a value for it.
- `/sync` and verification replies carry an embed; four existing assertions were updated from `reply.content` to `reply.fallback` (the original sentence) plus an embed check: `bot/test/handlers.test.ts` (3), `bot/test/verification.test.ts` (1). `web/test/ui.test.ts` expectations updated for the `ministers` kind and the Foreign Affairs value; `db/test/migrate.test.ts` migration lists extended.
**Not changed / not started:** M3, M4, M5b (specification preserved), M5c; no hosting or infrastructure change. **Nothing was verified against live Discord, the live game API, a real browser or production.**

## M2a — optional "Unverified" role removal after a successful verification
**Added**
- Migration `0013` (additive): `guilds.unverified_role_enabled boolean NOT NULL DEFAULT false`, `guilds.unverified_role_id text`, CHECKs (enabled needs a role; id format). Existing servers: disabled, behaviour unchanged.
- `@aon/db`: `setUnverifiedRole` (under the guild lock), `roleIsManagedByBot`; `GuildConfig.unverifiedRoleEnabled / unverifiedRoleId`. Once enabled, the role is reserved: `addRoleMapping`, `setProxyCountry`, `setIdentityRole`, `setEntityMemberRole`, `setBuildRoles` and `saveLadder` refuse it (`ROLE_CONFLICT`); enabling a role that is already managed is refused.
- `@aon/sync`: `removeUnverifiedRole` (reuses `classifyDiscordError`): removes only the configured role, only when the role synchronisation completed, only if the member holds it and the bot can remove it; never a role the bot manages; one retry for rate limits / transient errors; never throws; audited (`verification.unverified_removed`, `_removal_skipped`, `_removal_failed`; settings change: `verification.unverified_role.set`).
- Bot: `verification.ts` runs it after the role synchronisation at both success points (new verification, existing global link activated in this server). The reply text is unchanged.
- Dashboard *Verification*: toggle + searchable role picker, warnings, AR / EN; API `PUT /api/guilds/:g/verification/unverified-role` (422 `role_invalid` / `role_required` / `role_not_removable`, 409 `role_conflict`, 503 when Discord is unavailable); `GET .../verification` includes the setting.
- Docs: `docs/VERIFICATION.md` section; `docs/ROADMAP.md` 5.6 / 5.7 (M5a evidence: skill data confirmed, groups, cost schedule, rule, Prestige open point) and section 9 (sync-result embeds placed in M2b).
**Tests:** db (setting, both directions of role exclusivity, migration upgrade, PG16 race), sync `unverified.test.ts` (10), bot `unverified-flow.test.ts` (7, real ticket flow), web API (4) and jsdom (2).
**Unchanged:** Delivery A, Delivery B, M1, M1.1 behaviour; no existing test needed changing.

## M1.1 — strict one-party / one-unit membership; read-only API data probe (M5a)
**Changed**
- Sync (`member-sync.ts`): `enforceOneMembershipRole` — if more than one DIFFERENT Discord role of a membership family (party: `party_member` + `country_party_member`; unit: `unit_member` + `country_unit_member`; mappings with a game reference) would qualify at once, none is granted, nothing is removed, `membership_conflict:<family>` is reported. Roles of entities the player is not in stay "not qualifies" and are removed as before.
- Sync: before WRITING a membership role change the profile is re-read once; if party / unit membership differs, the plan is recomputed from the fresh data (`rechecked`); a failed re-read keeps the first read (`profile_recheck` lookup). Runs without a membership change make no extra request.
- Mapping writers (`addRoleMapping`, `setEntityMemberRole`) refuse a second membership role for one party / unit across the generic and country kinds (`ROLE_ENTITY_DUPLICATE`, HTTP 409 `role_entity_duplicate`, AR/EN message); re-saving the identical mapping stays idempotent; dedicated party / unit servers (no game reference) are unchanged. No migration.
**Added**
- `@aon/core`: `MEMBERSHIP_FAMILIES`, `membershipFamilyOf`, `describeShape` (pure shape describer; never copies strings).
- Read-only API data probe (roadmap M5a): `AonClient.playerRaw`, `GET /api/guilds/:g/diagnostics/api-shape` (own linked account only, audited), Diagnostics page card with copy-to-clipboard JSON; AR/EN.
**Tests:** new `sync/test/strict-membership.test.ts` (two exhaustive matrices of 144 combinations, swap / leave / foreign / unknown, conflicts, re-check, overlapping syncs on real PG), db duplicate + concurrency tests, web API + jsdom tests, `core/test/shape.test.ts`. Updated: the M1 sync test that mapped one party through both kinds (now asserts the refusal). Fixed a flaky pre-existing test (`reconcile › two simultaneous /sync all`: now deterministic).
**Unchanged:** Delivery A, Delivery B, M1 behaviour, all migrations.

## Roadmap v3 — planning only (no code change)
- Added `docs/ROADMAP.md`: the updated complete roadmap (M1.1, M2a, M2b, M3, M4, M5a, M5b, M5c) with design, affected files, database / API changes, test plans, measurable acceptance criteria and open questions for the three new requirements: strict one-party / one-unit membership, optional Unverified-role removal after verification, skill-point based War / Economy / Hybrid classification.
- `PROJECT_STATUS.md`: pointer to the roadmap, builds row updated (the old formula is superseded; blocked on missing skill data).
- No source, test or migration file changed; Delivery A, Delivery B and M1 are untouched.

## M1 — role-system corrections: shared citizen role, per-party / per-unit membership roles, server-side country isolation
**Fixed / changed**
- **Shared citizen role.** The own-country citizen role and proxy-country roles (any number) may now be the same Discord role (previously refused in `addRoleMapping`, `setProxyCountry` and by a unique index). Still refused: a proxy role that is a party / unit / president / leader / owner role, a military-rank role, or the citizen role of another specific country. Synchronisation already merged rules that point at one role (qualifies > unknown > not-qualifies); new tests prove grant / removal / nationality changes / unreadable data.
- **Party membership is now ONE ROLE PER PARTY**, **unit membership ONE ROLE PER UNIT** (`country_party_member` / `country_unit_member` rows now carry the party / unit id in `game_ref`). **Party President, Unit Leader and Unit Owner stay one shared role each.** Evaluated independently; a player can hold membership + leader + owner at once. Commander (profile role) and owner (`ownerId`) remain separate.
- **Country isolation enforced on the server.** New `GET /api/guilds/:g/country-entities/:party|unit` (the server's own country only; a browser-supplied `countryId` is refused; units must have `countryId` equal to the server's country). Saving a role re-checks that the party / unit is in the country's list. `POST /mappings` applies the same check to country servers (`party_member|party_leader|unit_member|unit_leader` with a `gameRef`). The setup-time `/entities` lookup and `/game/units` no longer return units of a different country.
- Sync: a membership role is granted only when the player is in THAT party / unit and the country's list proves it belongs to the country; a mapping to an entity that is not in the (complete) country list never grants and is removed; incomplete lists never remove.
**Added**
- Migration `0012` (additive, no row changed or deleted): replaces the indexes `role_mappings_one_per_identity` and `role_mappings_identity_proxy_role_unique` with narrower ones (one row per shared kind; one row per party / unit; identity roles never reuse a role among themselves; proxy roles deliberately not in that index) and a `NOT VALID` check requiring `game_ref` for new membership rows. Legacy "any party / any unit" rows are kept, ignored by sync, flagged in the dashboard and removable.
- `@aon/db`: `setEntityMemberRole`, `removeEntityMemberRole`, `listEntityMemberRoles`. `@aon/core`: `SHARED_IDENTITY_KINDS`, `ENTITY_MEMBER_KINDS`.
- API: `GET /api/guilds/:g/entity-roles`, `PUT|DELETE /api/guilds/:g/entity-roles/:party|unit/:entityId` (`legacy` removes the old general row). `identity-roles` now handles the three shared kinds only (membership kinds answer 422).
- Dashboard *Country roles*: party and unit membership cards (searchable scoped selector with name + logo / initials, role picker, change, remove, legacy notice), shared-roles card reduced to president / leader / owner; Arabic + English; proxy role picker no longer blocks the citizen role.
**Test changes to existing tests** (the model changed on purpose): db `proxy-identity-admin` (shared citizen role replaces the "dedicated proxy role" assertions; membership kinds no longer set through `setIdentityRole`; a rank insert that silently failed because of wrong column names is now real), db `migrate` (migration list), sync `proxy-identity` (party / unit sections rewritten), web `phase2-api` / `phase2-ui` (three shared kinds). New: db migration-upgrade test with legacy rows, entity-role repo + concurrency tests, sync shared-citizen tests, web `entity-roles-api.test.ts`, jsdom tests for the new cards.
**Unchanged:** Delivery A (verification panel), global linking, company-name verification, ticket flow, dedicated party / unit server mappings, trusted administrators.

## Delivery B — proxy countries, country-wide party/unit roles, pickers, trusted bot administrators, concurrency fix
**Added**
- **Proxy countries** (dashboard page *Country roles*): add several, pick each country from the game's list, one dedicated Discord role per country, edit and remove. Synchronisation gives the proxy role to players whose current nationality is a proxy country; they are never given the citizen role; nothing is removed when a lookup fails.
- **Country-wide roles** for country servers: Party Member, Party President, Unit Member, Unit Leader, Unit Owner. A party/unit counts only if it belongs to the server's country (from the country's own lists); nationality is never used for units, so an Egyptian in a foreign unit gets nothing. Separate from the per-party / per-unit roles of party and unit servers.
- **Role picker** (name + real Discord colour, search, keyboard, blocked roles disabled) replacing the native role dropdowns on every page; entity pickers show a unit logo when the API gives an https one, otherwise initials.
- **Trusted bot administrators** (dashboard page *Bot administrators*): chosen roles may manage the bot in the dashboard and slash commands without any Discord permission. They may not change the trusted roles, the server type/country/party/unit, or release the country. All changes audited.
- Migration `0011` (additive): new role kinds, indexes for the new kinds, table `bot_admin_roles`.
**Fixed**
- Mapping writes and server-type changes now take the same guild row lock and re-check the kind against the server type inside the transaction (a concurrent update could previously bypass the type restriction). Proven on PostgreSQL 16.
- Entity picker: switching the country filter now discards in-flight requests.
- A literal "null" no longer appears on the Overview page or in the panel status row (null children were passed to `replaceChildren`).
- The language switch keeps an unsaved role choice (needed because the role picker is not a native control).
**Changed**
- `addRoleMapping` refuses proxy/identity kinds (they use their own replace-semantics functions) and kinds the server type does not allow.
- Slash-command "not allowed" message mentions the trusted bot-administrator role.
**Unchanged:** Delivery A (verification panel), global linking, company-name verification, the ticket flow.

## Delivery A — customizable verification ticket panel, publishable from the dashboard
**Added**
- Panel settings (title, description, colour, footer, thumbnail link, button text/emoji/colour, default-text language), stored per server in `verification_panels` (migration `0010`, additive).
- Dashboard: panel editor with live preview, save, reset, publish / update / post-as-new, status ("published in #channel", "up to date" or "changed since publishing", link to the message). Arabic + English, RTL.
- API: `GET/PUT /api/guilds/:g/verification/panel`, `POST .../panel/publish`.
- `@aon/core` `panel.ts` (validation, defaults, fingerprint), `@aon/db` `panel-repo.ts`, `@aon/sync` `panel.ts` (one publish service), `@aon/bot` `panel-publisher.ts` (discord.js adapter).
**Changed**
- `/admin verify-panel` now runs the same service as the dashboard (edits the existing message instead of posting a duplicate). The bot's `postPanel` hook is replaced by `panelPublisher`; messages `vt_panel`/`vt_open_btn` removed (defaults live in core); new `vt_panel_updated/busy/perms`.
- Verification page: the channel hint no longer tells admins to run a slash command.
**Fixed (found by the new tests)**
- Removing an old panel from a channel that no longer exists is silent instead of an error.
- A failed/malformed panel response can no longer break the rest of the Verification page.
**Unchanged:** global linking, company-name verification, ticket flow and its security checks, every other dashboard page.

# CHANGELOG — Phase 1: global account linking + company-name verification tickets

**Base:** the repository as uploaded after the dashboard hotfix (`AoN-role-bot-main (2).zip`; it has no `.git`, so no commit hash can be stated — please note your current commit when you apply this). **Migration:** `0009_global_links_verification.sql` runs automatically at bot start (forward-only, additive, preserves every existing link; conflicts are unlinked with an audit event, never deleted). No new environment variables. After deploying, re-register slash commands (the bot does this at start) so `/verify` and `/admin verify-panel` appear.

## What it does
* **Global links.** `global_links` (unique per Discord user and per game account, enforced by partial unique indexes) is the identity. Per-server `account_links` rows stay for sync state; a DB trigger forbids an active one that disagrees with the global link. Verify once; in another server the link is created on the member's first explicit use (`/sync me`, `/profile`, `/link-status`, `/verify`, panel button) with no second ownership check.
* **Company-name verification.** Ticket shows a one-time code `AON-XXXXXXXXXX`; the member puts it in the name of one of their own companies; **Check verification** reads `GET /players/{id}/companies?limit=50&offset=N` (paginated) and looks for the code. Only a hash of the code is stored; 30-minute expiry; 10 checks / 20 s apart / 8 tickets per day; owner-only buttons; double-click and cross-member races produce exactly one link (tested). `/link` is now an alias of `/verify`; the name-only claim is removed.
* **Ticket UX (AR/EN):** panel with *Open verification ticket*, name modal, instructions + code, *Check verification*, *New code*, *Close ticket*, clear messages for success / wrong code / expired / locked / API down / unreadable data / already linked.
* **Dashboard:** new **Verification** tab: channel selector (validated against Discord: text channels of this server only), 30-day statistics, linked members by method, recent attempts. `/admin verify-panel` posts the panel into that channel.
* **Admin/operator controls:** server `/admin unlink` is server-level; `/unlink` by the member ends the link everywhere; a proven link cannot be broken by `/force link` (409 `global_conflict`); a real proof replaces an unproven (legacy/staff/forced) link and strips the old claimant's roles; operator recovery `scripts/recover-link.ts` (reason mandatory, audited).
* Design, decisions and limits: `docs/VERIFICATION.md`. Checklist: `PROJECT_STATUS.md`.

## Existing behaviour changed (on purpose)
* A game account can no longer be linked to different Discord users in different servers, and one Discord user can no longer hold different accounts in different servers. Existing conflicting links are resolved by migration 0009 (strongest/oldest kept; the others set to `unlinked` + audit `link.migration_conflict_unlinked`; roles they granted stay until removed by hand).
* Old name-only links stay valid, marked `legacy_unverified`, until the real owner verifies (then they are replaced) .
* `forceLink` returns `displaced` and may refuse with `GLOBAL_CONFLICT`; the member's own `/unlink` is global.
* Five existing tests were rewritten for these rules (db: direct-link independence per guild, relink after unlink, force-link result, migration lists; sync: cross-guild test now uses one member in two servers; bot: the removed name-only `/link` tests replaced by ticket-flow tests; web: nav count 9→10).
* Also fixed: a cooldown map treated a clock moving backwards as "on cooldown".
* Includes the one-file typing fix for `dashboard-resilience.test.ts` from the previous message (already in this file; do not apply that ZIP separately).

## Tests actually run (sandbox)
| Suite | Backend | Result |
|---|---|---|
| `tsc --noEmit` core, client, db, sync, bot, web | – | all exit 0 |
| core (91) · client (66) | pure | all passed |
| db (107) | PGlite | 107 passed |
| db (107) | **real PostgreSQL 16** | 107 passed (incl. concurrency/race tests, migration with conflicting legacy data) |
| sync (81) | PGlite and PostgreSQL 16 | 81 passed on both |
| bot (90, mocked Discord and game API) | PGlite and PostgreSQL 16 | 90 passed on both |
| web API/auth/setup/verification/resilience (115) + UI (72, jsdom) | PGlite | 187 passed |
| web API/auth/setup/verification (102) | PostgreSQL 16 | 102 passed |

**Not run:** real Discord (the discord.js adapters `interactions.ts`/`main.ts` and the panel/modal were never exercised against Discord), the live game API, a real browser, the production host, Docker, your production database.

## Known limitations and unverified assumptions
* **The `/players/{id}/companies` response shape is unverified** (free-form in the OpenAPI file, no sample). Parsing is strict and fails closed; see `docs/VERIFICATION.md`. Run `scripts/probe-api.sh` and send `api-samples/player_companies.json` to confirm.
* Whether companies can be renamed freely in the game (length/characters) is assumed; the code is 14 characters.
* Per-server link on first explicit use, not on join (no privileged intent).
* No interactive admin review queue yet (history + force/unlink + operator script).

## Changed / new files
New: `docs/VERIFICATION.md`, `scripts/recover-link.ts`, `packages/db/migrations/0009_global_links_verification.sql`, `packages/db/src/{global-links-repo,verification-repo}.ts`, `packages/core/src/verification.ts`, `packages/bot/src/{verification,shared}.ts`, tests: `core/test/verification.test.ts`, `aon-client/test/companies.test.ts`, `db/test/verification.test.ts`, `bot/test/verification.test.ts`, `web/test/verification-api.test.ts`.
Modified: `PROJECT_STATUS.md`, `docs/LINKING.md`, `scripts/probe-api.sh`, `core/src/index.ts`, `aon-client/src/{client,mappers}.ts`, `db/src/{guild-repo,index,links-repo}.ts`, `bot/src/{commands,handlers,interactions,main,messages}.ts`, `web/src/{app,discord}.ts`, `web/public/{app,common,i18n}.js`, tests `bot/test/{bot-harness,handlers.test}.ts`, `db/test/{features,migrate,repos}.test.ts`, `sync/test/guild-sync.test.ts`, `web/test/{dashboard-resilience,harness,ui}.test.ts`.

---

# CHANGELOG — Incident fix: `/app` stuck on the loading skeleton (hotfix, front-end only)

**Base:** the uploaded `AoN-role-bot-main.zip` (it contains no `.git` metadata, so the exact commit could not be read from it; the files match Delivery 2 + Delivery 4 with Delivery 3's three front-end files missing). Extract over the project. **No migration, no new environment variable, no backend change, no files deleted.** Restart is not required (static files), but browsers may keep the old scripts for up to 5 minutes (`cache-control: max-age=300`) — hard-refresh once.

## Root cause (confirmed in the repository, not yet confirmed on the live host)
`packages/web/public/common.js`, `landing.html` and `landing.js` were still the **Delivery 2** versions, while `app.js`, `app.css`, `app.html` and `i18n.js` were the **Delivery 4** versions. Delivery 4 requires Delivery 3 ("Prerequisite" in its changelog), and Delivery 3's `common.js` is the file that defines `window.AON.icon` / `paintIcons` and the `aon:lang-before` event. Without it `app.js` runs `icon('server')` → `TypeError: icon is not a function` inside `route()`, which had no error handling, so the three-bar loading skeleton painted by `route()` was never replaced. The landing page keeps working because the Delivery 2 landing files are self-consistent. `/api/session` succeeds first, which is why the user is "logged in" yet sees nothing. The Discord bot is unaffected (separate code path).
Evidence: `Object.keys(window.AON)` after loading the repo's `i18n.js` + `common.js` was `t,el,applyLang,setLang,getLang,toggleTheme,fmtNum,fmtDate` (no `icon`, no `paintIcons`); with the old `common.js` the repo's own tests "renders grouped sidebar navigation with icons…" and "landing page > has the two primary actions…" fail.

## What changed
- `common.js` restored/rewritten to the Delivery 3 contract: inline SVG icons (`createElementNS`, no markup strings; unknown names fall back to a dot), `paintIcons()`, `data-i18n-aria`, `aon:lang-before` / `aon:lang` events around a language switch, **no theme toggle** (single dark theme). `landing.html` / `landing.js` rebuilt for the Delivery 3/4 design using the dictionary keys and CSS that already ship (hero, features, three server types, steps, safety, FAQ, closing call to action; credit "Developed by AbuDujana" static English text). No alliance / ticket / proxy / nickname claims.
- `app.js` hardening (so no future failure can look like "loading forever"): every API call has a 20 s timeout (`timeout` vs `network` distinguished); the session check is time-boxed; `route()` and page rendering catch exceptions; failures show a localized message with a **Retry** button; a malformed guild-list response is treated as an error. 401 still redirects to `/auth/login` — authentication, CSRF and guild isolation are untouched.
- `i18n.js`: `e_network`, `e_timeout`, `e_server`, `retry` in Arabic and English (key parity kept).
- New `packages/web/test/dashboard-resilience.test.ts` (11 tests).

## Tests actually run (sandbox; fake Discord/game, in-memory PGlite database; **no real Postgres, no real browser, no production access**)
- `@aon/web` `tsc --noEmit`: 0 errors.
- `@aon/web` `ui.test.ts`: 72/72. `api.test.ts` + `auth.test.ts` + `setup.test.ts`: 97/97. New `dashboard-resilience.test.ts`: 11/11 (empty account, one server, 503 + Retry recovery, hanging API timeout, hanging session, network error, malformed body, AR/EN error text, script-contract regression).
- Negative check: with the old `common.js` the two tests named above fail.
- The default multi-file `vitest run` crashed the worker in this sandbox ("Worker exited unexpectedly" after 20 tests); the same files pass with `--pool=forks --poolOptions.forks.singleFork=true`. Treated as a sandbox limitation, not investigated.
- **Not run:** other packages (untouched), real PostgreSQL, real Chromium, real Discord OAuth, the live site, Docker.

## Not done / still to verify on the live host
- Production commit, startup command, logs, OAuth redirect URI and environment variables could not be inspected (no access). See the report for the manual checks.
- Phase 2 (regression audit, role-mapping lock, picker stale requests) and Phase 3 have **not** been started; they wait for confirmation that `/app` works in production.

## Changed / new files
Modified: `packages/web/public/common.js`, `landing.html`, `landing.js`, `app.js`, `i18n.js`, `CHANGELOG.md`
New: `packages/web/test/dashboard-resilience.test.ts`

---

# CHANGELOG — Delivery 4: Phase 3 — type-driven setup, searchable selectors, country reservation

**Prerequisite:** Delivery 3 (Phase 2) must already be applied: this ZIP contains full replacements of `app.css`, `app.html`, `app.js`, `i18n.js` and `ui.test.ts`, which build on Delivery 3.
Base used for this delivery: repository `4b5f4da736ba4479de29e61afbe697fcd8059d4b` **plus the complete Delivery 3 ZIP** (GitHub `main` was still `4b5f4da` when this was prepared). Delivery 3 itself was not modified; no Phase 2 and Phase 3 changes are mixed in the changed-files list below.
Extract over the project. **No files are deleted.** One new forward-only migration (`0008`) runs automatically at startup.

## Migration 0008_country_reservation.sql
Creates `country_reservations` (PK `guild_id`, unique `lower(country_id)`), a trigger on `guilds` that maintains it atomically, and back-fills it from existing **country**-type servers (oldest wins; duplicates are left untouched and flagged in the dashboard, nothing is deleted). Idempotent on restart. See `docs/SETUP_AND_RESERVATION.md` for the model, the duplicate-finding query and the unverified API assumptions.

## Complete and verified
- **Server types**: General / Country / Party / Military unit; Alliance not offered, legacy alliance data preserved. One rules table (`@aon/core` `community.ts`) decides role kinds and modules; the API rejects mappings the type does not offer (`kind_not_allowed_for_type`) and the roles page only lists allowed kinds.
- **Type change safety**: refused with the exact list of affected mappings until explicitly confirmed (dialog with acknowledgement tick, focus trap, Escape/Cancel change nothing); on confirmation the mappings are removed in the same DB transaction (locked, audited). Build-role and legacy alliance mappings are never removed. Switched-off modules are reported.
- **Searchable selectors** (`picker.js`, new): accessible combobox (label, listbox, `aria-activedescendant`, live status, arrow/Home/End/Enter/Escape), server-side search and pagination ("Show more"), loading / empty / error+retry / rate-limit / "unrecognised response" states, manual-ID fallback, selected item shown by **name**, raw IDs never listed, stale searches ignored. Country, party (needs a country filter) and unit (country list, or the game's search with 2+ characters).
- **Country reservation**: database-enforced (see migration), atomic with the settings update (a failed claim rolls back the whole save), case-insensitive, country-type only, audited (`country.reserved` / `country.released`), explicit authorized release (`DELETE /api/guilds/:id/country`), saving an empty country is refused, the other server is never identified in any response. The dashboard states that a reservation is not proof of in-game authority and shows the support contact (`abudujana15`) on conflict.
- Quality: design system, RTL/LTR and the language-switch state restore keep working (the restore now follows a restored type change that rebuilds the form); dialogs now trap focus (closes a Phase 2 limitation); `[hidden]` always wins in CSS; Arabic and English strings are in parity (418 keys each).

## Tests actually run
- `tsc --noEmit`: core, db, aon-client, sync, bot, web: 0 errors.
- **Real PostgreSQL 16 (installed in the sandbox)**: `@aon/db` 91/91 (75 existing + 16 new: uniqueness, case-insensitivity, atomic rollback, true concurrent claims, legacy-duplicate migration, authorized release, cascade, type-change protection); `@aon/web` 169/169; `@aon/core` 85/85; `@aon/client` 60/60; `@aon/bot` 84/84; `@aon/sync` 81/81 (one earlier run showed a single failure in "two simultaneous /sync all"; it passed 3 of 3 re-runs and on the unmodified baseline; not reproduced, treated as a flake, not investigated further).
- **PGlite (the default `npm test` backend)**: `@aon/db` 91/91 and `@aon/web` 169/169.
- **Real Chromium against the real app** (real routes and database; fake Discord/game): keyboard selection of a country, save, reservation shown; a second server gets the 409 conflict message and nothing is saved; type change shows the dialog, Escape keeps everything, confirmation removes only the incompatible mapping and releases the reservation; mobile (390 px, Arabic) has no horizontal overflow. Screenshots reviewed; they found the "ID" label, the stray empty bar and the premature "no results" text, all fixed.
- Test infrastructure fix: DB test helpers now close each real-PostgreSQL pool and drop its database after every test (a long run used to exhaust the server's connection limit).

## Unverified API assumptions (isolated, never presented as confirmed)
`GET /countries` shape; `GET /units?search=` response shape; `GET /parties/{id}` and `/units/{id}` name field. Each degrades to "name unavailable" or the manual-ID fallback. No flag/image is shown (no verified field; unit `logoUrl` is null in the only sample and its host would be blocked by the CSP).

## Manual deployment steps
None required: migration 0008 runs at startup. After deploying, run the duplicate query from `docs/SETUP_AND_RESERVATION.md` to see servers that already shared a country; the oldest keeps the reservation, the others see a notice.

## Not done / limitations
- The `unit_owner` kind, a dedicated treasurer/council kind, proxy citizens, ticket verification, nickname sync, rank/player/audit/diagnostics redesign and the profile designer are later phases.
- A *general*-type server may store a country (needed for government roles) without reserving it; only country-type servers reserve. Say if general servers should be blocked from using a reserved country's government roles.
- No owner-only override and no automatic DM/dispute workflow exists (only the documented contact).
- Names shown by the selectors for the unverified sources depend on the real response shape; if it differs the dashboard falls back to manual ID entry.
- Not run: live Discord, the live game API, Docker, Firefox/Safari, screen readers.

## Changed / new files
New: `docs/SETUP_AND_RESERVATION.md`, `packages/core/src/community.ts`, `packages/core/test/community.test.ts`, `packages/db/migrations/0008_country_reservation.sql`, `packages/db/test/reservation.test.ts`, `packages/aon-client/test/entities.test.ts`, `packages/web/public/picker.js`, `packages/web/test/setup.test.ts`
Modified: `packages/core/src/index.ts`, `packages/db/src/guild-repo.ts`, `packages/db/test/helpers.ts`, `packages/db/test/migrate.test.ts`, `packages/aon-client/src/mappers.ts`, `packages/aon-client/src/client.ts`, `packages/web/src/app.ts`, `packages/web/public/app.css`, `app.html`, `app.js`, `i18n.js`, `packages/web/test/harness.ts`, `packages/web/test/ui.test.ts`, `CHANGELOG.md`

---

# CHANGELOG — Delivery 3: Phase 2 — design system, landing page, dashboard shell

Base: repository `Shahbour2000/AoN-role-bot` at commit `4b5f4da` (Delivery 2 applied). Extract over it. **No files deleted, no migration, no new environment variable, no backend change** (front-end only: `packages/web/public/*` + its tests).
Verified before starting: Delivery 2 changes present; Phase 1 (build roles, migration 0007, `/builds` routes, branding) intact; `SERVER_PORT` handling untouched.

## Complete and verified
- **Design system** (`app.css`, rewritten): dark premium theme (navy/near-black, electric blue, violet, cyan accents), tokens, buttons, cards, stat cards, badges, callouts, forms, tables (always scroll inside their container), dialogs, toasts, skeletons. Logical CSS properties only; no inline styles, no remote assets. The light theme and its toggle were **removed** (single dark theme, per the brief). Every existing page inherits the new look through the same class names.
- **Landing page** (`landing.html/js`): hero with logo and glow, "Open dashboard" / "Add to Discord" actions (invite URL from `/api/public` applied to both buttons), features, server types, getting started, safety/permissions, FAQ, closing CTA. It only describes what exists today (no tickets, proxy citizens, nicknames, alliances).
- **App shell** (`app.html`, `app.js`): sidebar with grouped, icon navigation (General / Roles / Community / Operations), server switcher (current server + other installed servers + "all servers"), page header with title and one-line description, top bar, footer. Mobile/tablet (<1024 px): off-canvas drawer with scrim, Escape and navigation close it, `aria-expanded` maintained. Routes (`#/g/<id>/<tab>`), OAuth, API calls and page logic are unchanged.
- **Language switching keeps state** (previously a switch re-rendered the page and discarded unsaved input): the app captures form controls, open `<details>`, focus and scroll before the switch and restores them afterwards; server and tab stay in the URL. A switch never saves anything.
- **Localization**: new `i18n.js` sections (shell, landing, per-page descriptions, job statuses); Arabic and English have identical keys/placeholders (357 each); icons are built with `createElementNS`, so no markup strings. Overview shows translated job statuses (it showed raw `succeeded` before).
- **Credit**: `Developed by AbuDujana` is static English text in both HTML files (survives without JS) and the dictionary value is the same English string in Arabic and English (the Arabic dictionary used to translate it).
- Accessibility: skip link, focus rings, labelled controls, reduced-motion support.
- Concise copy: alliance wording removed from the landing page; hero/feature/page descriptions rewritten short.

## Tests actually run
- `@aon/web` (vitest, jsdom, real backend with in-memory Postgres): **128 passed** (114 before + 14 new: shell nav/switcher/drawer, language-state preservation, landing behaviour, credit, design-system static checks). `tsc --noEmit` on `@aon/web`: 0 errors.
- **Real browser (headless Chromium) screenshots** of landing (AR/EN, 1366 and 390 px), dashboard overview (AR/EN, desktop and mobile), setup (820 px), server list, and the open mobile drawer, against the real `public/` files with a mocked API. They found and I fixed: RTL drawer would not open (CSS specificity), hard-cut hero arc, orphan headline word, orphan feature row, off-centre hero logo, three-row mobile header, English server names truncated at the wrong end in RTL. Document width equalled viewport width in every capture (no horizontal overflow).
- Not run: other packages (not touched), real Discord OAuth, real API, Docker, real PostgreSQL, Safari/Firefox, a screen reader.

## Known limitations / not done in this delivery
- Individual pages (setup, roles, ranks, players, sync, audit, diagnostics) were **restyled through the shared components but not redesigned or reorganised**; only overview got stat cards. Setup still uses raw ID text boxes (next phase: searchable selectors).
- Language-switch restore matches controls by position and only when the page structure is unchanged; transient state not held in form controls (e.g. an in-progress drag) is not restored. An open modal stays in its old language until closed.
- Dialogs have `role="dialog"` but no focus trap yet.
- Screenshots used system fonts of the sandbox; Arabic glyph shaping in your browsers may differ slightly.
- The unused dictionary keys for the old alliance wording and theme toggle remain (harmless).

## Changed files
`packages/web/public/app.css`, `app.html`, `app.js`, `common.js`, `i18n.js`, `landing.html`, `landing.js`, `packages/web/test/ui.test.ts`, `CHANGELOG.md`

---

# CHANGELOG — Delivery 2: audit + alliance/country-name corrections

Base: repository `Shahbour2000/AoN-role-bot` at commit `5d36246`. Extract over it; **no files are deleted**. No migration, no new environment variable, no manual step.
This is a small, verified correction delivery. **The large redesign / verification / proxy / reservation / designer work is NOT in this ZIP and is not started** (see docs/AUDIT.md).

## Complete and verified (by tests listed below)
- **Alliance is no longer offered in setup.** The type selector now lists General / Country / Party / Military unit; the disabled "alliance" module checkbox, the
  "alliance not available yet" notes and the alliance group in the role-mapping selector are gone. A guild that already stores `alliance` shows it only as a
  disabled, localized **Closed** option (`مغلق` / `Closed`). Data and backend code are untouched. This also removes the frontend/backend mismatch (saving failed
  because the API rejects `alliance`).
- **`/profile` never shows a country ID.** It shows the country **name** when it can be resolved and omits the row otherwise (name is escaped and clipped).
  `AonClient.countryName(id)` resolves it from `GET /countries` with a 6 h cache and serves the stale cache on failure.
- Audit document `docs/AUDIT.md` (findings, evidence limits, requirements checklist).

## Not done / limitations (honest)
- **Country flag: not implemented.** `GET /countries` has never been sampled; no verified flag/ISO field exists. The name extractor (`extractCountryNames`) is
  **tolerant and UNVERIFIED** (array or `{countries:[{id,name}]}`); if the real shape differs the country row is simply omitted. Please send one real
  `GET /countries` response.
- **War/Eco/Hybrid is unverified**: the real profile sample in the fixtures has **no `skills` array**, and the skill groups/thresholds are provisional. Behaviour is
  non-destructive (no skills → no change). Needs a real profile containing skills and your approval of the formula.
- The game API was unreachable from the sandbox: nothing was run against the live API, real Discord, a real browser, or Docker.

## Tests actually run (this session)
- `npm run typecheck` (tsc --strict, all packages): 0 errors.
- `@aon/client` (vitest): 53 passed (51 before + 2 new). `@aon/bot`: 84 passed (80 + 4 new). `@aon/web`: 114 passed (includes 1 new + 2 updated UI tests, jsdom).
- `@aon/core` (79 passed) was run before the changes, on unchanged code. `@aon/db` and `@aon/sync` were **not changed and their full run did not finish within the sandbox time limit** → not re-verified in this session.
- Not run: real PostgreSQL, real browser, live API.

## Changed / new files
- `docs/AUDIT.md` (new)
- `packages/aon-client/src/mappers.ts`, `src/client.ts`, `test/mappers.test.ts` — `extractCountryNames`, `countryName()`
- `packages/bot/src/profile-card.ts`, `src/handlers.ts`, `test/profile-card.test.ts`, `test/handlers.test.ts`, `test/bot-harness.ts` — name-only country row
- `packages/web/public/app.js`, `public/i18n.js`, `test/ui.test.ts` — alliance removal, `closed` string

---

# CHANGELOG — Phase 1: Player Build Roles (War / Eco / Hybrid) + new logo

Base: the project as last delivered (commit `1213f3f`). Extract this ZIP over it; **no files are deleted**.
If you changed `packages/bot/src/config.ts` or `packages/bot/src/main.ts` locally (e.g. for `SERVER_PORT`), merge by hand: this ZIP adds
`SERVER_PORT`-first port handling and `0.0.0.0` binding there.

## Complete (implemented and tested)
- **Shared classifier** `packages/core/src/builds.ts`: one pure function used by the bot, the sync engine, `/profile` and the tests. Formula, groups,
  thresholds and boundary rules are documented in the file header. War ≥ 60 and 15 ahead of Eco; Eco mirrors it; Hybrid both ≥ 50 and gap < 15; else
  `unclassified`; missing/invalid skills, zero `maxLevel`, duplicate codes or too few usable skills → `insufficient` (never forced).
- **Three permanent build roles per server** (War / Eco / Hybrid), independent of server type and modules. Stored per server; one Discord role per build;
  a role cannot serve two builds, nor also be a military-rank role or a mapped office role (checked in code **and** by the database).
- **Automatic assignment in the existing sync** (scheduled, manual, `/sync me`): only a definite War/Eco/Hybrid changes roles; the other two build roles are
  removed; unrelated roles are never touched; `unclassified` / `insufficient` data / failed profile requests change **nothing** (documented non-destructive policy);
  a build with no configured Discord role grants nothing and reports why; no change → no Discord call; build roles need only the profile request.
  Replacing a build role in the dashboard queues the old one for cleanup by the next complete sync.
- **Dashboard**: new **Player builds** page (three permanent entries, role picker, "not set" explanation, duplicate validation, hierarchy hint, rules in a collapsible),
  Arabic + English; overview payload reports configured builds. Alliance is no longer selectable as a server type; build rows are hidden from the ordinary mapping list.
- **API** `GET/PUT /api/guilds/:id/builds` (server-side validation against the real Discord roles of that server, sensitive roles refused, CSRF, per-guild authorization).
- **`/profile`** card shows the build (War / Economy / Hybrid + scores) only for a definite result.
- **Hosting**: `SERVER_PORT` is read first, `PORT` is the fallback; the fallback health server binds `0.0.0.0` (the dashboard server already did).
- **Logo**: the new neon-crown logo replaces the preliminary one; every variant (hero, header mark without lettering, favicons, apple-touch, bot avatar) regenerated with
  `python3 scripts/make-brand-assets.py` (source in `packages/web/public/brand/source/`). Upload `brand/bot-avatar-1024.png` to the Discord Developer Portal yourself.

## NOT done yet (later phases — nothing below is claimed as finished)
- The **Nova-inspired redesign** (new landing page, app shell, design system, responsive/RTL polish) and the **concise-copy pass**: started but not completed or tested
  in this phase, so **no redesign files are in this ZIP**; the dashboard keeps its current look. The new Player builds page uses the current styles.
- Everything from the earlier large brief that is still open: type-driven setup with searchable country/party/unit selectors, proxy countries, country reservation,
  ticket-based ownership verification, Discord nickname sync, role-mapping/ranks/players/audit/diagnostics redesign, profile-card designer and per-player messages.
- **No real browser is available here**, so mobile/RTL/overlap behaviour could only be checked with jsdom and static CSS rules, never visually.

## Unverified assumptions (please confirm)
- The `skills` array shape `{ code, level, maxLevel }` on `GET /players/{id}` is **as you described**; I could not call the live API. The War/Eco skill groups are your
  **provisional** candidate mapping (not verified against any game documentation); change `WAR_SKILLS` / `ECO_SKILLS` in `builds.ts` to change them everywhere.
- "Sufficient data" = at least 4 of 8 war skills and 2 of 4 eco skills usable (my rule; documented in the file header).

## Migration
`packages/db/migrations/0007_player_build_roles.sql` — runs automatically at startup (forward-only, checksummed). It only widens the allowed mapping kinds and adds two
partial unique indexes over the new kinds, so existing data cannot violate it. Back up the database before upgrading as usual. No environment variable added.

## Changed / new files
- `packages/core/src/builds.ts` (new), `src/index.ts`, `test/builds.test.ts` (new) — classifier + tests
- `packages/db/migrations/0007_player_build_roles.sql` (new), `src/guild-repo.ts` (build-role functions), `test/builds.test.ts` (new), `test/migrate.test.ts`
- `packages/aon-client/src/mappers.ts`, `test/mappers.test.ts` — `skills` passed through from the profile
- `packages/sync/src/member-sync.ts`, `src/guild-sync.ts`, `test/builds.test.ts` (new) — build evaluation, job details (counts only)
- `packages/web/src/app.ts`, `public/app.js`, `public/i18n.js`, `test/api.test.ts`, `test/ui.test.ts` — API, Player builds page, translations
- `packages/bot/src/profile-card.ts`, `src/config.ts`, `src/main.ts`, `test/profile-card.test.ts`, `test/misc.test.ts` — card field, `SERVER_PORT`
- `packages/web/public/brand/*` (regenerated variants + new source), `scripts/make-brand-assets.py`

## Tests actually run (this session, after a sandbox reset I rebuilt the base from the delivered ZIP and re-ran everything)
`tsc --strict`: 0 errors (the project has no bundler/build step and no separate linter).
In-process PostgreSQL (PGlite): core 79 · client 51 · db 75 · sync 102 · bot 80 · web auth 23 · web API 51 · web UI (jsdom) 39 — all passing (500 tests).
Real PostgreSQL 16.15: db 75 · sync build tests 21 · web API 51 — all passing.
Not run: real Discord, the live game API, a real browser, Docker.
