# The three reviewers

One file each, read from two places so there is one copy of each brief:

- The app parses these at start and registers them as subagents (`packages/server/src/agent.ts`), adding a turn limit.
- A Claude Code session gets them as ordinary subagents: link or copy each file into `~/.claude/agents/`.

They are not in a folder named `agents/` on purpose. A plugin's `agents/` folder is loaded by the plugin system too, which would register each of them a second time under a second name.
