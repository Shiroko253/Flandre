const { EmbedBuilder } = require('discord.js');
const { createMonitor, numberOrNull, checkMonitorChannel } = require('../utils/monitor');

const WAQI_TOKEN = process.env.WAQI_TOKEN;
const CHANNEL_ID = process.env.CHANNEL_ID;
const TZ = 'Asia/Kuching'; // 🌸 沙撈越當地時區 (UTC+8)

// 沙撈越 + 沙巴重點城市
const STATIONS = {
    'Kuching': 'kuching',
    'Sibu': 'sibu',
    'Miri': 'miri',
    'Kota Kinabalu': 'kota-kinabalu',
    'Sandakan': 'sandakan',
};

// 記憶上一次 AQI 用來對比趨勢
const lastAqi = {};

function getAqiInfo(aqi) {
    if (aqi <= 50) return { level: '🟢 良好', advice: '很適合出門跑步！', color: 0x2ecc71 };
    if (aqi <= 100) return { level: '🟡 普通', advice: '可以跑步，敏感的人注意一下～', color: 0xf1c40f };
    if (aqi <= 150) return { level: '🟠 對敏感族群不健康', advice: '不建議激烈戶外運動', color: 0xe67e22 };
    if (aqi <= 200) return { level: '🔴 不健康', advice: '別出門跑了，待在室內比較好', color: 0xe74c3c };
    if (aqi <= 300) return { level: '🟣 非常不健康', advice: '請避免所有戶外活動', color: 0x9b59b6 };
    return { level: '🟤 危險', advice: '待在室內，關緊門窗！', color: 0x7f1d1d };
}

function getTrend(city, currentAqi) {
    const prev = lastAqi[city];

    if (prev === undefined) return '🆕 首次記錄';
    const diff = currentAqi - prev;
    if (diff > 0) return `🔺 上升 +${diff}`;
    if (diff < 0) return `🔽 下降 ${diff}`;
    return '➡️ 持平';
}

// 🌸 修復 1：WAQI 經常不給 dominentpol，改從 iaqi 自動計算主要污染物
function getDominantPol(data) {
    const dom = data?.data?.dominentpol;
    if (typeof dom === 'string' && dom && dom !== '-') return dom.toUpperCase();

    const iaqi = data?.data?.iaqi || {};
    let bestKey = null;
    let bestVal = -Infinity;
    // iaqi 也包含溫度、濕度、氣壓和風速，這些不能算成污染物
    for (const key of ['pm25', 'pm10', 'pm1', 'o3', 'no2', 'so2', 'co', 'no', 'nox', 'nh3']) {
        const v = numberOrNull(iaqi[key]?.v);
        if (v !== null && v > bestVal) {
            bestVal = v;
            bestKey = key;
        }
    }
    return bestKey ? bestKey.toUpperCase() : '資料未提供';
}

// WAQI 的 iso 是完整時間，v 才是 Unix 秒數；s 是測站當地時間字串
function formatStationTime(time) {
    if (!time || typeof time !== 'object') return '未知時間';
    let d = null;
    if (typeof time.iso === 'string') d = new Date(time.iso);
    if (!d || Number.isNaN(d.getTime())) {
        const seconds = numberOrNull(time.v);
        d = seconds ? new Date(seconds * 1000) : null;
    }
    if (!d || Number.isNaN(d.getTime())) {
        if (typeof time.s === 'string' && typeof time.tz === 'string') {
            d = new Date(time.s.replace(' ', 'T') + time.tz);
        }
    }
    if (!d || Number.isNaN(d.getTime())) return '未知時間';
    try {
        return d.toLocaleString('sv-SE', { timeZone: TZ, hour12: false });
    } catch (e) {
        return d.toISOString();
    }
}

async function fetchStation(cityName, slug) {
    if (!WAQI_TOKEN) return null;
    const url = `https://api.waqi.info/feed/${slug}/?token=${encodeURIComponent(WAQI_TOKEN)}`;
    try {
        const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
        if (!res.ok) {
            console.warn('[on_air] 取得 ' + cityName + ' 失敗: HTTP ' + res.status);
            return null;
        }
        const data = await res.json();
        if (!data || data.status !== 'ok' || !data.data || typeof data.data !== 'object') {
            console.warn('[on_air] ' + cityName + ' 回傳的資料無效');
            return null;
        }

        const aqiValue = numberOrNull(data.data.aqi);
        if (aqiValue === null || aqiValue < 0) return null;
        const aqi = Math.trunc(aqiValue);

        return {
            city: cityName,
            aqi,
            time: formatStationTime(data.data?.time),
            dominent: getDominantPol(data),
        };
    } catch (e) {
        console.error(`[on_air] 取得 ${cityName} 失敗:`, e.message);
        return null;
    }
}

async function runAirCheck(client) {
    if (!CHANNEL_ID) {
        console.warn('[on_air] 未設定 CHANNEL_ID，跳過推播');
        return;
    }
    if (!WAQI_TOKEN) {
        console.warn('[on_air] 未設定 WAQI_TOKEN，跳過推播');
        return;
    }

    console.log('[on_air] 開始檢查沙撈越與沙巴空氣品質...');
    const results = [];

    const fetched = await Promise.all(Object.entries(STATIONS).map(([name, slug]) => fetchStation(name, slug)));
    results.push(...fetched.filter(Boolean));

    if (results.length === 0) {
        console.warn('[on_air] 沒有成功取得任何測站資料');
        return;
    }

    const maxAqi = Math.max(...results.map(r => r.aqi));
    const { color } = getAqiInfo(maxAqi);

    const embed = new EmbedBuilder()
        .setTitle('🌸 沙撈越 & 沙巴 空氣品質報告')
        .setDescription('芙蘭幫你盯著空氣呢～不聽話的污染物要被炸掉喔！')
        .setColor(color)
        .setTimestamp()
        .setFooter({ text: '資料來源：WAQI • 每 1 小時正點更新' });

    const failedCities = Object.keys(STATIONS).filter((city, index) => !fetched[index]);
    if (failedCities.length > 0) {
        embed.setDescription(embed.data.description + '\n\n⚠️ 暫時抓不到：' + failedCities.join('、'));
    }

    for (const item of results) {
        const { level, advice } = getAqiInfo(item.aqi);
        const trend = getTrend(item.city, item.aqi);

        embed.addFields({
            name: `📍 ${item.city}`,
            value: [
                `**AQI：${item.aqi}** (${trend})`,
                `等級：${level}`,
                `主要污染物：\`${item.dominent}\``,
                `**🏃 跑步建議：** ${advice}`,
                `更新時間：${item.time}`,
            ].join('\n'),
            inline: false,
        });
    }

    try {
        const channel = await client.channels.fetch(CHANNEL_ID);
        if (channel && channel.isTextBased() && typeof channel.send === 'function') {
            await channel.send({ embeds: [embed] });
            for (const item of results) lastAqi[item.city] = item.aqi;
            console.log('[on_air] 推播成功');
        } else {
            console.error('[on_air] 找不到可用頻道:', CHANNEL_ID);
        }
    } catch (e) {
        console.error('[on_air] 推播失敗:', e.message);
    }
}

const monitor = createMonitor('on_air', runAirCheck, TZ);
// 啟動時只建立排程並檢查頻道，只在每小時整點推播

module.exports = {
    name: 'clientReady',
    once: true,
    async execute(client) {
        console.log('[on_air] 空氣品質監控已啟動（node-cron 正點模式）');
        if (monitor.start(client)) {
            // 啟動時只在記錄中檢查頻道，不發送任何訊息
            await checkMonitorChannel(client, 'on_air', CHANNEL_ID);
        }
    },
    stop: monitor.stop,
};
