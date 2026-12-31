
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { EventEmitter } = require('events');
const root = path.join(__dirname, '..');

// 完全離線：禁止真正的網路連線，只使用假的設定
global.fetch = async () => { throw new Error('Network disabled in tests'); };
require('net').Socket.prototype.connect = function () { throw new Error('Network disabled in tests'); };
Object.assign(process.env, {
    TOKEN: 'offline-test-token',
    CLIENT_ID: '100000000000000001',
    GUILD_ID: '100000000000000002',
    OWNER_ID: '100000000000000003',
    CHANNEL_ID: '100000000000000004',
    WAQI_TOKEN: 'offline-air-token'
});

const discord = require('discord.js');
const P = discord.PermissionFlagsBits;
const cron = require('node-cron');

const originalLoad = Module._load;
let bot = null;
let registrations = [];
let schedules = [];

class FakeClient extends EventEmitter {
    constructor(options) {
        super();
        this.options = options;
        this.user = { id: 'bot', tag: 'Flandre', displayAvatarURL: () => 'https://example.com/a.png' };
        this.destroyed = false;
        bot = this;
    }
    async login() { return 'offline'; }
    async destroy() { this.destroyed = true; }
}
class FakeREST {
    setToken() { return this; }
    async put(route, options) {
        registrations.push(options.body);
        return options.body;
    }
}

const fakeCron = {
    ...cron,
    schedule(expression, callback, options) {
        const task = {
            expression, callback, options, destroyed: false,
            async destroy() { this.destroyed = true; }
        };
        schedules.push(task);
        return task;
    }
};

let indexLoading = false;
Module._load = function (request, parent, isMain) {
    if (request === 'dotenv') return { config() { return {}; } };
    if (request === 'node-cron') return fakeCron;
    if (request === 'discord.js' && parent && parent.filename === path.join(root, 'index.js')) {
        return { ...discord, Client: FakeClient, REST: FakeREST };
    }
    return originalLoad.apply(this, arguments);
};

const logs = [];
const originalConsole = { log: console.log, warn: console.warn, error: console.error };
console.log = (...args) => logs.push(args.map(String).join(' '));
console.warn = (...args) => logs.push(args.map(String).join(' '));
console.error = (...args) => logs.push(args.map(String).join(' '));

test.after(() => {
    Object.assign(console, originalConsole);
    Module._load = originalLoad;
});

function load(dir) {
    return fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith('.js')).sort()
        .map(file => ({ file, mod: require(path.join(root, dir, file)) }));
}

function perms(...values) {
    return new discord.PermissionsBitField(values);
}

function makeUser(id, botUser = false) {
    return {
        id, tag: 'user-' + id, username: 'user-' + id, bot: botUser,
        createdTimestamp: 1600000000000,
        displayAvatarURL: () => 'https://example.com/a.png',
        toString() { return '<@' + id + '>'; }
    };
}

function fixture(commandName, opts = {}) {
    const actions = [];
    const responses = [];
    const members = new Map();

    function add(id, position, permissions = [], extra = {}) {
        const user = makeUser(id, Boolean(extra.bot));
        const member = {
            id, user,
            permissions: perms(...permissions),
            roles: { highest: { position, comparePositionTo(other) { return position - other.position; } }, cache: new discord.Collection() },
            kickable: extra.kickable ?? true,
            bannable: extra.bannable ?? true,
            moderatable: extra.moderatable ?? true,
            joinedTimestamp: 1700000000000,
            communicationDisabledUntil: extra.communicationDisabledUntil ?? null,
            async timeout(ms, reason) { if (opts.actionError) throw new Error('action failed'); actions.push(['timeout', id, ms, reason]); },
            async kick(reason) { actions.push(['kick', id, reason]); },
            async ban(data) { actions.push(['ban', id, data]); }
        };
        members.set(id, member);
        return member;
    }

    const moderator = add('mod', 10, opts.actorPerms ?? [P.Administrator]);
    const targetId = opts.targetId ?? 'target';
    add('owner', 0, [P.Administrator]);
    add('otherUser', 1);
    const botMember = add('bot', 20, opts.botPerms ?? [P.Administrator], { bot: true });
    add('otherBot', 1, [], { bot: true });
    add('admin', 5, [P.Administrator]);
    add('high', opts.highPosition ?? 10);
    add('target', opts.targetPosition ?? 1, [], {
        kickable: opts.kickable, bannable: opts.bannable, moderatable: opts.moderatable,
        communicationDisabledUntil: new Date(Date.now() + 60000)
    });

    const guild = {
        id: 'guild', ownerId: 'owner', name: '紅魔館', memberCount: 5,
        createdTimestamp: 1600000000000, premiumTier: 0,
        iconURL: () => null,
        fetchOwner: async () => members.get('owner'),
        bans: {
            fetch: async () => opts.bans ?? new discord.Collection(),
            async create(id, data) {
                if (opts.actionError) throw new Error('action failed');
                actions.push(['ban-by-id', id, data]);
            }
        },
        members: {
            me: botMember,
            cache: new Map(),
            async fetch(query) {
                const id = typeof query === 'object' ? query.user : query;
                if (opts.slow) await new Promise(resolve => setTimeout(resolve, opts.slow));
                if (opts.missing && id === targetId) return Promise.reject(Object.assign(new Error('Unknown Member'), { code: opts.fetchError ?? 10007 }));
                const m = members.get(id);
                if (!m) throw new Error('missing member');
                return m;
            },
            async unban(id) { actions.push(['unban', id]); }
        }
    };

    const actorId = opts.actorId ?? moderator.id;
    const actor = members.get(actorId);
    const values = {
        target: null,
        duration: opts.duration ?? '10m',
        reason: opts.reason ?? null,
        userid: opts.userid ?? '123456789012345678',
        amount: opts.amount ?? 5,
        max: opts.max ?? 100
    };
    const targetUser = members.get(targetId)?.user ?? makeUser(targetId);

    const channel = {
        permissionsFor: () => perms(...(opts.channelPerms ?? [P.Administrator])),
        async bulkDelete(amount) {
            if (opts.actionError) throw new Error('delete failed');
            actions.push(['clear', amount]);
            return new discord.Collection([['1', {}], ['2', {}]]);
        }
    };

    const interaction = {
        commandName,
        guild: opts.dm ? null : guild,
        channel,
        user: actor.user,
        member: actor,
        memberPermissions: actor.permissions,
        client: {
            user: botMember.user,
            isReady: () => true,
            shutdownBot() { actions.push(['shutdown']); }
        },
        deferred: false, replied: false,
        isCommand: () => true,
        options: {
            getUser(name) { assert.ok(['target', 'user'].includes(name)); return targetUser; },
            getMember() { return members.get(targetId) ?? null; },
            getString(name) { return values[name] ?? null; },
            getInteger(name) { return values[name] ?? null; },
            getSubcommand() { return opts.sub ?? 'user'; }
        },
        async reply(payload) {
            if (opts.replyError) throw Object.assign(new Error('reply failed'), { code: opts.replyError });
            if (this.deferred || this.replied) throw new Error('InteractionAlreadyReplied');
            this.replied = true;
            responses.push({ type: 'reply', ...normalize(payload) });
        },
        async deferReply(payload = {}) {
            if (this.deferred || this.replied) throw new Error('InteractionAlreadyReplied');
            this.deferred = true;
            responses.push({ type: 'defer', ...normalize(payload) });
        },
        async editReply(payload) {
            if (!this.deferred && !this.replied) throw new Error('not replied');
            this.replied = true;
            responses.push({ type: 'edit', ...normalize(payload) });
        },
        async followUp(payload) {
            responses.push({ type: 'followUp', ...normalize(payload) });
        },
        async deleteReply() {
            responses.push({ type: 'delete' });
        }
    };
    return { interaction, actions, responses, members };
}

function normalize(payload) {
    if (typeof payload === 'string') return { content: payload, private: false };
    const flags = payload.flags ?? 0;
    const privateMessage = Boolean(payload.ephemeral || (Number(flags) & 64));
    const embeds = (payload.embeds ?? []).map(e => e.toJSON());
    for (const e of embeds) {
        if (e.description) assert.ok(e.description.length <= 4096);
        for (const f of e.fields ?? []) {
            assert.ok(typeof f.value === 'string' && f.value.length > 0 && f.value.length <= 1024);
        }
    }
    return {
        content: payload.content,
        embeds, private: privateMessage,
        text: (payload.content ?? '') + JSON.stringify(embeds)
    };
}

async function run(name, opts = {}) {
    const f = fixture(name, opts);
    await require(path.join(root, 'commands', name + '.js')).execute(f.interaction, f.interaction.client);
    assert.equal(f.responses.length, 1, name + ' should send exactly one response');
    return f;
}

function assertRejected(f, name) {
    assert.deepEqual(f.actions, [], name + ' performed an action');
    assert.equal(f.responses[0].private, true, name + ' rejection should be private: ' + JSON.stringify(f.responses));
}

test('all commands and events load, are unique and serialize', () => {
    const commands = load('commands');
    const events = load('events');
    assert.equal(commands.length, 11);
    assert.equal(events.length, 3);
    const names = new Set();
    for (const { file, mod } of commands) {
        const json = mod.data.toJSON();
        assert.equal(json.name + '.js', file);
        assert.ok(!names.has(json.name), 'duplicate ' + json.name);
        names.add(json.name);
        assert.equal(typeof mod.execute, 'function');
        assert.ok(json.description.length <= 100);
        for (const option of json.options ?? []) {
            assert.ok(option.description.length <= 100, file + ':' + option.name);
        }
    }
    for (const { mod } of events) {
        assert.equal(mod.name, discord.Events.ClientReady);
        assert.equal(typeof mod.execute, 'function');
    }
    assert.equal(require('../commands/shutdown').ownerOnly, true);
    const timeout = require('../commands/timeout').data.toJSON();
    assert.deepEqual(timeout.options.map(o => [o.name, Boolean(o.required)]), [
        ['target', true], ['duration', true], ['reason', false]
    ]);
});

test('timeout applies valid durations and reasons', async () => {
    const cases = [
        ['1s', 1000], ['10', 600000], ['10m', 600000], ['2h', 7200000],
        ['1d2h', 26 * 3600000], ['30分鐘', 1800000], ['4w', 28 * 86400000 - 5000],
        ['28d', 28 * 86400000 - 5000]
    ];
    for (const [duration, expected] of cases) {
        const f = await run('timeout', { duration, reason: '偷吃甜點' });
        assert.equal(f.actions.length, 1, duration);
        assert.equal(f.actions[0][2], expected, duration);
        assert.match(f.actions[0][3], /偷吃甜點/);
        assert.equal(f.responses[0].private, false);
    }
    const mod = await run('timeout', { actorPerms: [P.ModerateMembers] });
    assertRejected(mod, 'timeout requires administrator');
    assert.match(mod.responses[0].text, /管理員/);
    assert.equal(require('../commands/timeout').data.toJSON().default_member_permissions, String(P.Administrator));
    const owner = await run('timeout', { actorId: 'owner', targetId: 'high' });
    assert.equal(owner.actions.length, 1);
});

test('timeout rejects invalid durations without acting', async () => {
    const { parseDuration } = require('../commands/timeout');
    for (const duration of ['', '0', '-1', '1.5h', 'abc', '10m junk', '29d', '28d1s', '1m2', '99999999999999999999']) {
        assert.equal(parseDuration(duration), null, duration);
    }
    assertRejected(await run('timeout', { duration: '29d' }), 'too long');
    assertRejected(await run('timeout', { duration: '0' }), 'zero');
});

test('moderation commands enforce permissions, protected targets and hierarchy', async () => {
    for (const name of ['timeout', 'ban', 'kick', 'untimeout']) {
        const success = await run(name);
        assert.equal(success.actions.length, 1, name + ': ' + JSON.stringify(success.responses));

        for (const opts of [
            { actorPerms: [] },
            { botPerms: [] },
            { targetId: 'mod' },
            { targetId: 'owner' },
            { targetId: 'bot' },
            { targetId: 'otherBot' },
            { targetId: 'high' },
            { targetId: 'high', highPosition: 15 },
            { missing: true }
        ]) {
            if (name === 'ban' && opts.missing) {
                const departed = await run(name, opts);
                assert.deepEqual(departed.actions, [['ban-by-id', 'target', { reason: '主人沒說理由，就想隨便炸炸看♪' }]]);
                continue;
            }
            assertRejected(await run(name, opts), name + ' ' + JSON.stringify(opts, (k, v) => typeof v === 'bigint' ? String(v) : v));
        }
    }
    assertRejected(await run('timeout', { targetId: 'admin' }), 'admin timeout');
    assertRejected(await run('timeout', { moderatable: false }), 'bot hierarchy');
    assertRejected(await run('ban', { actorPerms: [P.BanMembers] }), 'ban remains admin');
    assertRejected(await run('timeout', { actionError: true }), 'timeout API failure');
    assertRejected(await run('untimeout', { actionError: true }), 'untimeout API failure');
});

test('banlist, clear, unban and info handle normal and edge cases', async () => {
    const bans = new discord.Collection();
    for (let i = 0; i < 200; i++) {
        const id = String(100000000000000000n + BigInt(i));
        bans.set(id, { user: { id, tag: 'a-very-long-user-name-' + i } });
    }
    const list = await run('banlist', { bans });
    assert.match(list.responses[0].text, /芙蘭先列出前/);
    await run('banlist');
    assertRejected(await run('banlist', { actorPerms: [] }), 'banlist');

    const cleared = await run('clear');
    assert.equal(cleared.actions[0][0], 'clear');
    assertRejected(await run('clear', { actorPerms: [] }), 'clear perms');
    assertRejected(await run('clear', { amount: 1 }), 'clear amount');
    assertRejected(await run('clear', { channelPerms: [] }), 'clear bot');
    assertRejected(await run('clear', { actionError: true }), 'clear failure');

    assert.equal((await run('unban')).actions[0][0], 'unban');
    assertRejected(await run('unban', { userid: 'not-an-id' }), 'unban id');

    assertRejected(await run('info', { missing: true }), 'info missing');
    await run('info');
    await run('info', { sub: 'server' });
    await run('roll');
});

test('shutdown is owner-only', async () => {
    const denied = await run('shutdown', { actorId: 'mod' });
    assertRejected(denied, 'shutdown');
    // 主人 ID 必須與環境變數一致；下面透過 index.js 再測試
});

test('interaction wrapper acknowledges slow commands and preserves privacy', async () => {
    const { prepareInteraction } = require('../utils/interactions');

    for (const privateMessage of [false, true]) {
        const f = fixture('ping');
        const s = prepareInteraction(f.interaction, 10);
        await new Promise(r => setTimeout(r, 30));
        assert.equal(f.interaction.deferred, true);
        await s.proxy.reply(privateMessage ? { content: '秘密', flags: 64 } : { content: '公開' });
        await s.finish();
        if (privateMessage) {
            assert.deepEqual(f.responses.map(r => r.type), ['defer', 'followUp', 'delete']);
            assert.equal(f.responses[1].private, true);
        } else {
            assert.deepEqual(f.responses.map(r => r.type), ['defer', 'edit']);
        }
        await assert.rejects(() => s.proxy.reply({ content: '重複' }));
    }

    const fast = fixture('roll');
    const s = prepareInteraction(fast.interaction, 10);
    await s.proxy.reply({ content: '好' });
    await s.finish();
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(fast.responses.map(r => r.type), ['reply']);

    const expired = fixture('roll', { replyError: 10062 });
    const e = prepareInteraction(expired.interaction, 10);
    try { await e.proxy.reply({ content: 'x' }); } catch (error) { await e.fail(error); }
    assert.equal(expired.responses.length, 0);

    const failed = fixture('roll');
    const fail = prepareInteraction(failed.interaction, 10);
    await fail.fail(new Error('boom'));
    assert.equal(failed.responses.length, 1);
    assert.equal(failed.responses[0].private, true);

    const ping = fixture('ping');
    const p = prepareInteraction(ping.interaction, 10);
    await new Promise(r => setTimeout(r, 20));
    await p.proxy.deferReply({ ephemeral: false });
    await p.proxy.editReply({ content: 'pong' });
    await p.finish();
    assert.deepEqual(ping.responses.map(r => r.type), ['defer', 'edit']);
});

function response(data, ok = true, status = 200) {
    return { ok, status, async json() {
        if (data === 'BAD_JSON') throw new SyntaxError('bad json');
        return data;
    } };
}

test('monitors only schedule at startup, post hourly and handle API errors', async () => {
    const originalSetTimeout = global.setTimeout;
    const originalClearTimeout = global.clearTimeout;
    const timers = new Map();
    let seq = 1000000;
    global.setTimeout = (fn, delay, ...args) => {
        const id = ++seq;
        timers.set(id, { fn, delay, args });
        return id;
    };
    global.clearTimeout = id => timers.delete(id);

    const air = require('../events/airMonitor');
    const weather = require('../events/weatherMonitor');
    const sent = [];
    const client = { channels: { fetch: async () => ({
        isTextBased: () => true,
        async send(payload) { sent.push(payload.embeds[0].toJSON()); }
    }) } };

    let startupFetches = 0;
    try {
        global.fetch = async () => { startupFetches++; throw new Error('unexpected startup fetch'); };
        schedules = [];
        await air.execute(client);
        await air.execute(client);
        await weather.execute(client);
        await weather.execute(client);
        assert.equal(schedules.length, 2);
        assert.equal(timers.size, 0);
        await Promise.resolve();
        assert.equal(startupFetches, 0);
        for (const task of schedules) assert.equal(task.expression, '0 * * * *');
        assert.equal(sent.length, 0);

        global.fetch = async url => url.includes('waqi')
            ? response({ status: 'ok', data: {
                aqi: 42, iaqi: { p: { v: 1010 }, h: { v: 80 }, pm25: { v: 42 } },
                time: { s: '2026-12-31 21:00:00', tz: '+08:00', v: 1798750800, iso: '2026-12-31T21:00:00+08:00' }
            } })
            : response({ current: { temperature_2m: 28, apparent_temperature: 30, relative_humidity_2m: 70,
                weather_code: 0, wind_speed_10m: 5, wind_direction_10m: 90 },
                daily: { weather_code: [0, 1], temperature_2m_max: [30, 31], temperature_2m_min: [24, 25],
                    precipitation_probability_max: [10, null] } });

        await schedules[0].callback();
        await schedules[1].callback();
        assert.equal(sent.length, 2);
        assert.match(sent[0].fields[0].value, /2026-12-31 21:00:00/);
        assert.match(sent[0].fields[0].value, /PM25/);
        assert.doesNotMatch(sent[1].fields[0].value, /降雨 0%/);

        for (const fetcher of [
            async () => response(null, false, 500),
            async () => response('BAD_JSON'),
            async () => response(null),
            async () => response({}),
            async () => response({ status: 'error', data: 'Invalid key' }),
            async () => { throw new Error('offline'); }
        ]) {
            global.fetch = fetcher;
            await schedules[0].callback();
            await schedules[1].callback();
        }
        assert.equal(sent.length, 2);

        let release;
        const gate = new Promise(r => { release = r; });
        let calls = 0;
        global.fetch = async () => { calls++; await gate; return response(null); };
        const first = schedules[1].callback();
        await schedules[1].callback();
        assert.equal(calls, 5);
        release();
        await first;

        const stopped = schedules.slice();
        await air.stop();
        await weather.stop();
        assert.equal(timers.size, 0);
        assert.ok(stopped.every(t => t.destroyed));
    } finally {
        await air.stop();
        await weather.stop();
        global.setTimeout = originalSetTimeout;
        global.clearTimeout = originalClearTimeout;
        global.fetch = async () => { throw new Error('Network disabled in tests'); };
    }

    await require('../events/clientReady').execute({
        user: { tag: '很長很長的芙蘭朵露名字'.repeat(10), setPresence() {} }
    });
});

test('FLB-L01 ban handles departed users and preserves protections', async () => {
    const departed = await run('ban', { missing: true, targetId: '123456789012345679', reason: '逃跑了' });
    assert.deepEqual(departed.actions, [['ban-by-id', '123456789012345679', { reason: '逃跑了' }]]);
    assert.equal(departed.responses[0].private, false);
    assert.match(departed.responses[0].text, /123456789012345679/);

    for (const [targetId, actorId, message] of [
        ['mod', 'mod', /自己把自己炸飛/],
        ['owner', 'owner', /自己把自己炸飛/],
        ['owner', 'mod', /不敢動群主/],
        ['bot', 'mod', /芙蘭才不會自己把自己炸出去/],
        ['otherBot', 'mod', /不會亂炸機器人/]
    ]) {
        const f = fixture('ban', { missing: true, targetId, actorId });
        f.interaction.guild.members.me = f.members.get('bot');
        await require('../commands/ban').execute(f.interaction);
        assertRejected(f, 'departed protected target ' + targetId);
        assert.match(f.responses[0].text, message);
    }

    assertRejected(await run('ban', { missing: true, actorPerms: [] }), 'non-admin departed ban');
    assertRejected(await run('ban', { missing: true, botPerms: [] }), 'bot lacks ban permission');
    for (const fetchError of [50013, 50001, 0]) {
        const f = await run('ban', { missing: true, fetchError, targetId: 'high' });
        assertRejected(f, 'lookup failure must not bypass hierarchy');
        assert.match(f.responses[0].text, /沒辦法確認/);
    }

    const failed = fixture('ban', { missing: true, actionError: true });
    await assert.rejects(() => require('../commands/ban').execute(failed.interaction), /action failed/);
    assert.equal(failed.actions.length, 0);
    assert.equal(failed.responses.length, 0);

    const present = await run('ban', { reason: '搗蛋' });
    assert.deepEqual(present.actions, [['ban', 'target', { reason: '搗蛋' }]]);
});

test('FLB-L02 timeout displays the end time of the applied duration', async t => {
    const fixed = Date.UTC(2026, 11, 31, 12, 0, 0);
    t.mock.method(Date, 'now', () => fixed);
    try {
        for (const [duration, expected] of [
            ['28d', 28 * 86400000 - 5000],
            ['4w', 28 * 86400000 - 5000],
            ['27d', 27 * 86400000],
            ['10m', 600000]
        ]) {
            const f = await run('timeout', { duration });
            assert.equal(f.actions[0][2], expected);
            const field = f.responses[0].embeds[0].fields.find(item => item.name.includes('解除時間'));
            assert.equal(field.value, '<t:' + Math.floor((fixed + expected) / 1000) + ':F>');
        }
    } finally {
        t.mock.restoreAll();
    }
});

test('FLB-L03 kick checks self before owner and administrator protections', async () => {
    for (const actorId of ['mod', 'owner']) {
        const f = await run('kick', { actorId, targetId: actorId });
        assertRejected(f, 'self kick ' + actorId);
        assert.match(f.responses[0].text, /不可以踢自己/);
        assert.doesNotMatch(f.responses[0].text, /踢不動管理員|踢不到群主/);
    }
    assert.match((await run('kick', { targetId: 'admin' })).responses[0].text, /踢不動管理員/);
    assert.match((await run('kick', { targetId: 'owner' })).responses[0].text, /踢不到群主/);
});

function monitorChannel(permissions, sent) {
    const me = { id: 'bot' };
    return {
        guild: { members: { me } },
        isTextBased: () => true,
        permissionsFor(member) {
            assert.equal(member, me);
            return permissions === null ? null : perms(...permissions);
        },
        async send(payload) { sent.push(payload.embeds[0].toJSON()); }
    };
}

test('FLB-L04 monitors list unavailable cities only when some data is missing', async () => {
    const monitors = [
        ['air', require('../events/airMonitor')],
        ['weather', require('../events/weatherMonitor')]
    ];
    try {
        for (const [kind, monitor] of monitors) {
            await monitor.stop();
            schedules = [];
            const sent = [];
            const channel = monitorChannel([P.ViewChannel, P.SendMessages, P.EmbedLinks], sent);
            await monitor.execute({ channels: { fetch: async () => channel } });
            assert.equal(schedules.length, 1);
            assert.equal(sent.length, 0);

            let mode = 'none';
            const isFailed = url => {
                const u = new URL(url);
                if (kind === 'weather') {
                    if (u.searchParams.get('latitude') === '2.3') return 'sibu';
                    if (u.searchParams.get('latitude') === '5.8394') return 'sandakan';
                    return null;
                }
                if (u.pathname.includes('/sibu/')) return 'sibu';
                if (u.pathname.includes('/sandakan/')) return 'sandakan';
                return null;
            };
            global.fetch = async url => {
                const failed = isFailed(url);
                if (mode === 'all') throw new Error('offline');
                if (mode === 'partial' && failed === 'sibu') return response(null, false, 500);
                if (mode === 'partial' && failed === 'sandakan') return response('BAD_JSON');
                return kind === 'air'
                    ? response({ status: 'ok', data: { aqi: 30, iaqi: {}, time: { iso: '2026-12-31T21:00:00+08:00' } } })
                    : response({ current: { temperature_2m: 28, weather_code: 0 }, daily: {} });
            };

            await schedules[0].callback();
            assert.equal(sent[0].fields.length, 5);
            assert.doesNotMatch(JSON.stringify(sent[0]), /暫時抓不到/);

            mode = 'partial';
            await schedules[0].callback();
            assert.equal(sent.length, 2);
            assert.match(sent[1].description, /⚠️ 暫時抓不到：Sibu、Sandakan$/);
            assert.deepEqual(sent[1].fields.map(f => f.name), ['📍 Kuching', '📍 Miri', '📍 Kota Kinabalu']);

            mode = 'all';
            await schedules[0].callback();
            assert.equal(sent.length, 2);

            mode = 'none';
            await schedules[0].callback();
            assert.equal(sent.length, 3);
            assert.doesNotMatch(JSON.stringify(sent[2]), /暫時抓不到/);
            await monitor.stop();
        }
    } finally {
        for (const [, monitor] of monitors) await monitor.stop();
        global.fetch = async () => { throw new Error('Network disabled in tests'); };
    }
});

test('monitor startup checks channels and permissions by logging only', async () => {
    const { checkMonitorChannel } = require('../utils/monitor');
    const monitors = [
        ['on_air', require('../events/airMonitor')],
        ['on_weather', require('../events/weatherMonitor')]
    ];
    const all = [P.ViewChannel, P.SendMessages, P.EmbedLinks];
    const sent = [];
    let dataFetches = 0;
    global.fetch = async () => { dataFetches++; throw new Error('unexpected fetch'); };
    try {
        for (const [label, monitor] of monitors) {
            const cases = [
                { name: 'valid', channel: monitorChannel(all, sent), expected: /推播頻道檢查完成/ },
                { name: 'admin', channel: monitorChannel([P.Administrator], sent), expected: /推播頻道檢查完成/ },
                { name: 'missing', channel: null, expected: /找不到可用的推播頻道/ },
                { name: 'non-text', channel: { ...monitorChannel(all, sent), isTextBased: () => false }, expected: /找不到可用的推播頻道/ },
                { name: 'no permissions object', channel: monitorChannel(null, sent), expected: /ViewChannel.*SendMessages.*EmbedLinks/ },
                { name: 'fetch error', error: true, expected: /檢查推播頻道失敗/ }
            ];
            for (const [index, permission] of all.entries()) {
                cases.push({
                    name: 'missing permission ' + index,
                    channel: monitorChannel(all.filter(p => p !== permission), sent),
                    missing: ['ViewChannel', 'SendMessages', 'EmbedLinks'][index]
                });
            }
            for (const c of cases) {
                await monitor.stop();
                schedules = [];
                const before = logs.length;
                const fetched = [];
                const client = { channels: { async fetch(id) {
                    fetched.push(id);
                    if (c.error) throw Object.assign(new Error('Unknown Channel'), { code: 10003 });
                    return c.channel;
                } } };
                await monitor.execute(client);
                await monitor.execute(client);
                assert.deepEqual(fetched, [process.env.CHANNEL_ID], c.name);
                assert.equal(schedules.length, 1, c.name);
                const output = logs.slice(before).filter(line => line.startsWith('[' + label + ']')).join('\n');
                if (c.expected) assert.match(output, c.expected, c.name);
                if (c.missing) {
                    assert.match(output, /缺少權限/);
                    for (const name of ['ViewChannel', 'SendMessages', 'EmbedLinks']) {
                        assert.equal(output.includes(name), name === c.missing, output);
                    }
                }
            }
        }

        const fallback = monitorChannel(all, sent);
        const me = fallback.guild.members.me;
        fallback.guild.members = {
            me: null,
            async fetch(query) { assert.deepEqual(query, { user: 'bot' }); return me; }
        };
        assert.equal(await checkMonitorChannel({ user: { id: 'bot' }, channels: { fetch: async () => fallback } }, 'test', 'channel'), true);
        let called = false;
        assert.equal(await checkMonitorChannel({ channels: { fetch: async () => { called = true; } } }, 'test', undefined), false);
        assert.equal(called, false);
        assert.equal(await checkMonitorChannel({}, 'test', 'channel'), false);
        assert.equal(sent.length, 0);
        assert.equal(dataFetches, 0);
    } finally {
        for (const [, monitor] of monitors) await monitor.stop();
        global.fetch = async () => { throw new Error('Network disabled in tests'); };
    }
});

test('index registers commands, dispatches interactions and shuts down', async () => {
    registrations = [];
    schedules = [];
    const beforeInt = new Set(process.listeners('SIGINT'));
    const beforeTerm = new Set(process.listeners('SIGTERM'));
    require(path.join(root, 'index.js'));
    await new Promise(resolve => setImmediate(resolve));
    try {
        assert.equal(registrations.length, 1);
        assert.equal(registrations[0].length, 11);
        assert.equal(new Set(registrations[0].map(c => c.name)).size, 11);

        assert.deepEqual(bot.options.intents, [discord.GatewayIntentBits.Guilds]);
        const dispatch = bot.listeners('interactionCreate')[0];

        const denied = fixture('shutdown');
        await dispatch(denied.interaction);
        assertRejected(denied, 'shutdown dispatch');

        const dm = fixture('ban', { dm: true });
        await dispatch(dm.interaction);
        assertRejected(dm, 'dm');

        const unknown = fixture('unknown');
        await dispatch(unknown.interaction);
        assert.equal(unknown.responses[0].private, true);

        const ok = fixture('timeout');
        await dispatch(ok.interaction);
        assert.equal(ok.actions[0][0], 'timeout');

        const broken = fixture('roll');
        const roll = bot.commands.get('roll');
        const original = roll.execute;
        roll.execute = async () => { throw new Error('broken'); };
        try { await dispatch(broken.interaction); } finally { roll.execute = original; }
        assert.equal(broken.responses.length, 1);
        assert.equal(broken.responses[0].private, true);

        const expired = fixture('roll', { replyError: 10062 });
        await dispatch(expired.interaction);
        assert.equal(expired.responses.length, 0);

        bot.emit('error', new Error('client error'));

        const air = require('../events/airMonitor');
        await air.execute({ channels: { fetch: async () => null } });

        const originalExit = process.exit;
        let exited = null;
        process.exit = code => { exited = code; };
        try {
            await bot.shutdownBot(0);
        } finally {
            process.exit = originalExit;
        }
        assert.equal(exited, 0);
        assert.equal(bot.destroyed, true);
        assert.ok(schedules.every(t => t.destroyed));
    } finally {
        for (const l of process.listeners('SIGINT')) if (!beforeInt.has(l)) process.removeListener('SIGINT', l);
        for (const l of process.listeners('SIGTERM')) if (!beforeTerm.has(l)) process.removeListener('SIGTERM', l);
    }
});
