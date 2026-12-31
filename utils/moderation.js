const { EmbedBuilder, MessageFlags } = require('discord.js');

function notice(interaction, title, description, color = 0xffc300) {
    const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle(title)
        .setDescription(description)
        .setFooter({
            text: '芙蘭朵露・斯卡蕾特 | 東方Project',
            iconURL: interaction.client.user.displayAvatarURL()
        });
    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

function fetchMember(guild, id) {
    if (!guild) return Promise.resolve(null);
    // 沒有 GuildMembers intent，快取可能是舊資料，管理指令一律重新取得
    return Promise.resolve()
        .then(() => guild.members.fetch({ user: id, force: true }))
        .catch(() => null);
}

// 回傳 true 代表可以繼續，false 代表已經拒絕
async function checkHierarchy(interaction, target) {
    const guild = interaction.guild;
    if (!guild) {
        await notice(interaction, '⛔ 只能在伺服器使用', '芙蘭：這個指令只能在伺服器裡使用喔！');
        return false;
    }
    if (target.id === interaction.user.id) {
        await notice(interaction, '🙅 不能對自己使用！', '芙蘭：不能對自己下這個指令啦～');
        return false;
    }
    if (target.id === guild.ownerId) {
        await notice(interaction, '👑 不能對群主動手！', '芙蘭：這可是群主耶，芙蘭才不敢亂來呢！');
        return false;
    }
    if (interaction.user.id === guild.ownerId) return true;

    const moderator = await fetchMember(guild, interaction.user.id);
    if (!moderator?.roles?.highest || !target.roles?.highest) {
        await notice(interaction, '❓ 無法確認身分組', '芙蘭：芙蘭確認不了你們的身分組，等等再試一次吧～');
        return false;
    }
    if (moderator.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
        await notice(interaction, '⛔ 身分組不夠高！', '芙蘭：對方的身分組和你一樣高，或是比你還高，芙蘭不能幫你動手唷！');
        return false;
    }
    return true;
}

async function getBotMember(guild) {
    if (!guild) return null;
    return guild.members.me || fetchMember(guild, guild.client?.user?.id);
}

async function checkBotPermission(interaction, permission, label) {
    const bot = await getBotMember(interaction.guild);
    if (bot?.permissions?.has(permission)) return true;
    await notice(interaction, '⛔ 芙蘭的權限不夠！', `芙蘭：主人還沒給我 **${label}** 權限啦～快去幫芙蘭加上吧！`, 0xff3366);
    return false;
}

module.exports = { notice, fetchMember, checkHierarchy, checkBotPermission };
