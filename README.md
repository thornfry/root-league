# Root League

A league for the board game Root. Every game is a table of 4, each player plays a faction from their own ranked list, and only wins count. Season 1 is underway: the roster is set, pairings are published, and week one is starting.

## Playing in Season 1

The league website is where the season runs. Sign in with Discord to:

- **See** your games on Home and every game, with seats, factions and maps, on Pairings.
- **Report** a result once your game is done.
- **Check** the Standings.
- **Make** pick'ems on games you are sitting out.

The roster, pairings, results, standings and pick'em scores all live on the site. Nothing in this repo records them.

## How the league works

These apply to every season. The site's League info pages are built from them.

| Page | What it covers |
|---|---|
| [Format](league/format.md) | Scoring, table size, Advanced Setup and how games are grouped. |
| [Pairing rules](league/pairing-rules.md) | What every set of pairings must satisfy: factions, meetings, seats, maps and reach. |
| [How pairing works](league/how-pairing-works.md) | The steps the pairing tool takes, in plain terms, with links to the code. |
| [Factions](league/factions.md) | Every faction with its code, type and reach, and the Law of Root reach rule. |
| [Pick'em rules](league/pickem-rules.md) | How to make picks and how they score. |

## Season 1 seed

The files in [season-1/](season-1/) are what the site was seeded from before the season started: the [roster](season-1/roster.md) and each player's ranked faction list in [`preferences.json`](season-1/preferences.json). The seed script and tests still read them. Changes to the roster or lists now happen on the site.

## Website

The site is in [site/](site/README.md): React and Vite, backed by Supabase, deployed to Railway with Discord sign-in. Its README covers local development and environment variables. The [setup runbook](site/docs/setup-runbook.md), [Supabase walkthrough](site/docs/supabase-walkthrough.md) and [Railway walkthrough](site/docs/railway-walkthrough.md) cover the launch.

## Planning

Will's working notes: decisions, open questions, sample pairings, the final-table math, the pairing tool and the website plan and design. Nothing there is a league rule. Start at [planning/](planning/README.md).
