// Each method: method, path, query and body, and the parsed result.
import { describe, expect, it } from 'vitest';
import { client, fakeFetch, json } from './helpers';

function setup(status = 200, body: unknown = { ok: true }) {
  const f = fakeFetch(json(status, body));
  return { f, sg: client(f.fn), last: () => f.calls[f.calls.length - 1] };
}

function req(c: ReturnType<ReturnType<typeof setup>['last']>) {
  return { method: c?.method, path: `${c?.url.pathname}${c?.url.search}`, body: c?.body };
}

describe('register', () => {
  it('options', async () => {
    const res = { challenge_id: 'chl_1', end_user_id: 'eu_1', options: { challenge: 'x' } };
    const { sg, last } = setup(200, res);
    const r = await sg.register.options({
      external_id: 'u1',
      display_name: 'taro',
      signed_in: true,
    });
    expect(r).toEqual(res);
    expect(req(last())).toEqual({
      method: 'POST',
      path: '/v1/register/options',
      body: { external_id: 'u1', display_name: 'taro', signed_in: true },
    });
  });

  it('verify', async () => {
    const { sg, last } = setup(201, { credential_id: 'crd_1', end_user_id: 'eu_1' });
    const r = await sg.register.verify({
      challenge_id: 'chl_1',
      response: { id: 'x' },
      name: 'iPhone',
    });
    expect(r.credential_id).toBe('crd_1');
    expect(req(last())).toEqual({
      method: 'POST',
      path: '/v1/register/verify',
      body: { challenge_id: 'chl_1', response: { id: 'x' }, name: 'iPhone' },
    });
  });
});

describe('login', () => {
  it('options with and without external_id', async () => {
    const { sg, last } = setup(200, { challenge_id: 'chl_2', options: {} });
    await sg.login.options({ external_id: 'u1' });
    expect(req(last())).toEqual({
      method: 'POST',
      path: '/v1/login/options',
      body: { external_id: 'u1' },
    });
    await sg.login.options();
    expect(req(last())).toEqual({ method: 'POST', path: '/v1/login/options', body: {} });
  });

  it('verify', async () => {
    const res = {
      end_user_id: 'eu_1',
      external_id: 'u1',
      credential_id: 'crd_1',
      user_verified: true,
      password_allowed: true,
    };
    const { sg, last } = setup(200, res);
    expect(await sg.login.verify({ challenge_id: 'chl_2', response: { id: 'y' } })).toEqual(res);
    expect(req(last())).toEqual({
      method: 'POST',
      path: '/v1/login/verify',
      body: { challenge_id: 'chl_2', response: { id: 'y' } },
    });
  });
});

describe('users', () => {
  it('listCredentials encodes the external_id', async () => {
    const { sg, last } = setup(200, { end_user_id: 'eu_1', data: [] });
    await sg.users.listCredentials('user/1 太郎');
    expect(req(last())).toEqual({
      method: 'GET',
      path: '/v1/users/user%2F1%20%E5%A4%AA%E9%83%8E/credentials',
      body: undefined,
    });
  });

  it('renameCredential', async () => {
    const { sg, last } = setup(200, { id: 'crd_1', name: 'Mac' });
    expect((await sg.users.renameCredential('u1', 'crd_1', { name: 'Mac' })).name).toBe('Mac');
    expect(req(last())).toEqual({
      method: 'PATCH',
      path: '/v1/users/u1/credentials/crd_1',
      body: { name: 'Mac' },
    });
  });

  it('update', async () => {
    const { sg, last } = setup(200, {
      end_user_id: 'eu_1',
      external_id: 'u1',
      display_name: 'taro',
    });
    expect((await sg.users.update('u1', { display_name: 'taro' })).display_name).toBe('taro');
    expect(req(last())).toEqual({
      method: 'PATCH',
      path: '/v1/users/u1',
      body: { display_name: 'taro' },
    });
  });

  it('revokeCredential', async () => {
    const { sg, last } = setup(200, {
      credential_id: 'crd_1',
      revoked_at: '2026-11-30T00:00:00.000Z',
    });
    expect((await sg.users.revokeCredential('u1', 'crd_1')).credential_id).toBe('crd_1');
    expect(req(last())).toEqual({
      method: 'DELETE',
      path: '/v1/users/u1/credentials/crd_1',
      body: undefined,
    });
  });

  it('revoke and delete', async () => {
    const { sg, last } = setup(200, { end_user_id: 'eu_1', revoked: 2 });
    expect((await sg.users.revoke('u1')).revoked).toBe(2);
    expect(req(last())).toEqual({ method: 'POST', path: '/v1/users/u1/revoke', body: undefined });
    await sg.users.delete('u1');
    expect(req(last())).toEqual({ method: 'DELETE', path: '/v1/users/u1', body: undefined });
  });
});

describe('credentials', () => {
  it('rename and revoke', async () => {
    const { sg, last } = setup(200, {
      credential_id: 'crd_1',
      revoked_at: '2026-10-17T00:00:00.000Z',
    });
    await sg.credentials.rename('crd_1', { name: 'Pixel' });
    expect(req(last())).toEqual({
      method: 'PATCH',
      path: '/v1/credentials/crd_1',
      body: { name: 'Pixel' },
    });
    expect((await sg.credentials.revoke('crd_1')).revoked_at).toBe('2026-10-17T00:00:00.000Z');
    expect(req(last())).toEqual({
      method: 'DELETE',
      path: '/v1/credentials/crd_1',
      body: undefined,
    });
  });
});

describe('recovery', () => {
  it('start', async () => {
    const { sg, last } = setup(201, {
      recovery_token: 'rt_1',
      expires_at: '2026-10-17T00:15:00.000Z',
    });
    expect((await sg.recovery.start({ external_id: 'u1', reason: 'checked' })).recovery_token).toBe(
      'rt_1',
    );
    expect(req(last())).toEqual({
      method: 'POST',
      path: '/v1/recovery/start',
      body: { external_id: 'u1', reason: 'checked' },
    });
  });
});

describe('apps', () => {
  it('get and update', async () => {
    const { sg, last } = setup(200, { id: 'app_1', resident_key: 'required' });
    await sg.apps.get('app_1');
    expect(req(last())).toEqual({ method: 'GET', path: '/v1/apps/app_1', body: undefined });
    await sg.apps.update('app_1', { resident_key: 'required' });
    expect(req(last())).toEqual({
      method: 'PATCH',
      path: '/v1/apps/app_1',
      body: { resident_key: 'required' },
    });
  });

  it('audit sends only the filters given; a Date becomes ISO 8601', async () => {
    const { sg, last } = setup(200, { data: [] });
    await sg.apps.audit('app_1');
    expect(req(last()).path).toBe('/v1/apps/app_1/audit');
    await sg.apps.audit('app_1', {
      event: 'login.failed',
      since: new Date('2026-10-01T00:00:00Z'),
      limit: 50,
    });
    expect(req(last()).path).toBe(
      '/v1/apps/app_1/audit?event=login.failed&since=2026-10-01T00%3A00%3A00.000Z&limit=50',
    );
    await sg.apps.audit('app_1', { since: '2026-10-01' });
    expect(req(last()).path).toBe('/v1/apps/app_1/audit?since=2026-10-01');
  });

  it('stats', async () => {
    const { sg, last } = setup(200, { mau: [], users: { total: 1, with_passkey: 1 } });
    expect((await sg.apps.stats('app_1')).users.with_passkey).toBe(1);
    expect(req(last())).toEqual({ method: 'GET', path: '/v1/apps/app_1/stats', body: undefined });
  });
});
