const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { notice, fetchMember, checkHierarchy, checkBotPermission } = require('../utils/moderation');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('unban')
        .setDescription('芙蘭朵露・斯卡蕾特準備放人出來！（僅限管理員）')
        .addStringOption(option =>
            option
                .setName('userid')
                .setDescription('要放出來的小可憐 ID')
                .setRequired(true)
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async execute(interaction) {
        // 🔒 權限判斷（管理員）
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
            const noPermEmbed = new EmbedBuilder()
                .setColor(0xff3366)
                .setTitle('🚫 權限不夠唷！')
                .setDescription('芙蘭朵露看得出你不是管理員，不能隨便把小可憐放出來啦！')
                .setFooter({
                    text: '芙蘭朵露・斯卡蕾特 | 東方Project',
                    iconURL: interaction.client.user.displayAvatarURL()
                });
            return interaction.reply({ embeds: [noPermEmbed], flags: 64 });
        }

        const userId = interaction.options.getString('userid', true).trim();
        if (!/^[0-9]{17,20}$/.test(userId)) {
            return notice(interaction, '❓ 用戶 ID 不正確', '芙蘭：請輸入正確的 Discord 用戶 ID（17～20 位數字）唷～');
        }
        if (!await checkBotPermission(interaction, PermissionFlagsBits.BanMembers, '封鎖成員')) return;

        try {
            await interaction.guild?.members.unban(userId);
        } catch (error) {
            const failEmbed = new EmbedBuilder()
                .setColor(0xffc300)
                .setTitle('😢 放不出來 QQ')
                .setDescription('芙蘭朵露沒辦法放這位小可憐出來，請確認用戶 ID 正確，或者他真的有被封禁唷！')
                .setFooter({
                    text: '芙蘭朵露・斯卡蕾特 | 東方Project',
                    iconURL: interaction.client.user.displayAvatarURL()
                });
            return interaction.reply({ embeds: [failEmbed], flags: 64 });
        }


        const now = new Date();
        const embed = new EmbedBuilder()
            .setColor(0xff3366)
            .setTitle('🔓 芙蘭朵露把人放出來了！')
            .setDescription(`小可憐 <@${userId}> 已經被芙蘭朵露放出來啦！\n希望你這次要乖一點唷～`)
            .addFields(
                { name: '🆔 用戶 ID', value: userId, inline: true },
                { name: '⏰ 時間', value: now.toLocaleString('zh-TW', { hour12: false, timeZone: 'Asia/Taipei' }), inline: true },
                { name: '👮 操作管理員', value: interaction.user.tag, inline: false }
            )
            .setFooter({
                text: '芙蘭朵露・斯卡蕾特 | 東方Project',
                iconURL: interaction.client.user.displayAvatarURL()
            })
            .setTimestamp();

        return interaction.reply({ embeds: [embed] }); // ✅ 公開
    }
};
