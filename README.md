# karaama-bot

Discord bot for server essentials. Prefix: `?`

## Setup

1. Create a bot at <https://discord.com/developers/applications> → **New Application** → **Bot**.
2. On the **Bot** page, turn on both **Privileged Gateway Intents**:
   - **Server Members Intent** (to see members joining)
   - **Message Content Intent** (to read `?` commands)
3. Click **Reset Token** and copy the token.
4. Copy `.env.example` to `.env` and paste the token after `DISCORD_TOKEN=`.
5. Set up the free MongoDB database (below) and paste its connection string after `MONGODB_URI=`.
6. Invite the bot: **OAuth2 → URL Generator** → scope `bot` → permissions
   `View Channels`, `Send Messages`, `Embed Links`, `Attach Files`, `Read Message History`, `Manage Roles`,
   `Manage Channels`, `Manage Messages`, `Manage Server` (needed to see which invite a member used),
   `Add Reactions` (Guess The Number), `Connect` (voice channel).
   If the bot is already in your server, give its role **Add Reactions** and **Connect** instead of re-inviting.
7. Install and run:

```bash
npm install
npm start
```

## MongoDB Atlas (free)

All server settings and uploaded welcome images are stored in MongoDB, so they survive restarts.

1. Sign up at <https://www.mongodb.com/cloud/atlas/register> and create a free **M0** cluster.
2. **Database Access** → add a database user with a password (avoid `@ : / ? #` in it, or URL-encode them).
3. **Network Access** → **Add IP Address** → **Allow access from anywhere** (`0.0.0.0/0`).
   Render's free plan has no fixed IP, so this is needed.
4. **Clusters** → **Connect** → **Drivers** → copy the `mongodb+srv://...` string and put your password in it.
5. Paste it as `MONGODB_URI` in `.env` (local) and in Render's environment variables.

On first start the bot copies any old `data/guilds.json` and `data/images/` into MongoDB automatically.

## Hosting on Render

The bot runs a small web server with a health check at `/health`
(200 + JSON while connected to Discord, 503 while starting/disconnected).

1. Push this folder to a GitHub repo (`.env` and `data/` are git-ignored, so your token stays private).
2. On <https://dashboard.render.com> → **New → Blueprint** → pick the repo. Render reads `render.yaml`.
   (Or **New → Web Service**: build `npm install`, start `npm start`, health check path `/health`.)
3. When asked, paste your bot token into `DISCORD_TOKEN` and the Atlas string into `MONGODB_URI`.
4. After deploy, open `https://<your-service>.onrender.com/health` — you should see `"status":"ok"`.

### Keep it awake with cron-job.org

Free Render services go to sleep after 15 minutes without web traffic, which takes the bot offline.

1. Sign up at <https://cron-job.org/en/> → **Create cronjob**.
2. URL: `https://<your-service>.onrender.com/health`
3. Schedule: **every 5 minutes**.
4. Optional: under **Notifications**, turn on "notify on failure" to get an email if the bot goes down.

## Welcome system

Type `?welcome` (needs **Manage Server**) to open the setup panel:

| Button | What it does |
| --- | --- |
| 📝 Edit Message | Title and message text |
| 🎨 Embed Color | Color of the embed's left bar |
| 🖼️ Welcome Image | Small image top right (upload, link, `avatar` or `server`) |
| 🌅 Background | Large image at the bottom (upload or link) |
| 📢 Channel | Where welcomes are posted |
| 👤 Autorole | Role given to every new member |
| 🔵 Buttons | Up to 5 link buttons under the welcome |
| 📄 Embed Settings | Title, footer, timestamp, ping member |
| 🧪 Test Welcome | Posts a real welcome for you in the welcome channel |
| 👀 Preview | Shows the welcome only to you |
| 🌐 Language | Ready-made text in Somali, English or Arabic |
| ⚙️ Advanced | DM welcome, auto-delete |
| 🔄 Reset / ✅ Enable / ❌ Disable | Reset everything, turn on/off |

Placeholders in the title, message and footer: `{user}` `{username}` `{displayname}` `{server}` `{membercount}`

Shortcut commands: `?welcome channel #channel`, `?welcome enable`, `?welcome disable`, `?welcome test`,
`?welcome image` / `?welcome background` (attach an image), `?welcome reset`. See `?help`.

## Ticket system

Type `?ticket` (needs **Manage Server**) to open the setup panel:

| Button | What it does |
| --- | --- |
| 📝 Panel Message | Title, text and button label of the public "Create Ticket" panel |
| 💬 Ticket Message | Message shown inside every new ticket (`{user}` `{server}`) |
| 🎨 Embed Color | Color of the ticket embeds |
| 📂 Category | Category new ticket channels go in |
| 📜 Log Channel | Where open/close/delete logs and transcripts are posted |
| 👮 Support Roles | Roles that can see and manage every ticket |
| ⚙️ Settings | Ask reason, ping support, DM transcript, max tickets per member |
| 👀 Preview / 📤 Send Panel | See the public panel / post it in a channel |
| 🔄 Reset / ✅ Enable / ❌ Disable | Reset settings, turn tickets on/off |

How a ticket works:

1. A member clicks **🎫 Create Ticket**, types a reason, and gets a private `ticket-0001` channel
   that only they, the support roles and the bot can see.
2. Staff click **🙋 Claim** to take it. Anyone in the ticket can click **🔒 Close**.
3. Once closed, the member can't see it anymore and staff get **📑 Transcript**, **🔓 Reopen** and **⛔ Delete**.
4. Deleting saves an HTML transcript to the log channel and DMs it to the member.

Commands inside a ticket: `?ticket close`, `?ticket claim`, `?ticket add @member`, `?ticket remove @member`,
`?ticket rename <name>`. Staff = support roles or anyone with **Manage Channels**.

## Invite tracker

| Command | What it does |
| --- | --- |
| `?invite #channel` | Post who invited each new member in that channel (a plain name like `?invite welcome` works too) |
| `?invite summary` | Top 10 inviters and the 5 lowest |
| `?invite @member` | A member's invites (your own if empty) |
| `?invite off` / `?invite reset` | Stop join messages / reset all counts |

Invites = people who joined with their link minus the ones who left. Counting starts once the bot is online
with the **Manage Server** permission; earlier joins aren't known.

## Bot status

| Command | What it does |
| --- | --- |
| `?ping` | Show ping, uptime, servers, users, memory |
| `?ping #channel` | Post a new status message there every 30 minutes (old ones are kept) |
| `?ping off` | Stop the automatic status posts |

The ping is shown large, with signal bars and a label; the card's colour follows it:
🟢 Excellent under 100 ms, 🟢 Good under 200, 🟡 Fair under 300, 🟠 Slow under 400, 🔴 Very slow above that.
After 15 minutes the bot also shows the average, lowest and highest ping of the last hour.

## Help

`?help` lists every command; `?help <command>` shows one (e.g. `?help ticket`).
# karama-bot

## Taraq Shuffle and Ludo

`?taraq` is the original shuffle-only command. It opens a lobby, then shows the final random order when the host presses **Start**. Use `?taraq 8` to set a player limit.

`?trq` opens the same lobby but starts Ludo after the shuffle. The first player presses **Start Game**. Use `?trq 8` to set a player limit.

| Button | Who | What it does |
| --- | --- | --- |
| ✅ Join | Anyone | Join the lobby |
| 🚪 Leave | Players | Leave the lobby |
| 🎲 Start | Host | Shuffles players, then opens the Ludo board (needs at least 2 players) |
| ✖️ Cancel | Host | Closes the lobby |

Each Ludo turn has one **Roll Dice** button. The player gets one random result from 1–6; they do not choose a die or result. The balance check adjusts high/low results toward the other active players so one player doesn't keep getting all the 5s and 6s. A roll of 1–4 passes the turn. A 5 is worth 5 points and a 6 is worth 10. A player's score cannot exceed 10. Keeping points is disabled if it would go over 10; the player must jail or reduce an opponent's score instead. Jailing can target any number of active players with the same or fewer points than the current player, so players can jail opponents in the first round when scores are tied at zero. Players with higher scores are not selectable. When removing points, the player chooses an amount from 1 up to the roll value (5 or 10), limited by the opponent's current score. Any unused part of that roll is added to the current player's score without exceeding the 10-point cap. A player can open any number jailed by the matching face. Jailed players skip turns. The match ends as soon as one player remains unjailed.

The game board uses the dice faces and background from the `ludo/` folder. It shows the current player's name and a green `Player's Round` indicator; rolls and actions update the public match message for everyone to watch. Target menus list only players in that match. Lobbies close after 60 minutes. Active matches are kept in memory and end if the bot restarts.

## Voice channel (24/7)

| Command | What it does |
| --- | --- |
| `?join` | Join the voice channel you're in |
| `?join <channel>` | Join a voice channel by name, ID or #mention, e.g. `?join General` |
| `?leave` | Leave the voice channel |

Needs **Manage Server**. The bot sits muted and deafened in the channel and stays there until `?leave`.
If it gets kicked, dragged to another channel, or loses connection, it comes back by itself,
and it rejoins after restarts and deploys too. It needs the **Connect** permission in that channel.

## Guess The Number

Type `?gtn` (needs **Manage Server**) to open the setup panel. Pick a **Game Channel** from the menu,
then press **▶️ Start Game**. The bot picks a secret number; members type guesses in that channel.

Reactions on each guess: ❌ wrong, ⬆️ / ⬇️ higher / lower, 🔥 very close, ✅ correct,
🚫 outside the range, 🔁 not your turn, ⏳ cooldown, 🔒 out of guesses.

| Menu setting | What it does |
| --- | --- |
| 💬 Game Channel | Where the game is played |
| 🔢 Number Range | Lowest and highest number (default 1 – 1000) |
| 1️⃣ Set the Number | Pick the secret number yourself (starts a new round) |
| ⬆️ Higher or Lower Hints | React ⬆️ / ⬇️ on wrong guesses |
| ⚡ One Reaction Only | On by default: wrong guesses get just ⬆️ / ⬇️ (no ❌), so hints appear instantly. Discord lets a bot add only about 4 reactions a second per channel, so every extra reaction slows a busy game |
| 🔥 Hot / Cold Hint | React 🔥 when a guess is within 2% of the range |
| 🗑️ Delete Non-Numbers | Delete chat in the game channel (commands and staff messages are kept) |
| 🔁 Turn Guessing | Nobody can guess twice in a row (unless nobody else guesses for 10 seconds) |
| 🔒 Limited Guesses | Guesses per member each round (if everyone runs out, press **New Number**) |
| ⏳ Guess Cooldown | Seconds between a member's guesses |
| ♻️ Auto New Round | Start a new round 5 seconds after a win |
| ✍️ Win Message | Winner announcement — `{user} {username} {number} {guesses} {userguesses} {players} {time}` |
| 📩 Win DM | Private message to the winner (empty = off) |
| 👑 Winner Role | Role given to the winner, optionally only the latest winner keeps it |
| 🧹 Reset Leaderboard | Clear all wins and guesses |

Panel buttons: **Start / Stop Game**, **New Number**, **Show Number** (only you see it) and **Leaderboard**.

| Command | What it does |
| --- | --- |
| `?gtn start [#channel]` / `?gtn stop` | Start or stop the game (stopping reveals the number) |
| `?gtn lb` | Top 10 by wins |
| `?gtn stats [@member]` | Wins, guesses, guesses per win and rank |
| `?gtn info` | Current round: range, guesses so far, players, time, rules |

The secret number survives restarts. Guess counts for the round in progress are kept in memory, so a restart
mid-round resets those counts (wins already on the leaderboard are safe).
