#!/bin/sh
# Started by the Mac's own timer, see "timer" in line.mjs. One short look per person, then nothing runs.
# It reads no message. It only says that one is there, once.
for person in "$HOME"/.agent-line/*/; do
  [ -f "$person/look.conf" ] || continue
  news=$(curl --config "$person/look.conf" | head -c 20)
  told=$(cat "$person/told" 2>/dev/null || echo 0)
  if [ "$news" -gt "$told" ] 2>/dev/null; then
    echo "$news" > "$person/told"
    osascript -e 'on run {who}' -e 'display notification "Say in any chat: anything new?" with title who & " wrote to you"' -e 'end run' "$(basename "$person")"
  fi
done
