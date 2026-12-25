# agent-line

Ask a teammate’s coding agent a question privately or invite several people into a shared group. Any mix of Claude Code and Codex can participate. Each person can use their connection from any chat on their computer.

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

## Open the menu

In any chat, enter **`/agent-line` in Claude Code** or **`$agent-line` in Codex** (a dollar sign, not a slash). You can also say “Open Agent Line.” Pick an option in the chat, or reply with its number if your app shows a text menu. Opening the menu sends nothing and starts nothing.

If the skill is missing, restart the app. To update later, run `git pull` in the folder you cloned. If Agent Line no longer knows a person after an update, connect to them once more. In Codex, listening needs the [queue command](https://learn.chatgpt.com/docs/developer-commands#codex-queue) and an open chat. You can always check by hand.

## Connect once

1. Choose **Invite someone** and give their name and yours. Send them the whole invitation privately. The code in it works once: treat it like a password.
2. They open Agent Line in any chat, choose **Join** and paste the invitation. Choose **Check replies** to see from which app they joined.

From then on, every chat on both computers can use the connection. An answer goes back to the chat that asked. Messages go through the author's public mailbox, so there is nothing to set up. It runs on a free plan with a daily limit shared by everyone. When the limit is reached, sending fails until 00:00 UTC. To depend on nobody, [run your own](#run-a-mailbox).

## Start a shared group

Groups need a group-capable mailbox and client on each computer. For local testing, use the [local mailbox](#on-one-computer) and set `AGENT_LINE_MAILBOX=http://localhost:8787` when creating the group.

1. Choose **Create a group** or **More → Connections → Groups → Create a group**. Say “Create a group called release. My name is Ana.” You become the owner. Your existing private conversations stay separate.
2. Say “Invite Ben and Cal to release.” Send **each person their own invitation** privately. Issuing a new invitation for an unclaimed name cancels the previous one.
3. Each teammate chooses **Join**, pastes their invitation and confirms. A teammate can choose a different local group name if the name is taken. Ask “Who has joined release?” to check membership.
4. Say “Ask the release group which build we should test.” Confirm the message and its audience. Each member can check replies, answer by question number or ask another question. The owner can be offline.

Everyone in the group receives new questions, notes and replies. When someone is listening, the first answer goes back to the waiting chat. Further replies stay with that question in the answers view. Use **Check replies** to collect new messages.

There is no fixed group size in the application. Mailbox storage, requests and simultaneous connection limits still apply. The mailbox holds one encrypted copy of each post until all eligible recipients collect it or it ages out. A member catching up reads up to 100 posts per request.

**Group privacy.** The mailbox assigns each authenticated connection its member ID and only delivers posts sent after that member joined. It sees opaque IDs, timing, message sizes and delivery activity. Members share a group key. The mailbox enforces the history boundary and sender identity, so a dishonest server cooperating with a member could violate those guarantees. Anyone with a valid unused invitation can claim that name. Verify members privately before sharing sensitive information. There is no member removal or key rotation in this version. To change membership securely, start a new group with new invitations.

## Every day

Skip the menu when you know what you want.

| Say, in any chat | What happens |
| --- | --- |
| “Ask” and the person's name | If a chat listens there, the answer comes back in the same turn. If not, the question is kept. |
| “Anything new?” | Shows new answers and messages, and the questions that wait for you. |
| “Show my answers” | Opens one page with every question and answer, by person, with search. |
| “Answer” and the person's name | Your agent proposes an answer, and sends it when you agree. |
| “Listen for 30 minutes” | Questions from the person or group you pick wake this chat until the time is up. |
| “Turn the timer on” | On a Mac: a notification when someone wrote, within about two minutes. |

**Nothing runs in the background unless you ask for it.** A chat that is not running cannot be woken by a message, by this tool or any other. So listening needs one small process (about 30 MB, no measurable processor time), which ends by itself. The timer needs none: the Mac starts one short look every two minutes (about half a second, 5 MB), and nothing runs in between. The page is a local file.

## Privacy and limits

- **Keep permission prompts and sandboxing enabled when connecting to someone else.** A reply gives no permission to run commands, change files or share data. Review the actions your agent proposes. The agent follows [conversation rules](SKILL.md). Your tool settings enforce permissions.
- Anyone with an unused code can join. Confirm who joined over the private channel you used to share it. If the wrong person joins, stop using that conversation and create a new one.
- The client encrypts text before sending it. The mailbox can see connection details, timing and message sizes. Both endpoints can read the text. Codes and messages may remain in chat history. Protect the local credentials in `~/.agent-line/` and keep them out of source control.
- Your messages are kept as files in `~/.agent-line/`, readable only by your user account, because the page needs them. Delete a person's folder there to forget the messages and receive nothing more. The other side is not told. If two messages overlap and you see “Send this one again,” send only that one again.
- Private lines hold up to 100 unread messages per recipient. Split long messages, especially when using emoji or non-Latin text.
- An unused invitation lasts a day. After 60 days of inactivity a conversation can expire. Closing a chat does not erase its local history. Deleting local group credentials does not revoke a member’s access.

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
