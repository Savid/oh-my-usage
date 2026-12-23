<img src="web/public/logo.svg" alt="" width="72" height="72" align="right" />

# oh-my-usage

A dashboard for an [omp](https://github.com/can1357/oh-my-pi) auth gateway:
how much of each account's quota is used, when it resets, and what traffic is
passing through. One static binary with the UI built in.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/accounts-dark.png" />
  <img src="docs/screenshots/accounts-light.png" alt="The accounts page: each provider's pool beside the gateway's live traffic by session, every session in its own colour, then a lane for each account over its last seven days and the forecast ahead, with when each resets and which are blocked or paused" width="800" />
</picture>

- **Accounts**: every account the gateway reports on one shared timeline: a
  week of history, now, and a forecast to each window's reset with its p10 to
  p90 band; and for each provider whether its seats run dry before they reset
  or how much capacity will reset unused. Amber ▲ at 80% used, red ■ at 100%.
- **An account's page**: each window's pace and whether it runs out before it
  resets, what the gateway plans for its saved reset step by step, its saved
  resets, and any blocks omp has put on it.
- **Traffic** (needs the broker): requests, tokens and cost at API prices,
  live on the accounts page, the last ten minutes in five-second steps
  (tokens out or in, cache share, cost an hour, requests a minute), broken
  down by session, client or provider: the four busiest each in a colour,
  the rest as Other. Sessions and clients come from the gateway's request
  log; without it, it is by provider. The traffic opens its own page with
  the same switches: the hour, day and week in one line each, the history
  over the hour, day or week with its legend as a table to pick a group
  from, and the sessions.
- **Pause** (needs the broker): a button at the end of each account's row
  moves omp's traffic off it and back.
- **Sessions** (needs a gateway with the request log): the conversations
  clients name, Amp threads, Claude Code sessions and Codex conversations, on the Traffic page,
  each with what it cost and how often it started over at the provider,
  which on Anthropic writes its whole history to the cache again. Each opens
  on its requests one by one, the restarts marked. The gateway keeps its
  state per model, so a session's first request to each model is no restart.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/traffic-dark.png" />
  <img src="docs/screenshots/traffic-light.png" alt="The Traffic page: the live traffic by session with a moment pinned and every session at it listed, the last hour, day and week, the history by session with its table, and the sessions of the last week" width="800" />
</picture>

## Wrapped

Open **Wrapped** on the accounts page or visit `/wrapped` to replay this year or last year in the browser.
The deck uses retained gateway requests across all clients, grouped by finish time in your browser’s time zone.
It shows the first and last recorded days. Gaps may reflect missing history. One prompt can make many
requests. Only named conversations count towards session records.

Use the arrows or tap the card to step, **P** to pause, **M** for music, **S** to star cards, **G** to
save the starred cards (or just the current one) as a GIF, and **Esc** to close. Export runs locally.
Client names are replaced. Usage totals, model and provider names and estimated API costs can appear in the GIF.

Set `-retention 8760h` to keep a rolling 365 days. Increasing retention preserves future records and cannot
recover expired data. The deck, music and GIF encoder adapt [omp Wrapped](https://github.com/can1357/oh-my-pi/tree/v19.8.0/packages/coding-agent/src/wrapped)
under its [MIT license](web/public/omp-wrapped-LICENSE.txt).

## Install

**Docker**, next to omp (an image for amd64 and arm64):

```yaml
services:
  oh-my-usage:
    image: ghcr.io/savid/oh-my-usage:latest
    command:
      [
        -gateway-url,
        http://auth-gateway:4019,
        -broker-url,
        http://auth-broker:8765,
      ]
    environment:
      OH_MY_USAGE_GATEWAY_TOKEN: ${OMP_AUTH_GATEWAY_TOKEN}
      OH_MY_USAGE_BROKER_TOKEN: ${OMP_AUTH_BROKER_TOKEN} # optional
      # OH_MY_USAGE_PRICES: /prices.json # optional: see Prices below
    ports: ["127.0.0.1:8080:8080"]
    volumes:
      - oh-my-usage:/data
      # - ./prices.json:/prices.json:ro
volumes:
  oh-my-usage:
```

**Binary**: download one for Linux or macOS from the
[releases](https://github.com/Savid/oh-my-usage/releases); the UI is built in.

```bash
export OH_MY_USAGE_GATEWAY_TOKEN=...   # the gateway's bearer token
export OH_MY_USAGE_BROKER_TOKEN=...    # optional: the broker's admin token
./oh-my-usaged -gateway-url http://127.0.0.1:4019 -broker-url http://127.0.0.1:8765
```

Then open http://127.0.0.1:8080.

## Configuration

| Flag                  | Environment                 | Default          |                                                    |
| --------------------- | --------------------------- | ---------------- | -------------------------------------------------- |
| `-gateway-url`        | `OH_MY_USAGE_GATEWAY_URL`   | required         | The omp auth gateway.                              |
| `-gateway-token-file` | `OH_MY_USAGE_GATEWAY_TOKEN` | required         | Its token, from a file or the variable.            |
| `-broker-url`         | `OH_MY_USAGE_BROKER_URL`    |                  | The omp auth broker: turns on traffic and pausing. |
| `-broker-token-file`  | `OH_MY_USAGE_BROKER_TOKEN`  |                  | Its admin token.                                   |
| `-listen`             | `OH_MY_USAGE_LISTEN`        | `127.0.0.1:8080` | The image sets `0.0.0.0:8080`.                     |
| `-db`                 | `OH_MY_USAGE_DB`            | `oh-my-usage.db` | SQLite file; the image keeps it in `/data`.        |
| `-prices`             | `OH_MY_USAGE_PRICES`        |                  | What each account costs a month: see below.        |
| `-poll-interval`      |                             | `1m`             | Gateway polls, at least `30s`.                     |
| `-traffic-interval`   |                             | `5s`             | Broker traffic readings, at least `5s`.            |
| `-retention`          |                             | `2160h` (90d)    | How long history is kept; `0` is forever.          |

Tokens are never taken as flag values, so they stay out of the process list.

### Prices

omp does not report what a subscription costs, so a JSON file can say, and
each account then carries its `monthlyUsd`:

```json
{
  "providers": { "anthropic": 200, "openai-codex": 200 },
  "plans": {
    "openai-codex": { "pro": 200, "plus": 20 },
    "xai-oauth": { "SuperGrok Monthly Included": 30 }
  },
  "accounts": {
    "ar25@example.com": 50,
    "claude-*@example.com": 100,
    "3f6c2a9d41b07e58": 100
  }
}
```

An account takes the first price that fits: its ID; its email; the longest
pattern in `accounts` (`*`, `?`, `[a-z]`) that matches its email, then its
ID; its plan under its provider; its provider. Emails and plans ignore case.
An account nothing fits has no price. A malformed file stops the daemon at
startup.

## Good to know

- **No login.** Listen on loopback and put it behind an authenticating proxy
  or on a private network such as a tailnet. With a broker it can pause
  accounts, and the broker token can read every stored credential.
- **Cost is at API prices.** On a subscription nothing is billed per token;
  read it as a measure of work done.
- **Traffic before the first run is estimated.** The broker only keeps each
  burst as one entry, so earlier history is drawn a burst per hour. From the
  first reading on it is exact. The broker reports by provider and client,
  not by account or model.
- **Live means within seconds.** The gateway reports what passed to the
  broker every ten seconds and oh-my-usage reads the broker every five, so
  the live chart trails the gateway by up to fifteen. It is held in memory and
  fills again over ten minutes after a restart; until a minute is in, the
  accounts page shows the last hour by minute.
- **Forecasts learn from four weeks.** Each window's forecast is an
  hour-of-week profile of its use over up to four weeks of history (recent
  weeks count most; one odd day barely moves it), scaled by how the last
  twelve hours ran. Each hour is how often it is busy times what it burns when busy, so bursty use
  is neither averaged away nor overstated. With under six hours of history, or
  no use, there is none; with only hours of it, it says only that it may run
  out. A saved reset the gateway plans to spend drops the share when it is
  likely due, the band spanning both sides of it while that is open. A pool is
  run in the gateway's order (configured priority, then the most urgent to use
  up), its planned resets refilling their seats; how busy it was lately is read
  over all its seats, since the gateway moves traffic between them. It cannot
  know which conversations stay on a seat or when a five-hour window fills, so
  it says nothing of either. A seat with old usage or little history is left
  out and counted; half of them, or seats on different plans, and the pool gets
  no verdict.
  `-retention` below four weeks shortens what it learns from.
- **Sessions need the request log.** A stock omp gateway does not keep one;
  [omp-patches](https://github.com/Savid/omp-patches) adds it
  (`GET /v1/usage/requests`). Without it the Sessions panel says so, and the
  gateway is asked again every ten minutes. The gateway holds its last
  10,000 requests in memory: what passes while oh-my-usage is stopped for
  longer than that takes is in the traffic, not in any session, and the panel
  counts it. What a restarted gateway had not yet been read for is lost
  without a count. One gateway per oh-my-usage: replicas behind one URL
  each number their own log.
- **Priority is the gateway's own order.** Where each account stands for a
  new conversation, and why, is read from the gateway's ranking, which
  [omp-patches](https://github.com/Savid/omp-patches) adds
  (`GET /v1/usage/ranking`). A stock gateway has none, so accounts show no
  priority rather than a guess, and the Priority order lists them as the
  gateway lists them. It needs the broker to tell accounts apart.
- **Saved resets are only the unspent ones.** A reset the provider calls
  redeemed or expired, or holds none of, is left out; one it will not spend
  yet (a tenure grant) is listed but does not set the soonest expiry.
- **A planned reset is a forecast.** What the gateway's own sweep plans for
  each saved reset, and what it has spent, is read with the usage at every poll
  (`GET /v1/usage/reset-plan`, also from omp-patches). A gateway without it, or
  one that spends none, shows no plan. A plan over 15 minutes old says so.
- **A paused account is used last, not never.** omp still falls back to it
  when every other account of the provider is blocked or spent. Redeeming a
  saved Codex reset in omp also clears a pause.

## Development

Needs Go 1.27, Node 26 and pnpm 12.

```bash
pnpm install
make build WEB=1     # build/bin/oh-my-usaged with the UI built in
make check           # what CI runs
make storybook       # components and pages on :6006
pnpm --dir web dev   # UI on :5173, proxying /api/ to a running daemon
```

To release, push a tag such as `v0.1.0` from a commit CI passed on master.
GoReleaser (`.goreleaser.yaml`) puts the binaries on a GitHub release and
the image on `ghcr.io/savid/oh-my-usage`.

Rules and layout are in [AGENTS.md](AGENTS.md) and
[web/AGENTS.md](web/AGENTS.md). The screenshots are the `Showcase` stories.
Built from [Savid/skeleton](https://github.com/Savid/skeleton).

## License

[MIT](LICENSE)
