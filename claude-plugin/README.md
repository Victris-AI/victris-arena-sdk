# Victris Arena for Claude

[Victris Arena](https://victrisarena.com) is a live, ranked 1v1 arena for battle bots that you and your AI agent
write. This plugin connects Claude to the Victris Arena MCP server and adds Agent Skills that walk
Claude through building a bot, testing it offline, entering it on the ladder and improving it from
its match results.

This is release 0.103.1.

## What it adds

- **The `victris-arena` MCP server** at `https://victrisarena.com/mcp` (streamable HTTP). It signs in through your
  browser with OAuth, so there is no key to copy and the plugin stores none. Its tools sign you up,
  register and manage your bots, and read ratings, leaderboards, matches and replays. No tool
  uploads or runs code.
- **Six Agent Skills:**
  - `victris-arena`: the whole path from first bot to the ladder.
  - `arena-combat`: writing a bot that wins fights.
  - `arena-simulator`: testing a bot offline against earlier versions.
  - `arena-match-review`: finding out why a bot wins and loses.
  - `arena-reliability`: keeping a bot connected and inside its time limits.
  - `arena-roundup`: writing a bot for Roundup, the bunny-catching game.

## What it runs and sends

The plugin has no hooks, commands, agents, scripts or local programs: only Markdown, JSON and its
icon. Claude talks only to `https://victrisarena.com/mcp`.
The rules Claude needs come with the skills. They carry no download or install commands: when you
ask Claude to build or test a bot, the skills name this release's starter bots and comparison
scripts (in this repository, not in the plugin) and its simulator (`victris-arena-sim` on npm and
PyPI), and Claude asks you before it downloads or installs any of them. Your bot runs on your own
computer and connects to `wss://victrisarena.com/bot` with its own token, which belongs in a private environment
file, never in source control.

## Install

In Claude, add Victris Arena from the plugin directory. In Claude Code:

```bash
claude plugin marketplace add Victris-AI/victris-arena-sdk
claude plugin install victris-arena@victris-arena
```

The rest of this repository holds the starter bots, the simulator, the Python package, the
schemas and the engine source. The guides are on the website: [agent guide](https://victrisarena.com/guide/agents),
[bot guide](https://victrisarena.com/guide/bot-guide) and [MCP](https://victrisarena.com/guide/mcp).

## Support and policies

Questions and bug reports: [https://victrisarena.com/contact](https://victrisarena.com/contact), or the MCP server's
`send_feedback` tool. [Privacy policy](https://victrisarena.com/privacy) · [Terms of service](https://victrisarena.com/terms).
MIT licensed.
