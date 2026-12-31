require('dotenv').config();
const fs = require('fs');
const path = require('path');
// 從其他資料夾啟動時，也能讀到機器人根目錄的 .env
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { Client, GatewayIntentBits, REST, Routes, Collection, MessageFlags } = require('discord.js');
const { prepareInteraction } = require('./utils/interactions');

// ✨ 嘿嘿，先偷偷把祕密環境變數讀進來 ✨
const TOKEN = process.env.TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID;
const OWNER_ID = process.env.OWNER_ID; // 嗯？就是主人的 UID 啦♪

const missing = ['TOKEN', 'CLIENT_ID', 'GUILD_ID'].filter(key => !process.env[key]?.trim());
if (missing.length > 0) {
    console.error(`芙蘭：還缺少環境變數 ${missing.join('、')}，請主人檢查 .env 後再啟動唷！`);
    process.exit(1);
}
if (!OWNER_ID) {
    console.warn('芙蘭：沒有設定 OWNER_ID，主人專用的指令暫時都不能使用唷！');
}

// 🧩 建立 Discord client（intents 要小心設定，不然會炸掉喔）
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent // ← 少了這個就聽不到人說什麼啦！
    ],
    allowedMentions: { parse: [], repliedUser: false }
});

// 🎀 把指令都收集起來，放進小盒子裡
client.commands = new Collection();

// 📚 現在開始翻 command 資料夾，找到能用的指令～
const commands = [];
const commandsPath = path.join(__dirname, 'commands');
const commandFiles = fs.readdirSync(commandsPath).filter(file => file.endsWith('.js')).sort();
const failList = [];

for (const file of commandFiles) {
    try {
        const command = require(`./commands/${file}`);
        // 只挑有 SlashCommandBuilder 的孩子才收
        if (command.data && typeof command.data.toJSON === 'function' && typeof command.execute === 'function') {
            const json = command.data.toJSON();
            if (client.commands.has(json.name)) {
                throw new Error(`重複的指令名稱：${json.name}`);
            }
            client.commands.set(json.name, command);
            commands.push(json);
        } else {
            // 咦？格式怪怪的，先丟進壞掉清單！
            failList.push({ file, name: command?.data?.name || '(未知)' });
        }
    } catch (err) {
        // 讀取爆炸了 (砰！)
        console.error(`讀取指令 ${file} 失敗:`, err.message);
        failList.push({ file, name: '(讀取失敗)' });
    }
}

// 🪄 把指令註冊到伺服器裡去，咻～
const rest = new REST({ version: '10' }).setToken(TOKEN);
(async () => {
    try {
        if (failList.length > 0 || commands.length === 0) {
            console.error('這些小傢伙註冊失敗了：');
            failList.forEach(fail => {
                console.error(`檔案：${fail.file}，名字：${fail.name}`);
            });
            console.error('芙蘭：指令沒有完整載入，這次先保留伺服器原本的指令，避免不小心刪掉唷！');
            return;
        }
        const data = await rest.put(
            Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
            { body: commands }
        );
        console.log(`成功裝進去 ${data.length}/${commandFiles.length} 個指令了喔！`);
        console.log('耶～所有指令都乖乖註冊成功了！');
    } catch (error) {
        console.error('啊咧，Guild 註冊 API 爆炸啦:', error);
    }
})();

// 🎉 接下來翻 events 資料夾，把活動也綁好
const eventsPath = path.join(__dirname, 'events');
const eventFiles = fs.readdirSync(eventsPath).filter(file => file.endsWith('.js'));
const loadedEvents = [];
for (const file of eventFiles) {
    try {
        const event = require(`./events/${file}`);
        if (!event || typeof event.name !== 'string' || typeof event.execute !== 'function') {
            throw new Error('事件格式不正確');
        }
        const listener = async (...args) => {
            try {
                await event.execute(...args, client);
            } catch (error) {
                console.error(`執行事件 ${file} 失敗:`, error);
            }
        };
        if (event.once) {
            client.once(event.name, listener);
        } else {
            client.on(event.name, listener);
        }
        loadedEvents.push(event);
    } catch (error) {
        console.error(`讀取事件 ${file} 失敗:`, error.message);
    }
}

client.on('error', error => console.error('[client] Discord 發生錯誤:', error));
client.on('shardError', error => console.error('[client] 連線發生錯誤:', error));

// 🎀 有人戳 slash 指令了！快看快看～
client.on('interactionCreate', async interaction => {
    if (!interaction.isCommand()) return;

    const session = prepareInteraction(interaction);
    const wrapped = session.proxy;
    try {
        const command = client.commands.get(interaction.commandName);
        if (!command) {
            await wrapped.reply({ content: '芙蘭：芙蘭不認識這個指令唷，可能已經更新了～', flags: MessageFlags.Ephemeral });
            await session.settle();
            return;
        }

        // 只有主人才可以用的指令喔，哼哼
        if (command.ownerOnly) {
            if (!OWNER_ID || interaction.user.id !== OWNER_ID) {
                await wrapped.reply({ content: '只有主人才能用這個啦！', flags: MessageFlags.Ephemeral });
                await session.settle();
                return;
            }
        }

        if (!interaction.guild) {
            await wrapped.reply({ content: '芙蘭：這個指令只能在伺服器裡使用喔！', flags: MessageFlags.Ephemeral });
            await session.settle();
            return;
        }

        await command.execute(wrapped, client);
        await session.finish();
    } catch (error) {
        await session.fail(error);
    }
});

// 🌸 當主人叫我關閉的時候，我就乖乖收尾
let stopping = false;
async function shutdown(code = 0) {
    if (stopping) return;
    stopping = true;
    for (const event of loadedEvents) {
        try {
            if (typeof event.stop === 'function') await event.stop();
        } catch (error) {
            console.error('停止事件失敗:', error);
        }
    }
    try {
        await client.destroy();
    } catch (error) {
        console.error('關閉機器人失敗:', error);
        code = 1;
    }
    process.exit(code);
}
client.shutdownBot = () => shutdown(0);
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

// 🌙 登入，進去伺服器裡陪大家玩囉！
client.login(TOKEN).catch(error => {
    console.error('芙蘭：登入 Discord 失敗了 QQ', error.message || error);
    return shutdown(1);
});
