const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, InteractionContextType } = require('discord.js');
const { notice, fetchMember, checkHierarchy, checkBotPermission } = require('../utils/moderation');

const MAX_DURATION = 28 * 24 * 60 * 60 * 1000;

// 純數字視為分鐘；也支援 30s、10m、2h、1d、1d2h，以及中文單位
function parseDuration(input) {
    if (typeof input !== 'string') return null;
    const value = input.trim().toLowerCase();
    if (!value || value.length > 50) return null;

    let total = 0;
    if (/^\d+$/.test(value)) {
        total = Number(value) * 60 * 1000;
    } else {
        const units = {
            s: 1000, '秒': 1000, '秒鐘': 1000,
            m: 60 * 1000, '分': 60 * 1000, '分鐘': 60 * 1000,
            h: 60 * 60 * 1000, '小時': 60 * 60 * 1000, '時': 60 * 60 * 1000,
            d: 24 * 60 * 60 * 1000, '天': 24 * 60 * 60 * 1000, '日': 24 * 60 * 60 * 1000,
            w: 7 * 24 * 60 * 60 * 1000, '週': 7 * 24 * 60 * 60 * 1000, '周': 7 * 24 * 60 * 60 * 1000
        };
        const compact = value.replace(/\s+/g, '');
        const pattern = /(\d+)(分鐘|秒鐘|小時|秒|分|時|天|日|週|周|[smhdw])/gy;
        let consumed = 0;
        let match;
        while (consumed < compact.length && (match = pattern.exec(compact)) !== null) {
            total += Number(match[1]) * units[match[2]];
            consumed = pattern.lastIndex;
        }
        if (consumed !== compact.length) return null;
    }
    if (!Number.isSafeInteger(total) || total < 1000 || total > MAX_DURATION) return null;
    return total;
}

function formatDuration(ms) {
    const parts = [];
    let rest = ms / 1000;
    for (const [size, label] of [[86400, '天'], [3600, '小時'], [60, '分鐘'], [1, '秒']]) {
        const count = Math.floor(rest / size);
        if (count > 0) {
            parts.push(`${count} ${label}`);
            rest -= count * size;
        }
    }
    return parts.join(' ');
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('timeout')
        .setDescription('噓…暫時封印成員，讓他安靜一下！')
        .addUserOption(option =>
            option.setName('target')
                .setDescription('要封印的調皮成員')
                .setRequired(true))
        .addStringOption(option =>
            option.setName('duration')
                .setDescription('封印多久，例如 30s、10m、2h、1d（純數字為分鐘，最多 28 天）')
                .setMaxLength(50)
                .setRequired(true))
        .addStringOption(option =>
            option.setName('reason')
                .setDescription('芙蘭要封印他的理由？')
                .setMaxLength(400)
                .setRequired(false))
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .setContexts(InteractionContextType.Guild),

    async execute(interaction) {
        if (!interaction.guild) {
            return notice(interaction, '⛔ 只能在伺服器使用', '芙蘭：這個魔法只能在伺服器裡使用喔！');
        }
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) {
            return notice(interaction, '🚫 權限不夠唷！', '芙蘭：只有擁有 **管理成員** 權限的人才能使用這個指令喔！', 0xff3366);
        }

        const target = interaction.options.getUser('target', true);
        const duration = parseDuration(interaction.options.getString('duration', true));
        const reasonInput = interaction.options.getString('reason')?.trim();
        const reason = reasonInput || '主人沒說理由，芙蘭只是想讓他安靜一下～';

        if (duration === null) {
            return notice(interaction, '⏳ 時間怪怪的！', '芙蘭：請輸入 1 秒到 28 天之間的時間，例如 `30s`、`10m`、`2h`、`1d2h`。純數字會當成**分鐘**唷！');
        }
        if (reason.length > 400) {
            return notice(interaction, '📜 理由太長啦！', '芙蘭：理由最多只能寫 400 個字唷～');
        }
        if (target.id === interaction.user.id) {
            return notice(interaction, '🙅 不能封印自己！', '芙蘭：不可以封印自己啦，芙蘭才不幫忙呢！');
        }
        if (target.id === interaction.guild.ownerId) {
            return notice(interaction, '👑 封印不了群主！', '芙蘭：芙蘭才不敢封印群主啦！會被姊姊罵的！');
        }
        if (target.id === interaction.client.user.id || target.bot) {
            return notice(interaction, '🤖 不能封印機器人！', '芙蘭：機器人之間要好好相處，芙蘭不會封印自己或其他機器人唷！');
        }

        if (!await checkBotPermission(interaction, PermissionFlagsBits.ModerateMembers, '管理成員')) return;

        const member = await fetchMember(interaction.guild, target.id);
        if (!member) {
            return notice(interaction, '❓ 找不到成員', `芙蘭：芙蘭找不到這個人（ID: **${target.id}**）…是不是偷偷躲起來了呀？`);
        }
        if (member.permissions.has(PermissionFlagsBits.Administrator)) {
            return notice(interaction, '🛡️ 封印不了管理員！', '芙蘭：Discord 不允許封印管理員，芙蘭的魔法對他沒用啦！');
        }
        if (!await checkHierarchy(interaction, member)) return;
        if (!member.moderatable) {
            return notice(interaction, '💢 封印失敗！', '芙蘭：芙蘭封印不了這位成員！請確認芙蘭有 **管理成員** 權限，而且身分組比對方高。');
        }

        const auditReason = `${interaction.user.tag}：${reason}`.slice(0, 512);
        try {
            // 留一點時間給網路傳輸，避免上限 28 天因時鐘誤差被 Discord 拒絕
            const applied = duration === MAX_DURATION ? duration - 5000 : duration;
            await member.timeout(applied, auditReason);
        } catch (error) {
            console.error('[timeout] 封印失敗:', error);
            return notice(interaction, '💔 芙蘭的魔法失敗啦……', '芙蘭：芙蘭沒辦法封印這位成員！\n請檢查芙蘭是否有 **管理成員** 權限，或身分組位置是否足夠高。', 0x808080);
        }

        const end = Math.floor((Date.now() + duration) / 1000);
        const embed = new EmbedBuilder()
            .setColor(0xff3366)
            .setTitle('✨ 芙蘭的封印魔法！✨')
            .setDescription(`噗哈哈！<@${target.id}> 被芙蘭封印啦！\n乖乖待著，下次不要再調皮囉～♡`)
            .addFields(
                { name: '👤 成員', value: `${target.tag} (<@${target.id}>)`, inline: false },
                { name: '⏳ 封印時間', value: formatDuration(duration), inline: true },
                { name: '⏰ 解除時間', value: `<t:${end}:F>`, inline: true },
                { name: '📌 原因', value: reason, inline: false },
                { name: '👮 操作管理員', value: interaction.user.tag, inline: false }
            )
            .setFooter({
                text: '芙蘭朵露・斯卡蕾特 | 東方Project',
                iconURL: interaction.client.user.displayAvatarURL()
            })
            .setTimestamp();

        return interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
    },
    parseDuration
};
