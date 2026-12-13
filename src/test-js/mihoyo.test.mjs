import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.window = globalThis;

const calls = [];
const replies = [
  { retcode: 0, data: { ticket: 'ticket-fixture', url: 'https://user.mihoyo.com/qr/fixture' } },
  {
    retcode: 0,
    data: {
      status: 'Confirmed',
      user_info: { aid: '100000001', mid: '200000001' },
      tokens: [{ token_type: 2, token: 'other_fixture' }, { token_type: 1, token: 'stoken_fixture_only' }]
    }
  },
  {
    retcode: 0,
    data: {
      list: [{ game_biz: 'hk4e_cn', game_uid: '123456789', region: 'cn_gf01', region_name: '天空岛', level: 60, nickname: '测试角色' }]
    }
  },
  { retcode: 0, data: { authkey: 'authkey_fixture_only', authkey_ver: '1', sign_type: '2' } }
];

globalThis.ats = {
  request: async (url, options = {}) => {
    calls.push({ url, options });
    return { status: 200, text: JSON.stringify(replies.shift()) };
  }
};

(0, eval)(readFileSync(new URL('../web/mihoyo.js', import.meta.url), 'utf8'));

assert.equal(mihoyo.md5('abc'), '900150983cd24fb0d6963f7d28e17f72');
assert.equal(
  mihoyo.createDs('GET', { b: '2', a: '1' }, '', 'salt', false, { timestamp: 1, random: '100000' }),
  '1,100000,d2aab39d82f24d19bd107cbea1e02566'
);

const qr = await mihoyo.createQrSession();
assert.equal(qr.ticket, 'ticket-fixture');
assert.match(calls[0].url, /createQRLogin$/);
assert.equal(calls[0].options.headers['x-rpc-app_id'], 'ddxf5qt290cg');

const confirmed = await mihoyo.pollQrSession(qr);
assert.equal(confirmed.status, 'Confirmed');
assert.match(confirmed.cookie, /stoken=stoken_fixture_only/);
assert.doesNotMatch(JSON.stringify(qr), /stoken_fixture_only/);

const account = await mihoyo.loadRoles(confirmed.cookie);
assert.equal(account.roles.length, 1);
assert.equal(account.roles[0].game, 'hk4e');
assert.equal(account.roles[0].uid, '123456789');
assert.equal(calls[2].url, 'https://api-takumi.miyoushe.com/binding/api/getUserGameRolesByStoken');
assert.deepEqual(mihoyo.parseCookie(calls[2].options.headers.Cookie), {
  stuid: '100000001', mid: '200000001', stoken: 'stoken_fixture_only'
});
assert.equal(calls[2].options.headers['x-rpc-client_type'], '2');

const link = await mihoyo.generateLink(account.cookie, account.roles[0]);
assert.equal(link.game, 'hk4e');
assert.equal(link.parameters.authkey, 'authkey_fixture_only');
assert.equal(calls[3].options.method, 'POST');
assert.match(calls[3].options.headers.Cookie, /stoken=stoken_fixture_only/);
assert.doesNotMatch(calls[3].options.body, /stoken_fixture_only|cookie_fixture_only/);

const rejected = { retcode: -100, message: '登录已过期' };
const exchange = { retcode: 0, data: { token: { token_type: 2, token: 'web_fixture' } } };
replies.push(rejected, exchange, { retcode: 0, data: { list: [
  { game_biz: 'hk4e_cn', game_uid: '123456789', region: 'cn_gf01' }
] } });
const recovered = await mihoyo.loadRoles(`${confirmed.cookie}; cookie_token=stale_fixture`);
assert.equal(calls.length, 7);
assert.equal(calls[4].url, calls[2].url);
assert.equal(calls[4].options.headers.Cookie, calls[2].options.headers.Cookie);
for (const i of [1, 2, 5]) {
  assert.equal(calls[i].options.headers['x-rpc-app_id'], calls[0].options.headers['x-rpc-app_id']);
  assert.equal(calls[i].options.headers['x-rpc-device_id'], qr.deviceId);
}
assert.match(calls[5].url, /ma-cn-session\/app\/exchange$/);
assert.equal(calls[5].options.headers['x-rpc-device_id'], qr.deviceId);
assert.deepEqual(JSON.parse(calls[5].options.body), {
  dst_token_type: 2, mid: '200000001', src_token: { token_type: 1, token: 'stoken_fixture_only' }
});
assert.match(calls[6].url, /getUserGameRolesByCookie$/);
assert.match(calls[6].options.headers.Cookie, /ltoken_v2=web_fixture/);
assert.doesNotMatch(calls[6].options.headers.Cookie, /stoken|stale_fixture/);
assert.doesNotMatch(recovered.cookie, /web_fixture|other_fixture/);
for (const authkey of ['key_a', 'key_b']) {
  replies.push({ retcode: 0, data: { authkey } });
  const next = await mihoyo.generateLink(recovered.cookie, recovered.roles[0]);
  assert.equal(next.parameters.authkey, authkey);
  assert.equal(calls.at(-1).options.headers.Cookie, calls[3].options.headers.Cookie);
}
replies.push(rejected, exchange, rejected);
await assert.rejects(mihoyo.loadRoles(confirmed.cookie), /通过网页读取游戏角色失败（-100）/);
replies.push({ retcode: -500, message: '服务异常' });
await assert.rejects(mihoyo.loadRoles(confirmed.cookie), /读取游戏角色失败（-500）/);
replies.push(rejected, { retcode: 0, data: { ...exchange.data, user_info: { aid: '999' } } });
await assert.rejects(mihoyo.loadRoles(confirmed.cookie), /匹配当前账号/);
assert.equal(calls.length, 15);

console.log('Mihoyo QR, role and temporary link fixtures: OK');
