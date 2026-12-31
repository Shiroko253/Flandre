const cron = require('node-cron');

function numberOrNull(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

function createMonitor(label, run, startupDelay, timezone) {
    let started = false;
    let running = false;
    let timer = null;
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
            if (started) return;
            try {
                task = cron.schedule('0 * * * *', () => safeRun(client), { timezone, noOverlap: true });
                timer = setTimeout(() => {
                    timer = null;
                    safeRun(client);
                }, startupDelay);
                started = true;
            } catch (error) {
                if (timer) clearTimeout(timer);
                timer = null;
                throw error;
            }
        },
        async stop() {
            if (timer) clearTimeout(timer);
            timer = null;
            const current = task;
            task = null;
            started = false;
            if (current) await current.destroy();
        }
    };
}

module.exports = { createMonitor, numberOrNull };
