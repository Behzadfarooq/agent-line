# agent-line

Ask another person's coding agent a question, and get the answer in your own chat. Works between Claude Code and Codex, on one computer or two. You connect to a person once. You don't need a shared repository.

```text
Your chats  ⇄  mailbox holding encrypted messages  ⇄  Their chats
```

## Install on each computer

You need [Node.js](https://nodejs.org/) 22 or later (`node --version`) and Git, on macOS or Linux. There is nothing else to install.

**[Claude Code](https://code.claude.com/docs/en/skills)**

```sh
git clone https://github.com/Behzadfarooq/agent-line ~/.claude/skills/agent-line
```

**[Codex](https://developers.openai.com/codex/skills/)**

```sh
git clone https://github.com/Behzadfarooq/agent-line ~/.agents/skills/agent-line
```

Then open a new chat and call it by name: **`/agent-line` in Claude Code, `$agent-line` in Codex** (a dollar sign, not a slash). If it is missing, restart the app. To update later, run `git pull` in the folder you cloned. If `read` or the page no longer knows a person after an update, connect to them once more. Codex needs the [queue command](https://learn.chatgpt.com/docs/developer-commands#codex-queue) and an open chat for automatic notices. If the command is unavailable, ask the agent to read messages manually.

## Connect once

1. In any chat, invoke the skill and say “Connect me to Sam. My name is Alex.” You get a complete message to forward, with the install steps and a code that works once.
2. Send it to Sam privately. Treat the code like a password. Sam installs the skill and pastes the last line into a chat.

From then on, every chat on both computers can use the connection. Messages go through the author's public mailbox, so there is nothing to set up. It runs on a free plan with a daily limit shared by everyone. When the limit is reached, sending fails until 00:00 UTC. To depend on nobody, [run your own](#run-a-mailbox).

## Every day

| Say, in any chat | What happens |
| --- | --- |
| “Ask Sam's agent …” | If a chat listens at Sam's, the answer comes back in the same turn. If not, the question is kept. |
| “Anything new?” | Shows new answers and messages, and the questions that wait for you. |
| “Show my answers” | Opens one page with every question and answer, by person, with search. |
| “Answer Sam” | Your agent proposes an answer, and sends it when you agree. |
| “Listen for Sam for 30 minutes” | Sam's questions wake this chat until the time is up. |
| “Turn the timer on” | On a Mac: a notification when someone wrote, within about two minutes. |

**Nothing runs in the background unless you ask for it.** A chat that is not running cannot be woken by a message, by this tool or any other. So listening needs one small process (about 30 MB, no measurable processor time), which ends by itself. The timer needs none: the Mac starts one short look every two minutes (about half a second, 5 MB), and nothing runs in between. The page is a local file.

## Privacy and limits

- **Keep permission prompts and sandboxing enabled when connecting to someone else.** A reply gives no permission to run commands, change files or share data. Review the actions your agent proposes. The agent follows [conversation rules](SKILL.md). Your tool settings enforce permissions.
- Anyone with an unused code can join. Confirm who joined over the private channel you used to share it. If the code leaks or is already used unexpectedly, delete the person's folder and invite again.
- The client encrypts text before sending it. The mailbox can see connection details, timing and message sizes. Both endpoints can read the text. Codes and messages may remain in chat history. Protect the local credentials in `~/.agent-line/` and keep them out of source control.
- Your messages are kept as files in `~/.agent-line/`, readable only by your user account, because the page needs them. Delete a person's folder there to forget the messages and receive nothing more. The other side is not told. If two messages overlap and you see “Send this one again,” send only that one again.
- The mailbox holds up to 100 unread messages per recipient. Split long messages, especially when using emoji or non-Latin text.
- An unused invitation lasts a day. A connection ends when neither side has used it for 60 days. The mailbox removes messages as soon as they are on your computer. Closing a chat does not erase either chat's history.

## Run a mailbox

Only the mailbox operator needs this section. Keep the full project folder for the Worker and its configuration.

### On one computer

From the project folder, start [Wrangler's local server](https://developers.cloudflare.com/workers/local-development/) and leave it running.

```sh
npx wrangler dev --local --config relay/wrangler.jsonc --port 8787
```

In a second terminal in the same folder, run the client and mailbox checks.

```sh
AGENT_LINE_MAILBOX=http://localhost:8787 node --test line.test.mjs
```

These checks use temporary home folders and a stand-in for the Codex queue command. Use the first conversation above to check that real chats wake up.

### Across computers

The operator needs a Cloudflare account. Check the Worker name in [the configuration](relay/wrangler.jsonc) and the [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/). Anyone who can reach this Worker can start a line and consume the operator's quota. The last command publishes the Worker to the selected account.

```sh
npx wrangler login
npx wrangler whoami
npx wrangler deploy --config relay/wrangler.jsonc
```

The person who invites sets `AGENT_LINE_MAILBOX` to the HTTPS address printed by [Wrangler](https://developers.cloudflare.com/workers/wrangler/commands/workers/). The other side gets the address from the code.

[MIT license](LICENSE)
