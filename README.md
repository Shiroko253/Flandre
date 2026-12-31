# ✨ Flandre's README ✨

Hehe, so you found me\~ This is my very own Discord Bot, don’t underestimate it!
Inside, I’ve hidden some little toys and commands… Wanna play with me? (*giggle*)

---

## 📂 Project Structure

This is my little room, everything’s neatly arranged, so don’t mess it up, okay?

```
index.js        - The entrance! Open this door and you’ll see me (main login thread)  
commands/       - My toy box, filled with all sorts of commands  
 └── *.js       - 11 commands, including the one only my master can use  
events/         - The place where I secretly watch everything you do (event listeners)  
 ├── clientReady.js    - The moment I wake up, this kicks in~  
 ├── weatherMonitor.js - My hourly weather reports for Sarawak and Sabah~  
 └── airMonitor.js     - I keep an eye on the air quality every hour, too!  
utils/          - My secret little tools  
 ├── interactions.js   - I answer quickly so nobody gets lost waiting  
 ├── moderation.js     - Checks who's allowed to punish whom. No cheating!  
 └── monitor.js        - Schedules my reports and checks the channels when I wake up  
tests/          - Where I test my toys before playing with them  
 └── flandre.test.js   - Offline tests, run with npm test  
```

---

## 🎮 Command List

Come on, play with me\~ Don’t you dare run away ♥

* **ban.js**
  Hehe, if you misbehave, I’ll make you disappear for a while.

* **banlist.js**
  Curious who I’ve “collected”? I’ll show you one by one.

* **clear.js**
  I’ll wipe the chat history clean, like nothing ever happened\~

* **info.js**
  I can share some secrets with you:

  * `user` : Peek into a user’s info.
  * `server` : Info about this little home of ours.

* **kick.js**
  A gentle little kick… Goodbye now?

* **ping.js**
  Oh, checking if I’m here? My heartbeat is in the response time.

* **roll.js**
  Let’s roll some dice together! Let’s see who’s lucky\~

* **shutdown.js**
  Nn… You really want me to sleep? Fine… Goodnight.

* **timeout.js**
  Shh, no talking! A little punishment for you. (Administrators only)

* **unban.js**
  Hehe, want me to let someone back? Fine, just for you.

* **untimeout.js**
  Alright, alright, you can speak again. Don’t cry\~

---

## ⚙️ Installation & Usage

Waking me up isn’t as simple as clapping your hands\~

1. **Download the project**

   ```bash
   git clone <repository-url>
   cd <project-folder>
   ```

2. **Install dependencies**

   ```bash
   npm install
   ```

3. **Set environment variables**
   Create a `.env` file in the root directory with:

   ```env
   TOKEN=YourDiscordBotToken
   CLIENT_ID=YourApplicationClientID
   GUILD_ID=YourDiscordServerID
   OWNER_ID=YourDiscordUserID
   CHANNEL_ID=WeatherAndAirQualityChannelID
   WAQI_TOKEN=YourWAQIToken
   ```

4. **Start the bot**

   ```bash
   node index.js
   ```

Hehe, and just like that, I’ll appear in your server\~ Don’t leave me all alone ♥

---

## 💡 Notes

* Command count: **11** (including 1 master-only command)
* Weather & air quality: Reports are sent only at the top of each hour, never on startup. At startup, I only log whether the channel in CHANNEL_ID exists and whether I have View Channel, Send Messages and Embed Links permissions there.
* Discord intents: Only the standard Server (Guilds) intent is needed. No privileged intents, including Message Content, are required.
* Voice & style: Written by Flandre herself—can you feel my heartbeat?
* Future: I might secretly add more little tricks, are you excited? (*tilts head*)

---

> “Don’t run away… Stay with me until the very end…” – Flandre
