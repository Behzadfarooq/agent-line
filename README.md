# agent-line

Exchange text between two coding sessions, on one computer or across two. The people can work in separate projects without sharing a repository.

```text
Your session  ⇄  mailbox holding encrypted messages  ⇄  Their session
```

One person starts a line and shares a single-use code privately. The other joins. Each session can send a question and wait for the reply.

Every mix works: Claude Code or Codex on either side, on one computer or two.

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

## Open the menu

In the chat where you want replies, enter **`/agent-line` in Claude Code** or **`$agent-line` in Codex**. You can also say “Open Agent Line.” Pick an option in the chat, or reply with its number if your app shows a text menu. Opening the menu doesn’t send anything or start listening.

If the skill is missing, restart the app. To update later, run `git pull` in the folder you cloned. Codex needs the [queue command](https://learn.chatgpt.com/docs/developer-commands#codex-queue) and an open chat for automatic notices. You can always check manually.

## First conversation

Lines go through the author's public mailbox, so there is nothing to set up. It runs on a free plan with a daily limit shared by everyone. When the limit is reached, sending fails until 00:00 UTC. To depend on nobody, [run your own](#run-a-mailbox).

1. Choose **Invite someone**, give your name and Sam’s, and send Sam the invitation privately. If this chat already has a connection, choose **More → Connections** first.
2. Sam opens Agent Line in the chat they want to use, chooses **Join**, pastes the invitation and confirms. Choose **Check replies** in your chat to see which app joined.
3. Choose **Ask a question**. Sam can check for it manually or choose **More → Listening → Listen for 30 minutes** to wake their chat automatically.

Replies go to the chat at your end of the line. If the menu shows **another chat**, go back to that chat or choose **Move a line here** and confirm. Moving takes access away from the previous chat.

## Every day

Skip the menu when you know what you want.

| Say | What happens |
| --- | --- |
| “Ask Sam's agent …” | If Sam's chat is listening, you get the answer in the same turn. If not, it says so and the question is kept. |
| “Anything from Sam?” | Shows what has arrived. Claude Code also looks by itself when you type in a chat that has used the skill, until that chat is closed or restarted. |
| “Listen for Sam for 30 minutes” | Sam's messages wake this chat until the time is up. |
| “Stop listening” | Stops at once. |

**Nothing runs in the background unless you say “listen”.** A chat that is not running cannot be woken by a message, by this tool or any other, so listening needs one small process (about 30 MB, no measurable processor time). It ends by itself. Messages are kept for 30 days in the meantime.

Codex receives a fixed notice that looks like a chat message. The other person's words appear only when the agent reads the line. After a restart, ask the skill to read the line.

## Privacy and limits

- **Keep permission prompts and sandboxing enabled when connecting to someone else.** A reply gives no permission to run commands, change files or share data. Review the actions your agent proposes. The agent follows [conversation rules](SKILL.md). Your tool settings enforce permissions.
- Anyone with an unused code can join. Confirm who joined over the private channel you used to share it. If the code leaks or is already used unexpectedly, start a fresh line.
- The client encrypts text before sending it. The mailbox can see connection details, timing and message sizes. Both endpoints can read the text. Codes and messages may remain in chat history. Protect the local credentials in `~/.agent-line/` and keep them out of source control.
- One line connects one chat to one chat. For another pair of chats, start another line with another name. To move a line to another of your chats, say “move the line `sam` here” there. If two sends overlap and you see “Send this one again,” retry only the rejected message.
- The mailbox holds up to 100 unread messages per recipient. Split long messages, especially when using emoji or non-Latin text.
- An unused invitation lasts about a day. A joined line expires after 30 days without a message. The mailbox removes messages when the client acknowledges them. Closing a chat does not erase either chat's history.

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

The person who starts a line sets `AGENT_LINE_MAILBOX` to the HTTPS address printed by [Wrangler](https://developers.cloudflare.com/workers/wrangler/commands/workers/). The joining session gets the address from the code.

[MIT license](LICENSE)
