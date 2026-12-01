/**
 * Google sign-in identity and account recovery, through the real HTTP stack and database (November 30, 2026).
 *
 * Google sign-in used to find accounts by email. Registration does not prove an address, so anyone could register
 * with someone else's, choose a password, and still be able to sign in after the real owner used Google. The owner now
 * recovers with a password reset, so this also covers what a reset must end: passwords, sessions and pending email changes.
 *
 * Google's own token verification is stubbed; everything after it is real. Run: npm run test:integration
 */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { GlobalExceptionFilter } from '../src/common/filters/global-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { SesEmailService } from '../src/shared/services/ses-email.service';

jest.mock('bcrypt', () => {
  const real = jest.requireActual('bcrypt');
  return { ...real, compare: jest.fn(real.compare) };
});
const actualBcrypt = jest.requireActual<typeof import('bcrypt')>('bcrypt');

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Google account linking and recovery (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sendEmail: jest.SpyInstance;
  let verify: jest.SpyInstance;
  let n = 0;
  const run = `gl-${Date.now()}`;
  const ATTACKER = 'AttackerChose123!';
  const OWNER = 'OwnerChooses456!';

  const http = () => request(app.getHttpServer());
  const email = () => `${run}-${n++}@verify.test`;
  const register = async (address: string, password = ATTACKER) =>
    (await http().post('/auth/register').send({ email: address, password, name: 'Ẹni Ìdánwò', role: 'CLIENT' }).expect(201)).body;
  const login = (address: string, password: string) => http().post('/auth/login').send({ email: address, password });
  const me = (token: string) => http().get('/subscriptions/me').set('Authorization', `Bearer ${token}`);
  const google = (sub: string, address: string) => {
    verify.mockImplementation(async () => ({ getPayload: () => ({ sub: `${run}-${sub}`, email: address, email_verified: true, name: 'Olóòótọ́' }) }));
    return http().post('/auth/google/token').send({ credential: 'stubbed' });
  };
  const user = (address: string) => prisma.user.findUnique({ where: { email: address } });
  const tokenFrom = (to: string, path: string) => {
    const call = [...sendEmail.mock.calls].reverse().find(([a, , html]) => a === to && html.includes(`${path}#token=`));
    if (!call) throw new Error(`no ${path} email to ${to}`);
    return new RegExp(`${path}#token=([a-f0-9-]+)`).exec(call[2])![1];
  };
  const reset = async (address: string, password: string) => {
    await http().post('/auth/forgot-password').send({ email: address }).expect(200);
    await http().post('/auth/reset-password').send({ token: tokenFrom(address, 'reset-password'), password }).expect(200);
  };
  const requestChange = (token: string, newEmail: string, currentPassword: string) =>
    http().post('/auth/change-email').set('Authorization', `Bearer ${token}`).send({ newEmail, currentPassword });
  const confirmChange = (token: string) => http().post('/auth/confirm-email-change').send({ token });

  beforeAll(async () => {
    process.env.GOOGLE_CLIENT_ID ||= 'test-client';
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: false, transform: true }));
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
    prisma = app.get(PrismaService);
    sendEmail = jest.spyOn(app.get(SesEmailService), 'sendEmail').mockResolvedValue(undefined);
    verify = jest.spyOn(OAuth2Client.prototype, 'verifyIdToken') as unknown as jest.SpyInstance;
  });
  afterAll(async () => {
    verify.mockRestore();
    await prisma.user.deleteMany({ where: { email: { startsWith: run } } });
    await app.close();
  });

  it('refuses Google sign-in for an address someone else registered, and changes nothing', async () => {
    const address = email();
    await register(address);
    const before = await user(address);
    const res = await google('owner-1', address).expect(409);
    expect(res.body.error.message).toMatch(/already exists.*Forgot password/s);
    expect(JSON.stringify(res.body)).not.toMatch(/accessToken|refreshToken/);
    expect(await user(address)).toEqual(before);
  });

  it('refuses it even when the owner opened the verification link the registration sent', async () => {
    const address = email();
    await register(address);
    await http().post('/auth/verify-email').send({ token: tokenFrom(address, 'verify-email') }).expect((r) => expect(r.status).toBeLessThan(300));
    expect((await user(address))!.emailVerifiedAt).not.toBeNull();
    await google('owner-2', address).expect(409);
    expect((await user(address))!.googleId).toBeNull();
  });

  it('a different Google account presenting the same email is refused', async () => {
    const address = email();
    await google('first-owner', address).expect(200);
    await google('second-owner', address).expect(409);
    expect((await user(address))!.googleId).toBe(`${run}-first-owner`);
  });

  it('a Google member keeps signing in with the same Google ID, also after changing email', async () => {
    const address = email();
    const first = await google('steady', address).expect(200);
    const moved = email();
    await prisma.user.update({ where: { id: first.body.user.id }, data: { email: moved } });
    const again = await google('steady', address).expect(200);
    expect(again.body.user.id).toBe(first.body.user.id);
    await me(again.body.accessToken).expect(200);
  });

  it('two simultaneous first sign-ins with one Google account make one member', async () => {
    const address = email();
    verify.mockImplementation(async () => ({ getPayload: () => ({ sub: `${run}-twice`, email: address, email_verified: true, name: 'Ìbejì' }) }));
    const replies = await Promise.all([1, 2, 3].map(() => http().post('/auth/google/token').send({ credential: 'stubbed' })));
    const ok = replies.filter((r) => r.status === 200);
    expect(ok.length).toBeGreaterThan(0);
    expect(new Set(ok.map((r) => r.body.user.id)).size).toBe(1);
    expect(await prisma.user.count({ where: { googleId: `${run}-twice` } })).toBe(1);
    replies.filter((r) => r.status !== 200).forEach((r) => expect(r.status).toBe(409));
  });

  it('the owner recovers by reset: the registrant loses the password, the session and the refresh token', async () => {
    const address = email();
    const attacker = await register(address);
    await google('owner-3', address).expect(409);
    await me(attacker.accessToken).expect(200); // control: the registrant is in until the reset
    await sleep(1100); // token times have whole-second precision
    await reset(address, OWNER);
    await login(address, ATTACKER).expect(401);
    await me(attacker.accessToken).expect(401);
    await http().post('/auth/refresh').send({ refreshToken: attacker.refreshToken }).expect(401);
    await login(address, OWNER).expect(200);
  });

  it('an email change requested before a reset cannot be confirmed after it', async () => {
    const address = email();
    const elsewhere = email();
    const attacker = await register(address);
    await requestChange(attacker.accessToken, elsewhere, ATTACKER).expect((r) => expect(r.status).toBeLessThan(300));
    const link = tokenFrom(elsewhere, 'confirm-email-change');
    await reset(address, OWNER);
    await confirmChange(link).expect(400);
    expect(await user(elsewhere)).toBeNull();
    expect(await user(address)).not.toBeNull();
  });

  it('control: without a reset the same email change works', async () => {
    const address = email();
    const elsewhere = email();
    const member = await register(address);
    await requestChange(member.accessToken, elsewhere, ATTACKER).expect((r) => expect(r.status).toBeLessThan(300));
    await confirmChange(tokenFrom(elsewhere, 'confirm-email-change')).expect((r) => expect(r.status).toBeLessThan(300));
    expect((await user(elsewhere))!.id).toBe(member.user.id);
  });

  it('a reset does not cancel another member\'s email change', async () => {
    const [a, b, bNew] = [email(), email(), email()];
    await register(a);
    const other = await register(b);
    await requestChange(other.accessToken, bNew, ATTACKER).expect((r) => expect(r.status).toBeLessThan(300));
    await reset(a, OWNER);
    await confirmChange(tokenFrom(bNew, 'confirm-email-change')).expect((r) => expect(r.status).toBeLessThan(300));
  });

  it('changing the password also cancels a pending email change', async () => {
    const address = email();
    const elsewhere = email();
    const member = await register(address);
    await requestChange(member.accessToken, elsewhere, ATTACKER).expect((r) => expect(r.status).toBeLessThan(300));
    await http().post('/auth/change-password').set('Authorization', `Bearer ${member.accessToken}`).send({ currentPassword: ATTACKER, newPassword: OWNER }).expect((r) => expect(r.status).toBeLessThan(300));
    await confirmChange(tokenFrom(elsewhere, 'confirm-email-change')).expect(400);
    await login(address, OWNER).expect(200);
  });

  describe('a reset racing the old password (the reset lands after that password was checked)', () => {
    /**
     * Runs a real reset immediately after the real bcrypt check passes, before the caller writes. Hooked on bcrypt, not on
     * a Prisma client: several modules provide their own PrismaService, so app.get() need not be the one AuthService uses.
     */
    const resetAfterPasswordCheck = (address: string) => {
      const state = { landed: 0 };
      (bcrypt.compare as jest.Mock).mockImplementation(async (plain: string, hash: string) => {
        const matches = await actualBcrypt.compare(plain, hash);
        if (matches && state.landed === 0) {
          state.landed++;
          await reset(address, OWNER);
        }
        return matches;
      });
      return state;
    };
    afterEach(() => (bcrypt.compare as jest.Mock).mockImplementation(actualBcrypt.compare));

    it('a password change loses to the reset', async () => {
      const address = email();
      const member = await register(address);
      const race = resetAfterPasswordCheck(address);
      await http().post('/auth/change-password').set('Authorization', `Bearer ${member.accessToken}`).send({ currentPassword: ATTACKER, newPassword: 'AttackerAgain789!' }).expect(400);
      expect(race.landed).toBe(1); // the interleave really happened
      await login(address, 'AttackerAgain789!').expect(401);
      await login(address, OWNER).expect(200);
    });

    it('an email change request loses to the reset', async () => {
      const address = email();
      const member = await register(address);
      const race = resetAfterPasswordCheck(address);
      await requestChange(member.accessToken, email(), ATTACKER).expect(400);
      expect(race.landed).toBe(1); // the interleave really happened
      expect(await prisma.emailChangeToken.count({ where: { userId: member.user.id } })).toBe(0);
    });
  });
});
