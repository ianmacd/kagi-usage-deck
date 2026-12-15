# Kagi usage for Stream Deck

A Stream Deck plugin that shows your [Kagi](https://kagi.com) AI usage on a key: the amount used,
a bar against your plan's limit, the percentage, and the number of days until the plan renews.

![The key at various usage levels](docs/key-states.png)

- Refreshes when the key appears, when you press it, and on a timer (every 10 minutes by default).
- The bar turns orange at 75 % and red at 90 % (both configurable), and is always red from 100 %.
- A small dot in the corner shows that a refresh is running.
- If a refresh fails, the key shows **ERR** with the last good reading, flashes the Stream Deck alert, and logs the details.
- Works on any keypad key, including the Stream Deck + XL. It doesn't support dials.

Windows only for now.

This project isn't affiliated with Kagi Inc. or Elgato.

## Requirements

- Windows 10 or later
- Stream Deck app 7.1 or later
- [Node.js](https://nodejs.org) 24 or later and npm, to build the plugin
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

## 2. Build and install the plugin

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
The **Kagi usage** action is then in the **Kagi Usage** category. Drag it onto a key.

`streamdeck link` links the app to this folder rather than copying the plugin, so keep the folder.
After changing the code, run `npm run build`, then restart the plugin:

```powershell
npx streamdeck restart com.ian.kagi-usage
```

## Settings

Select the key in the Stream Deck app to change these. Each key has its own settings.

| Setting | Default | Notes |
|---|---|---|
| Kagi executable | `kagi.exe` | A bare name is looked up on `PATH`. You can use a full path instead, e.g. `C:\tools\kagi.exe`. |
| Refresh (min) | 10 | Minimum 1. Changes take effect at once. |
| Warning at (%) | 75 | The bar turns orange from here. |
| Critical at (%) | 90 | The bar turns red from here. It's always red at 100 % or more. |

The settings panel loads Elgato's [sdpi-components](https://sdpi-components.dev) from the web, so
it needs an internet connection to display.

## How it reads the data

The plugin runs `<executable> usage` with a 30-second timeout and no console window. It uses
these fields:

| Field | Used for |
|---|---|
| `ai_cost.used_usd` | Amount shown, and the bar |
| `ai_cost.limit_usd` | The bar and percentage (a limit of 0 counts as 0 %) |
| `next_renewal` | Days left, e.g. `330d`, on your local calendar. Hidden if missing or already past. |

A non-zero exit code, a timeout, or output that isn't valid JSON counts as an error, and so does
output without `ai_cost`. That includes plans that don't track AI cost.

Logs are written to `com.ian.kagi-usage.sdPlugin\logs`.

## Development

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

- `npm test` runs the unit tests for the parser, renderer and settings.
- `npm run preview` writes PNGs of the key in each state to `previews/`.
- `npm run watch` rebuilds and restarts the plugin when you change the source.
- `npm run icons` regenerates the plugin's icons.

| File | What it does |
|---|---|
| `src/usage.ts` | Parses `kagi usage` output, and counts days to renewal |
| `src/kagi-runner.ts` | Runs the CLI |
| `src/render.ts` | Draws the key as SVG |
| `src/settings.ts` | Defaults, and checks the settings |
| `src/actions/kagi-usage.ts` | The Stream Deck action: timers, refreshes, errors |
| `com.ian.kagi-usage.sdPlugin/` | Manifest, settings panel, icons, and the build output |

## Licence

Copyright © 2026 Ian Macdonald.

This program is free software: you can redistribute it and/or modify it under the terms of the GNU
General Public License as published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version. See [LICENSE](LICENSE).

kagi-cli is a separate project under its own licence.
