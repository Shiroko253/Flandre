const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { notice, fetchMember, checkHierarchy, checkBotPermission } = require('../utils/moderation');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('banlist')
        .setDescription('📜 芙蘭朵露來幫你翻出封鎖名單！（僅限管理員）')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
    async execute(interaction) {
        // 🛑 權限檢查
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
            const embed = new EmbedBuilder()
                .setTitle('欸欸，不行喔！')
                .setDescription('芙蘭想要打開封鎖名單，可是你不是管理員啦～乖乖等管理員來吧♪')
                .setColor(0xff3366)
                .setFooter({ text: '芙蘭朵露・斯卡蕾特 | 東方Project' });
            return interaction.reply({ embeds: [embed], flags: 64 });
        }

        // 📚 抓取封鎖名單
        if (!await checkBotPermission(interaction, PermissionFlagsBits.BanMembers, '封鎖成員')) return;
        let bans;
        try {
            bans = await interaction.guild.bans.fetch({ limit: 1000 });
        } catch (error) {
            console.error('[banlist] 取得封鎖名單失敗:', error);
            return notice(interaction, '💔 翻不出封鎖名單', '芙蘭：芙蘭現在翻不到封鎖名單，等一下再試試看吧～', 0xff3366);
        }

        // 沒有封鎖紀錄
        if (!bans.size) {
            const embed = new EmbedBuilder()
                .setTitle('封鎖名單空空的！')
                .setDescription('哇～這裡超和平的耶！芙蘭也想要在這裡一起玩♡')
                .setColor(0xffc300)
                .setFooter({ text: '芙蘭朵露・斯卡蕾特 | 東方Project' });
            return interaction.reply({ embeds: [embed], flags: 64 });
        }

        // 有封鎖名單：限制在 Discord 的 4096 字以內
        const entries = [];
        let length = 0;
        for (const b of bans.values()) {
            const entry = '• **' + b.user.tag + '** (' + b.user.id + ')';
            if (length + entry.length + 1 > 3900) break;
            entries.push(entry);
            length += entry.length + 1;
        }
        if (entries.length < bans.size || bans.size === 1000) {
            entries.push('…可能還有更多被封鎖的人，芙蘭先列出前 ' + entries.length + ' 位唷～');
        }

        const embed = new EmbedBuilder()
            .setTitle('💥 封鎖名單翻出來啦！')
            .setDescription(
                entries.join('\n')
            )
            .setColor(0xff3366)
            .setFooter({ text: `總共有 ${bans.size} 個人被炸飛～ | 芙蘭朵露・斯卡蕾特`, iconURL: interaction.client.user.displayAvatarURL() });

        await interaction.reply({ embeds: [embed], flags: 64 });
    }
};
