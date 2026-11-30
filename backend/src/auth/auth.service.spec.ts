import { OAuth2Client } from 'google-auth-library';
import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { MessagingService } from '../messaging/messaging.service';
import { UserService } from '../modules/user/user.service';
import { ImpersonationService } from '../shared/services/impersonation.service';
import { SesEmailService } from '../shared/services/ses-email.service';
import { RedisCacheService, SessionStoreUnavailableException } from '../cache/redis-cache.service';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { UserRole, CulturalLevel } from '@ile-ase/common';

// Mock bcrypt
jest.mock('bcrypt', () => ({
  hash: jest.fn(),
  compare: jest.fn(),
}));

describe('AuthService', () => {
  let service: AuthService;
  let jwtService: JwtService;
  let configService: ConfigService;

  const mockPrismaService = {
    user: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    userProfile: {
      create: jest.fn(),
    },
    userSession: {
      create: jest.fn().mockResolvedValue({}),
    },
    $transaction: jest.fn().mockImplementation(async (fn) => fn()),
  };

  const mockMessagingService = {
    sendDirectMessage: jest.fn(),
  };

  const mockUserService = {
    createUserProfile: jest.fn(),
  };

  const mockSesEmailService = {
    sendEmail: jest.fn(),
  };

  // In-memory stand-in for Redis with real SET-NX semantics; `down = true` makes the strict methods fail closed.
  const store = new Map<string, unknown>();
  const redisState = { down: false };
  const strictGuard = () => {
    if (redisState.down) throw new SessionStoreUnavailableException();
  };
  const mockRedisCacheService = {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(true),
    exists: jest.fn().mockResolvedValue(false),
    del: jest.fn().mockResolvedValue(true),
    existsStrict: jest.fn(async (key: string) => (strictGuard(), store.has(key))),
    setStrict: jest.fn(async (key: string, value: unknown, _ttl: number) => {
      strictGuard();
      store.set(key, value);
    }),
    setIfAbsentStrict: jest.fn(async (key: string, value: unknown, _ttl: number) => {
      strictGuard();
      if (store.has(key)) return false;
      store.set(key, value);
      return true;
    }),
    getStrict: jest.fn(async (key: string) => (strictGuard(), store.has(key) ? store.get(key) : null)),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        JwtService,
        ConfigService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
        {
          provide: MessagingService,
          useValue: mockMessagingService,
        },
        {
          provide: UserService,
          useValue: mockUserService,
        },
        {
          provide: SesEmailService,
          useValue: mockSesEmailService,
        },
        {
          provide: ImpersonationService,
          useValue: {},
        },
        {
          provide: RedisCacheService,
          useValue: mockRedisCacheService,
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    jwtService = module.get<JwtService>(JwtService);
    configService = module.get<ConfigService>(ConfigService);
  });

  describe('register', () => {
    it('should register a new user successfully', async () => {
      const registerDto: RegisterDto = {
        email: 'test@example.com',
        name: 'John Doe',
        password: 'password123',
        role: UserRole.CLIENT,
        phone: '+1234567890',
        yorubaName: 'Adewale',
        culturalLevel: CulturalLevel.AKEKO,
        referredByCode: 'referrer-code',
      };

      const hashedPassword = 'hashedPassword123';
      const newUser = {
        id: 'user123',
        email: registerDto.email,
        password: hashedPassword,
        name: registerDto.name,
        phone: registerDto.phone,
        yorubaName: registerDto.yorubaName,
        role: registerDto.role,
        culturalLevel: registerDto.culturalLevel,
        emailVerified: false,
        emailVerificationToken: 'verificationToken',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      (bcrypt.hash as jest.Mock).mockResolvedValue(hashedPassword);
      (mockPrismaService.user.findUnique as jest.Mock).mockResolvedValue(null);
      (mockPrismaService.user.create as jest.Mock).mockResolvedValue(newUser);
      (mockUserService.createUserProfile as jest.Mock).mockResolvedValue({});

      const result = await service.register(registerDto);

      expect(bcrypt.hash).toHaveBeenCalledWith(registerDto.password, 10);
      expect(mockPrismaService.user.findUnique).toHaveBeenCalledWith({
        where: { email: registerDto.email },
      });
      expect(mockPrismaService.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            email: registerDto.email,
            passwordHash: hashedPassword,
            name: registerDto.name,
          }),
        })
      );
      expect(result).toMatchObject({
        user: expect.objectContaining({
          id: newUser.id,
          email: newUser.email,
          name: newUser.name,
          role: newUser.role,
        }),
        accessToken: expect.any(String),
        refreshToken: expect.any(String),
      });
    });

    it('should throw ConflictException when user already exists', async () => {
      const registerDto: RegisterDto = {
        email: 'test@example.com',
        name: 'John Doe',
        password: 'password123',
        role: UserRole.CLIENT,
        phone: '+1234567890',
        yorubaName: 'Adewale',
        culturalLevel: CulturalLevel.AKEKO,
        referredByCode: 'referrer-code',
      };

      const existingUser = { id: 'user123', email: registerDto.email };

      (mockPrismaService.user.findUnique as jest.Mock).mockResolvedValue(existingUser);

      await expect(service.register(registerDto)).rejects.toThrow(ConflictException);
      expect(mockPrismaService.user.findUnique).toHaveBeenCalledWith({
        where: { email: registerDto.email },
      });
    });
  });

  describe('login', () => {
    it('should return user and tokens when credentials are valid', async () => {
      const loginDto: LoginDto = {
        email: 'test@example.com',
        password: 'password123',
      };

      const user = {
        id: 'user123',
        email: loginDto.email,
        passwordHash: 'hashedPassword123',
        name: 'John Doe',
        phone: '+1234567890',
        yorubaName: 'Adewale',
        role: UserRole.CLIENT,
        culturalLevel: CulturalLevel.AKEKO,
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const accessToken = 'accessToken123';

      (mockPrismaService.user.findUnique as jest.Mock).mockResolvedValue(user);
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      jest.spyOn(jwtService, 'sign').mockReturnValue(accessToken as any);

      const result = await service.login(loginDto);

      expect(mockPrismaService.user.findUnique).toHaveBeenCalled();
      expect(bcrypt.compare).toHaveBeenCalledWith(loginDto.password, user.passwordHash);
      expect(result).toMatchObject({
        user: expect.objectContaining({ id: user.id, email: user.email, role: user.role }),
        accessToken: expect.any(String),
        refreshToken: expect.any(String),
      });
    });

    it('signs the access token with the configured JWT_EXPIRES_IN, not a hardcoded value', async () => {
      const loginDto: LoginDto = { email: 'test@example.com', password: 'password123' };
      const user = {
        id: 'user123',
        email: loginDto.email,
        passwordHash: 'hashedPassword123',
        role: UserRole.CLIENT,
      };

      (mockPrismaService.user.findUnique as jest.Mock).mockResolvedValue(user);
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      const signSpy = jest.spyOn(jwtService, 'sign').mockReturnValue('token' as any);

      await service.login(loginDto);

      // Regression guard: generateTokens() used to hardcode expiresIn: '1h'
      // regardless of JWT_EXPIRES_IN/.env.example's documented 15m default.
      expect(signSpy).toHaveBeenCalledWith(
        expect.objectContaining({ jti: expect.any(String) }),
        expect.objectContaining({ expiresIn: '15m' })
      );
      expect(signSpy).toHaveBeenCalledWith(
        expect.objectContaining({ jti: expect.any(String) }),
        expect.objectContaining({ expiresIn: '7d' })
      );
    });

    it('should throw UnauthorizedException when credentials are invalid', async () => {
      const loginDto: LoginDto = {
        email: 'test@example.com',
        password: 'wrongPassword',
      };

      const user = {
        id: 'user123',
        email: loginDto.email,
        passwordHash: 'hashedPassword123',
      };

      (mockPrismaService.user.findUnique as jest.Mock).mockResolvedValue(user);
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);

      await expect(service.login(loginDto)).rejects.toThrow(UnauthorizedException);
      expect(bcrypt.compare).toHaveBeenCalledWith(loginDto.password, user.passwordHash);
    });

    it('should throw UnauthorizedException when user does not exist', async () => {
      const loginDto: LoginDto = {
        email: 'nonexistent@example.com',
        password: 'password123',
      };

      (mockPrismaService.user.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(service.login(loginDto)).rejects.toThrow(UnauthorizedException);
      expect(mockPrismaService.user.findUnique).toHaveBeenCalledWith({
        where: { email: loginDto.email },
      });
    });
  });

  describe('login refused for banned or suspended accounts', () => {
    const base = { id: 'user123', email: 'test@example.com', passwordHash: 'h', role: UserRole.CLIENT };

    it('refuses a banned account with the right password, and says why', async () => {
      (mockPrismaService.user.findUnique as jest.Mock).mockResolvedValue({ ...base, bannedAt: new Date() });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      const signSpy = jest.spyOn(jwtService, 'sign');

      await expect(service.login({ email: base.email, password: 'pw' })).rejects.toThrow(/banned/);
      expect(signSpy).not.toHaveBeenCalled();
    });

    it('refuses a suspended account until the suspension ends', async () => {
      (mockPrismaService.user.findUnique as jest.Mock).mockResolvedValue({ ...base, suspendedUntil: new Date(Date.now() + 86_400_000) });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      await expect(service.login({ email: base.email, password: 'pw' })).rejects.toThrow(/suspended until/);
    });
  });

  describe('logout / token revocation', () => {
    const user = { id: 'user123', email: 'test@example.com', role: UserRole.CLIENT, verified: true };
    const refreshPayload = (jti: string | undefined) =>
      ({ sub: 'user123', email: user.email, role: UserRole.CLIENT, verified: true, jti, exp: Math.floor(Date.now() / 1000) + 1000 }) as any;

    beforeEach(() => {
      store.clear();
      redisState.down = false;
      Object.values(mockRedisCacheService).forEach((fn) => (fn as jest.Mock).mockClear());
      (mockPrismaService.user.findUnique as jest.Mock).mockResolvedValue(user);
    });
    afterEach(() => jest.restoreAllMocks());

    it('logout() denylists the session jti with a TTL capped to the token`s own remaining lifetime', async () => {
      const exp = Math.floor(Date.now() / 1000) + 900; // 15 minutes out

      await service.logout('session-jti-1', exp);

      expect(mockRedisCacheService.setStrict).toHaveBeenCalledWith('auth:denylist:session-jti-1', '1', expect.any(Number));
      const ttlArg = mockRedisCacheService.setStrict.mock.calls[0][2];
      expect(ttlArg).toBeGreaterThan(0);
      expect(ttlArg).toBeLessThanOrEqual(900);
    });

    it('logout() fails closed (503) when Redis cannot record the revocation, instead of reporting success', async () => {
      redisState.down = true;
      await expect(service.logout('session-jti-1', undefined)).rejects.toBeInstanceOf(SessionStoreUnavailableException);
    });

    it('refreshToken() rejects a refresh token revoked by logout, immediately', async () => {
      jest.spyOn(jwtService, 'verify').mockReturnValue(refreshPayload('revoked-jti'));
      store.set('auth:denylist:revoked-jti', '1');
      const started = Date.now();

      await expect(service.refreshToken('some.refresh.token')).rejects.toThrow(UnauthorizedException);
      expect(Date.now() - started).toBeLessThan(500); // no waiting for a rotation result that will never come
    });

    it('refreshToken() rotates: the spent refresh token is denylisted so it cannot be replayed', async () => {
      jest.spyOn(jwtService, 'verify').mockReturnValue(refreshPayload('old-jti'));
      jest.spyOn(jwtService, 'sign').mockReturnValue('new-token' as any);

      const result = await service.refreshToken('some.refresh.token');

      expect(result).toMatchObject({ accessToken: 'new-token', refreshToken: 'new-token' });
      expect(store.get('auth:denylist:old-jti')).toBe('rotated');
      expect(mockRedisCacheService.setIfAbsentStrict).toHaveBeenCalledWith('auth:denylist:old-jti', 'rotated', expect.any(Number));
    });

    it('refreshToken() is atomic: concurrent refreshes of one token mint ONE new session and all get it', async () => {
      jest.spyOn(jwtService, 'verify').mockReturnValue(refreshPayload('shared-jti'));
      let n = 0;
      const sign = jest.spyOn(jwtService, 'sign').mockImplementation(() => `token-${++n}` as any);

      const results = await Promise.all([1, 2, 3, 4, 5].map(() => service.refreshToken('some.refresh.token')));

      expect(sign).toHaveBeenCalledTimes(2); // one access + one refresh token, i.e. one session
      results.forEach((r) => expect(r).toEqual(results[0]));
    });

    it('refreshToken() refuses a token spent by rotation once the grace result is gone', async () => {
      jest.spyOn(jwtService, 'verify').mockReturnValue(refreshPayload('spent-jti'));
      store.set('auth:denylist:spent-jti', 'rotated'); // rotated earlier; auth:rotation:spent-jti has expired

      await expect(service.refreshToken('some.refresh.token')).rejects.toThrow('Refresh token has been revoked');
    });

    it('refreshToken() rejects a token without a jti (it could not be spent atomically)', async () => {
      jest.spyOn(jwtService, 'verify').mockReturnValue(refreshPayload(undefined));
      await expect(service.refreshToken('some.refresh.token')).rejects.toThrow(UnauthorizedException);
      expect(mockRedisCacheService.setIfAbsentStrict).not.toHaveBeenCalled();
    });

    it('refreshToken() reports infrastructure failures as themselves, not as 401', async () => {
      jest.spyOn(jwtService, 'verify').mockReturnValue(refreshPayload('jti-x'));
      redisState.down = true;
      await expect(service.refreshToken('some.refresh.token')).rejects.toBeInstanceOf(SessionStoreUnavailableException);

      redisState.down = false;
      const dbDown = new Error('database connection lost');
      (mockPrismaService.user.findUnique as jest.Mock).mockRejectedValueOnce(dbDown);
      await expect(service.refreshToken('some.refresh.token')).rejects.toBe(dbDown);
      expect(store.has('auth:denylist:jti-x')).toBe(false); // nothing spent by a failed attempt
    });

    it('refreshToken() still answers 401 for a bad signature', async () => {
      jest.spyOn(jwtService, 'verify').mockImplementation(() => {
        throw new Error('invalid signature');
      });
      await expect(service.refreshToken('forged')).rejects.toThrow('Invalid refresh token');
    });

    describe('revokeSession() — logout that works after the access token has expired', () => {
      const ACCESS_SECRET = 'test-access-secret-at-least-32-characters!!';
      const REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters!';

      beforeEach(() => {
        jest.spyOn(configService, 'get').mockImplementation(((key: string) =>
          ({ JWT_SECRET: ACCESS_SECRET, JWT_REFRESH_SECRET: REFRESH_SECRET } as Record<string, string>)[key]) as any);
      });

      const sign = (secret: string, jti: string, expiresIn: string) =>
        jwtService.sign({ sub: 'user123', jti }, { secret, expiresIn });

      it('revokes the session from a valid refresh token even though the access token is already expired', async () => {
        const expiredAccess = sign(ACCESS_SECRET, 'sess-1', '-10s');
        const refresh = sign(REFRESH_SECRET, 'sess-1', '7d');

        await expect(service.revokeSession({ accessToken: expiredAccess, refreshToken: refresh })).resolves.toEqual({
          message: 'Logged out successfully',
        });

        expect(mockRedisCacheService.setStrict).toHaveBeenCalledTimes(1);
        expect(mockRedisCacheService.setStrict).toHaveBeenCalledWith('auth:denylist:sess-1', '1', expect.any(Number));
      });

      it('revokes from a valid access token alone', async () => {
        await service.revokeSession({ accessToken: sign(ACCESS_SECRET, 'sess-2', '15m') });
        expect(mockRedisCacheService.setStrict).toHaveBeenCalledWith('auth:denylist:sess-2', '1', expect.any(Number));
      });

      it('denylists a shared jti only once when both tokens are presented', async () => {
        await service.revokeSession({
          accessToken: sign(ACCESS_SECRET, 'sess-3', '15m'),
          refreshToken: sign(REFRESH_SECRET, 'sess-3', '7d'),
        });
        expect(mockRedisCacheService.setStrict).toHaveBeenCalledTimes(1);
      });

      it('does NOT report success when the revocation cannot be recorded (Redis down)', async () => {
        redisState.down = true;
        await expect(service.revokeSession({ accessToken: sign(ACCESS_SECRET, 'sess-5', '15m') })).rejects.toBeInstanceOf(
          SessionStoreUnavailableException
        );
      });

      it('ignores forged, wrong-secret and garbage tokens: nothing is revoked, and it still succeeds', async () => {
        const result = await service.revokeSession({
          accessToken: sign('some-other-secret-that-is-long-enough-xx', 'victim-jti', '15m'),
          refreshToken: 'not.a.jwt',
        });
        expect(result).toEqual({ message: 'Logged out successfully' });
        expect(mockRedisCacheService.setStrict).not.toHaveBeenCalled();
      });

      it('does not let an access token stand in for a refresh token (secrets are not interchangeable)', async () => {
        // an access token presented in the refresh slot must fail verification against the refresh secret
        await service.revokeSession({ refreshToken: sign(ACCESS_SECRET, 'sess-4', '15m') });
        expect(mockRedisCacheService.setStrict).not.toHaveBeenCalled();
      });

      it('succeeds with no tokens at all', async () => {
        await expect(service.revokeSession({})).resolves.toEqual({ message: 'Logged out successfully' });
        expect(mockRedisCacheService.setStrict).not.toHaveBeenCalled();
      });
    });
  });

  describe('verifyGoogleToken', () => {
    // November 6, 2026: sign-in links to an existing account by email, so an
    // address Google hasn't verified must not get in.
    it('refuses a Google token whose email Google has not verified', async () => {
      jest.spyOn(configService, 'get').mockImplementation((key: string) => (key === 'GOOGLE_CLIENT_ID' ? 'client-id' : 'irrelevant'));
      const verify = jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockImplementation(async () => ({
        getPayload: () => ({ sub: 'g-1', email: 'victim@example.com', email_verified: false }),
      }) as never);
      const linkSpy = jest.spyOn(service, 'findOrCreateGoogleUser');

      await expect(service.verifyGoogleToken('credential')).rejects.toThrow('Google has not verified this email address');
      expect(linkSpy).not.toHaveBeenCalled();
      verify.mockRestore();
    });

    it('signs in with a verified Google email', async () => {
      jest.spyOn(configService, 'get').mockImplementation((key: string) => (key === 'GOOGLE_CLIENT_ID' ? 'client-id' : 'irrelevant'));
      const verify = jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockImplementation(async () => ({
        getPayload: () => ({ sub: 'g-1', email: 'ade@example.com', email_verified: true, name: 'Adé' }),
      }) as never);
      const linkSpy = jest.spyOn(service, 'findOrCreateGoogleUser').mockResolvedValue({} as never);

      await service.verifyGoogleToken('credential');
      expect(linkSpy).toHaveBeenCalledWith(expect.objectContaining({ googleId: 'g-1', email: 'ade@example.com' }));
      verify.mockRestore();
    });

    describe('account identity (November 30, 2026)', () => {
      const profile = { googleId: 'g-owner', email: 'owner@example.com', name: 'Adé' };
      const row = (over: object) => ({ id: 'u1', email: profile.email, name: 'x', role: 'CLIENT', verified: false, googleId: null, passwordHash: 'hash', ...over });
      const table = (rows: Array<Record<string, unknown>>) =>
        mockPrismaService.user.findUnique.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
          rows.find((r) => Object.entries(where).every(([k, v]) => r[k] === v)) ?? null);
      beforeEach(() => {
        jest.spyOn(service as never, 'generateTokens' as never).mockResolvedValue({ accessToken: 'a', refreshToken: 'r' } as never);
        mockPrismaService.user.create.mockReset();
        mockPrismaService.user.update.mockReset();
      });

      it.each([
        ['never verified', {}],
        ['verified by its link (which proves the address, not who chose the password)', { emailVerifiedAt: new Date() }],
        ['with no password', { passwordHash: '' }],
        ['tied to a different Google ID', { googleId: 'g-someone-else' }],
        ['of an admin', { role: 'ADMIN' }],
      ])('refuses an existing account with the same email: %s', async (_name, over) => {
        table([row(over)]);
        await expect(service.findOrCreateGoogleUser(profile)).rejects.toThrow(AuthService.GOOGLE_EMAIL_TAKEN);
        expect(mockPrismaService.user.update).not.toHaveBeenCalled();
        expect(mockPrismaService.user.create).not.toHaveBeenCalled();
      });

      it('signs in by Google ID even when the account email has since changed', async () => {
        table([row({ googleId: 'g-owner', email: 'changed@example.com' })]);
        await expect(service.findOrCreateGoogleUser(profile)).resolves.toMatchObject({ user: { id: 'u1' }, accessToken: 'a' });
        expect(mockPrismaService.user.update).not.toHaveBeenCalled();
      });

      it('signs in by Google ID, never into another account that holds the same email', async () => {
        table([row({ id: 'other' }), row({ id: 'mine', googleId: 'g-owner', email: 'old@example.com' })]);
        await expect(service.findOrCreateGoogleUser(profile)).resolves.toMatchObject({ user: { id: 'mine' } });
      });

      it('an address registered between the check and the create is refused', async () => {
        table([]);
        mockPrismaService.user.create.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
        await expect(service.findOrCreateGoogleUser(profile)).rejects.toThrow(AuthService.GOOGLE_EMAIL_TAKEN);
      });

      it('the same Google sign-in run twice uses the account the first one made', async () => {
        const rows: Array<Record<string, unknown>> = [];
        table(rows);
        mockPrismaService.user.create.mockImplementation(async () => {
          rows.push(row({ id: 'first', googleId: 'g-owner' }));
          throw Object.assign(new Error('unique'), { code: 'P2002' });
        });
        await expect(service.findOrCreateGoogleUser(profile)).resolves.toMatchObject({ user: { id: 'first' } });
      });

      it('any other database error is not turned into "already exists"', async () => {
        table([]);
        mockPrismaService.user.create.mockRejectedValue(new Error('connection lost'));
        await expect(service.findOrCreateGoogleUser(profile)).rejects.toThrow('connection lost');
      });
    });

    it('refuses to verify when GOOGLE_CLIENT_ID is not configured, instead of silently verifying with no audience restriction', async () => {
      // Regression guard: production ran with GOOGLE_CLIENT_ID entirely
      // unset for a while -- new OAuth2Client(undefined) + audience:
      // undefined doesn't fail in an obviously diagnosable way, it either
      // throws a generic "Invalid Google token" or verifies without
      // actually restricting the token's audience to this app.
      jest.spyOn(configService, 'get').mockImplementation((key: string) =>
        key === 'GOOGLE_CLIENT_ID' ? undefined : 'irrelevant'
      );

      await expect(service.verifyGoogleToken('some-credential')).rejects.toThrow(
        'Google sign-in is not configured'
      );
    });
  });

  describe('emailed token links keep the token out of the query string', () => {
    // The token goes in the URL fragment, which browsers never send to a server (CloudFront/nginx logs, Referer).
    const senders: Array<[string, string, (svc: any) => Promise<void>]> = [
      ['verification', '/verify-email#token=tok-123', (svc) => svc.sendVerificationEmail('a@b.test', 'Àdùkẹ́', 'tok-123')],
      ['email change', '/confirm-email-change#token=tok-123', (svc) => svc.sendEmailChangeConfirmation('a@b.test', 'Àdùkẹ́', 'tok-123')],
      ['password reset', '/reset-password#token=tok-123', (svc) => svc.sendPasswordResetEmail('a@b.test', 'Àdùkẹ́', 'tok-123')],
    ];
    it.each(senders)('%s email links to %s', async (_label, expected, send) => {
      jest.spyOn(configService, 'get').mockImplementation(((key: string) => (key === 'FRONTEND_URL' ? 'https://iluase.com' : undefined)) as any);
      mockSesEmailService.sendEmail.mockClear().mockResolvedValue(undefined);
      await send(service);
      const html = mockSesEmailService.sendEmail.mock.calls[0][2] as string;
      expect(html).toContain(`https://iluase.com${expected}`);
      expect(html).not.toContain('?token=');
    });
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
