const { MessageFlags } = require('discord.js');

function flagBits(payload) {
    if (!payload || typeof payload !== 'object') return 0;
    const flags = payload.flags;
    let bits = 0;
    if (Array.isArray(flags)) bits = flags.reduce((sum, flag) => sum | Number(flag), 0);
    else if (flags && typeof flags === 'object') bits = Number(flags.bitfield ?? 0);
    else if (flags) bits = Number(flags);
    if (payload.ephemeral) bits |= MessageFlags.Ephemeral;
    return bits;
}

function isPrivate(payload) {
    return Boolean(flagBits(payload) & MessageFlags.Ephemeral);
}

function withFlags(payload, bits) {
    const result = typeof payload === 'string' ? { content: payload } : { ...payload };
    delete result.ephemeral;
    delete result.flags;
    if (bits) result.flags = bits;
    return result;
}

function isExpired(error) {
    return error?.code === 10062 || error?.code === 10015;
}

// 指令較慢時先回應 Discord，避免超過 3 秒而出現 10062
function prepareInteraction(interaction, delay = 2000) {
    let started = false;
    let autoPromise = null;
    let autoError = null;
    let delivered = false;
    let expired = false;

    const timer = setTimeout(() => {
        if (started || interaction.deferred || interaction.replied) return;
        started = true;
        autoPromise = Promise.resolve()
            .then(() => interaction.deferReply())
            .catch(error => {
                autoError = error;
                if (isExpired(error)) expired = true;
                console.error('[interaction] 延遲回應失敗:', error.message || error);
            });
    }, delay);

    async function reply(payload) {
        clearTimeout(timer);
        if (!autoPromise) {
            started = true;
            try {
                const result = await interaction.reply(payload);
                delivered = true;
                return result;
            } catch (error) {
                if (isExpired(error)) expired = true;
                throw error;
            }
        }

        await autoPromise;
        if (autoError) throw autoError;
        if (delivered) {
            const error = new Error('這個互動已經回覆過了');
            error.code = 'InteractionAlreadyReplied';
            throw error;
        }

        const bits = flagBits(payload);
        const otherFlags = bits & ~MessageFlags.Ephemeral;
        try {
            let result;
            if (isPrivate(payload)) {
                result = await interaction.followUp(withFlags(payload, bits));
                delivered = true;
                await interaction.deleteReply().catch(error => {
                    console.error('[interaction] 刪除暫存回覆失敗:', error.message || error);
                });
            } else {
                result = await interaction.editReply(withFlags(payload, otherFlags));
                delivered = true;
            }
            return result;
        } catch (error) {
            if (isExpired(error)) expired = true;
            throw error;
        }
    }

    async function deferReply(options) {
        clearTimeout(timer);
        if (autoPromise) {
            await autoPromise;
            if (autoError) throw autoError;
            return;
        }
        started = true;
        return interaction.deferReply(options);
    }

    const proxy = new Proxy(interaction, {
        get(target, prop) {
            if (prop === 'reply') return reply;
            if (prop === 'deferReply') return deferReply;
            const value = Reflect.get(target, prop, target);
            return typeof value === 'function' ? value.bind(target) : value;
        },
        set(target, prop, value) {
            return Reflect.set(target, prop, value, target);
        }
    });

    async function settle() {
        clearTimeout(timer);
        if (autoPromise) await autoPromise;
    }

    async function fail(error) {
        await settle();
        console.error(error);
        if (expired || isExpired(error)) {
            console.warn('[interaction] 互動已過期，芙蘭無法再回覆。');
            return;
        }
        const payload = { content: '嗚嗚，剛剛執行指令時爆炸了！', flags: MessageFlags.Ephemeral };
        try {
            if (autoPromise && !autoError && !delivered) {
                await reply(payload);
            } else if (interaction.deferred && !interaction.replied && !delivered) {
                await interaction.editReply({ content: payload.content, embeds: [], components: [] });
            } else if (interaction.replied || interaction.deferred || delivered) {
                await interaction.followUp(payload);
            } else {
                started = true;
                await interaction.reply(payload);
            }
        } catch (replyError) {
            console.error('[interaction] 無法送出錯誤訊息:', replyError?.message || replyError);
        }
    }

    async function finish() {
        await settle();
        if (expired || delivered || interaction.replied) return;
        try {
            const payload = { content: '芙蘭：這個指令沒有可以回覆的內容唷～', flags: MessageFlags.Ephemeral };
            if (interaction.deferred) {
                if (autoPromise) await reply(payload);
                else await interaction.editReply({ content: payload.content });
            } else {
                await reply(payload);
            }
        } catch (error) {
            console.error('[interaction] 無法完成回覆:', error?.message || error);
        }
    }

    return { proxy, fail, finish, settle };
}

module.exports = { prepareInteraction };
