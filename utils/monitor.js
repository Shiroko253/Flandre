const cron = require('node-cron');
const { PermissionFlagsBits } = require('discord.js');

function numberOrNull(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

function createMonitor(label, run, timezone) {
    let started = false;
    let running = false;
    let task = null;

    async function safeRun(client) {
        if (running) {
            console.warn('[' + label + '] 上一次檢查尚未結束，跳過這次推播');
            return;
        }
        running = true;
        try {
            await run(client);
        } catch (error) {
            console.error('[' + label + '] 執行監控失敗:', error?.message || error);
        } finally {
            running = false;
        }
    }

    return {
        start(client) {
            if (started) return false;
            try {
                task = cron.schedule('0 * * * *', () => safeRun(client), { timezone, noOverlap: true });
                started = true;
                return true;
            } catch (error) {
                throw error;
            }
        },
        async stop() {
            const current = task;
            task = null;
            started = false;
            if (current) await current.destroy();
        }
    };
}

// 只記錄檢查結果，不會向頻道發送訊息
async function checkMonitorChannel(client, label, channelId) {
    const prefix = '[' + label + '] ';
    if (!channelId) {
        console.warn(prefix + '未設定 CHANNEL_ID，無法檢查推播頻道');
        return false;
    }
    try {
        const channel = await client.channels.fetch(channelId);
        if (!channel || typeof channel.isTextBased !== 'function' || !channel.isTextBased() || typeof channel.send !== 'function') {
            console.error(prefix + '芙蘭找不到可用的推播頻道:', channelId);
            return false;
        }
        const guild = channel.guild;
        let me = guild?.members?.me;
        if (!me && guild?.members && client.user?.id) {
            me = await guild.members.fetch({ user: client.user.id });
        }
        if (!me || typeof channel.permissionsFor !== 'function') {
            console.error(prefix + '芙蘭無法確認推播頻道的權限:', channelId);
            return false;
        }
        const permissions = channel.permissionsFor(me);
        const required = [
            [PermissionFlagsBits.ViewChannel, 'ViewChannel（檢視頻道）'],
            [PermissionFlagsBits.SendMessages, 'SendMessages（傳送訊息）'],
            [PermissionFlagsBits.EmbedLinks, 'EmbedLinks（嵌入連結）']
        ];
        const missing = required
            .filter(([permission]) => !permissions || !permissions.has(permission))
            .map(([, name]) => name);
        if (missing.length > 0) {
            console.error(prefix + '芙蘭在推播頻道 ' + channelId + ' 缺少權限：' + missing.join('、') + '，請主人幫芙蘭加上喔！');
            return false;
        }
        console.log(prefix + '推播頻道檢查完成，芙蘭可以在這裡推播喔：' + channelId);
        return true;
    } catch (error) {
        console.error(prefix + '檢查推播頻道失敗:', channelId, error?.message || error);
        return false;
    }
}

module.exports = { createMonitor, numberOrNull, checkMonitorChannel };
