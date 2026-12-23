# Kagi usage for Stream Deck

A Stream Deck plugin that shows your [Kagi](https://kagi.com) AI usage on keys: how much you've
used against your plan's limit, how fast you're spending, and where that leaves you at renewal.

![Each action, on the Kagi yellow and the graphite background](docs/key-states.png)

## The actions

All six are in the **Kagi Usage** category.

| Action | Shows |
|---|---|
| **Kagi usage** | The amount used, a bar against the limit, the percentage and the days until renewal. The tick on the bar marks where you'd be by today at an even rate. |
| **Burn rate** | Spend per day, with a bar against the budget rate (the tick) and what you can spend per day until renewal. A short press cycles between the average since renewal, the last 7 days and the last 30 days; holding the key for half a second refreshes. |
| **Runs out** | The date the credit runs out at the average rate since renewal, on a timeline of the period. Green if it lasts beyond renewal, amber if it runs out within 30 days before (configurable), red if earlier. |
| **By renewal** | Projected spend and percentage at renewal. The bar shows spend so far, solid, and the projection, hatched. |
| **Forecast chart** | Spend over the period: actual so far, the projection to renewal and the limit, with a red dot where the projection passes it. |
| **Daily spend** | A bar for each of the last 30 days. The dashed line is the budget rate; bars above it are amber, and above twice it red. |

- Projections use the average rate since renewal. For the first 7 days of a period they would be
  mostly noise, so the forecast keys show **too early** until then.
- The 7-day and 30-day rates and the daily spend come from a history the plugin records itself:
  the last reading of each day, for up to 400 days. Until there's enough of it, those keys show
  **collecting** and how many days they have. Gaps of up to 7 days (the PC was off) are filled in
  evenly; longer ones are left out.
- Usage drops back at renewal. The history allows for that, so the rates carry on across renewal.
- Every key has a **Background** setting: Kagi yellow, or graphite for a darker deck. Both are
  checked for contrast.
- Keys refresh when they appear, when pressed, and on a timer (every 10 minutes by default).
- All the keys that use the same `kagi.exe` share one reading: one call to `kagi usage` refreshes
  every key, and calls never overlap. Adding keys doesn't add calls.
- A small dot in the corner shows that a refresh is running.
- If a refresh fails, the keys show **ERR** with the last good reading, flash the Stream Deck alert,
  and log the details.
- Works on any keypad key, including the Stream Deck + XL. It doesn't support dials.

Windows only for now.

This project isn't affiliated with Kagi Inc. or Elgato.

## Requirements

- Windows 10 or later
- Stream Deck app 7.1 or later
- **[kagi-cli](https://github.com/Microck/kagi-cli)**, set up with your Kagi session key (see below)

## 1. Install kagi-cli and give it your session key

The plugin doesn't talk to Kagi itself. It runs `kagi usage` from
[kagi-cli](https://github.com/Microck/kagi-cli) and reads its JSON output. kagi-cli is a separate
project; see its README for full details.

**Install it.** Use either kagi-cli's PowerShell installer or a release binary:

```powershell
irm https://raw.githubusercontent.com/Microck/kagi-cli/main/scripts/install.ps1 | iex
```

The installer puts `kagi.exe` in `%LOCALAPPDATA%\Programs\kagi\bin`. Add that folder to your
`PATH`, or give the plugin the full path to `kagi.exe` (see [Settings](#settings)). The plugin
runs the executable directly, without a shell, so it needs the real `kagi.exe`. A `.cmd` or
`.ps1` wrapper, such as the one some package managers create, won't work.

**Give it your session key.** `kagi usage` reads your billing page, so it needs your Kagi session
key rather than an API key. To find it:

1. Open Kagi's **Settings**.
2. Go to **Account**.
3. Under **Session Link**, click **Copy**.

Then either run the setup wizard and choose *Session Link*:

```powershell
kagi auth
```

or set it directly and check it:

```powershell
kagi auth set --session-token "https://kagi.com/search?token=..."
```

```powershell
kagi auth check
```

kagi-cli saves the key in its own config file (`~/.config/kagi-cli/config.toml`). You can also
use the `KAGI_SESSION_TOKEN` environment variable. If you do, set it as a user environment
variable and restart the Stream Deck app so that the plugin sees it.

Your session link signs you in to your Kagi account, so treat it like a password. The plugin
never reads, stores or sends it; only kagi-cli does.

**Check that it works** before going further:

```powershell
kagi usage
```

You should see JSON that includes `plan`, `ai_cost.used_usd`, `ai_cost.limit_usd` and
`next_renewal`.

> kagi-cli gets usage by reading Kagi's billing page, so a change to that page can break it until
> kagi-cli is updated. Kagi also discourages automated use of session sign-in. Keep the refresh
> interval sensible; the default is 10 minutes.

## 2. Install the plugin

1. Download
   [`com.ian.kagi-usage.streamDeckPlugin`](https://github.com/ianmacd/kagi-usage-deck/releases/latest/download/com.ian.kagi-usage.streamDeckPlugin)
   from the [latest release](https://github.com/ianmacd/kagi-usage-deck/releases/latest).
2. Double-click it, and confirm the installation in the Stream Deck app.
3. Drag the actions from the **Kagi Usage** category onto keys.

If you added `kagi.exe` to your `PATH` while the Stream Deck app was running, quit and reopen the
app so that the plugin can find it.

To build the plugin yourself instead, see [Development](#development).

## Settings

Select a key in the Stream Deck app to change these. Each key has its own settings, except the
billing period, which all the keys share.

| Setting | Actions | Default | Notes |
|---|---|---|---|
| Kagi executable | all | `kagi.exe` | A bare name is looked up on `PATH`. You can use a full path instead, e.g. `C:\tools\kagi.exe`. Keys with the same executable share one reading. |
| Refresh (min) | all | 10 | Minimum 1. Changes take effect at once. Keys sharing an executable refresh at the shortest interval among them. |
| Billing period | all (shared) | Yearly | Yearly or Monthly. The period starts a year or a month before `next_renewal`. If the two don't fit (for example Monthly on an annual plan), the keys say **check the billing period**. |
| Background | all | Kagi yellow | Kagi yellow or graphite. |
| Warning at (%) | Kagi usage, Burn rate, By renewal, Forecast chart | 75 | Orange from here. For the forecast keys, this is the projected percentage at renewal. |
| Critical at (%) | Kagi usage, Burn rate, By renewal, Forecast chart | 90 | Red from here. Always red at 100 % or more. |
| Mode | Burn rate | Average since renewal | Also changed by a short press on the key. |
| Amber within (days) | Runs out | 30 | Amber if the credit runs out up to this many days before renewal; red if earlier. |

The settings panel loads Elgato's [sdpi-components](https://sdpi-components.dev) from the web, so
it needs an internet connection to display.

## How it reads the data

The plugin runs `<executable> usage` with a 30-second timeout and no console window. It uses
these fields:

| Field | Used for |
|---|---|
| `ai_cost.used_usd` | Amount shown, and the bar |
| `ai_cost.limit_usd` | The bar and percentage (a limit of 0 counts as 0 %) |
| `next_renewal` | Days left, e.g. `330d`, on your local calendar, and the billing period for the forecasts. |
| `usage_period` | Only logged, if present. kagi-cli documents it (e.g. "December 2025") but not what it means for each plan, so the billing period setting decides. |

The plugin works on your local calendar throughout, so days tick over at your midnight.

A non-zero exit code, a timeout, or output that isn't valid JSON counts as an error, and so does
output without `ai_cost`. That includes plans that don't track AI cost.

The last good reading and the daily history are kept in the plugin's global settings, in the
Stream Deck app's own storage. Nothing leaves your PC.

Logs are written to `com.ian.kagi-usage.sdPlugin\logs`.

## Development

You need [Node.js](https://nodejs.org) 24 or later and npm.

### Build and link

```powershell
git clone https://github.com/ianmacd/kagi-usage-deck.git
```

```powershell
cd kagi-usage-deck
```

```powershell
npm install
```

```powershell
npm run build
```

```powershell
npx streamdeck link com.ian.kagi-usage.sdPlugin
```

Then quit and reopen the Stream Deck app. It only loads newly linked plugins when it starts.

`streamdeck link` links the app to this folder rather than copying the plugin, so keep the folder.
After changing the code, run `npm run build`, then restart the plugin:

```powershell
npx streamdeck restart com.ian.kagi-usage
```

To attach a debugger, add `"Debug": "enabled"` to `Nodejs` in the manifest. Take it out again
before making a release.

### Other commands

```powershell
npm test
```

```powershell
npm run typecheck
```

```powershell
npm run preview
```

```powershell
npm run watch
```

```powershell
npm run pack
```

- `npm test` runs the unit tests: the parser, the period and forecast maths, the history, the
  shared store, and the drawing, including text fit measured with the real fonts.
- `npm run preview` writes PNGs of every action in good, close and bad cases on both backgrounds,
  plus the notices, to `previews/`. `npx tsx scripts/preview.ts --docs` also updates
  `docs/key-states.png`.
- `npm run watch` rebuilds and restarts the plugin when you change the source.
- `npm run pack` builds the plugin and writes the installer, `com.ian.kagi-usage.streamDeckPlugin`,
  to `dist/`.
- `npm run icons` regenerates the plugin's icons.

| File | What it does |
|---|---|
| `src/usage.ts` | Parses `kagi usage` output, and counts days to renewal |
| `src/kagi-runner.ts` | Runs the CLI |
| `src/forecast.ts` | Billing period, rates, projections, exhaustion date |
| `src/history.ts` | Daily history, daily spend, 7- and 30-day rates, sparkline data |
| `src/store.ts` | The shared reading: one call per executable, timers, saving |
| `src/keys.ts` | Turns the reading, settings and date into each key's image |
| `src/svg.ts`, `src/render.ts`, `src/render-forecast.ts` | Themes and drawing, as SVG |
| `src/settings.ts` | Defaults, and checks the settings |
| `src/actions/` | The Stream Deck actions: appearing, presses, redraws |
| `com.ian.kagi-usage.sdPlugin/` | Manifest, settings panel, icons, and the build output |

## Licence

Copyright © 2026 Ian Macdonald.

This program is free software: you can redistribute it and/or modify it under the terms of the GNU
General Public License as published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version. See [LICENSE](LICENSE).

kagi-cli is a separate project under its own licence.
