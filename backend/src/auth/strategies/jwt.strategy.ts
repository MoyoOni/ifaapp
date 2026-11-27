import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisCacheService } from '../../cache/redis-cache.service';
import { UserRole } from '@ile-ase/common';
import { TOKEN_DENYLIST_PREFIX } from '../token-denylist.constants';
import { ACCESS_COOKIE, cookieToken } from '../session-cookies';

export interface JwtPayload {
  sub: string; // userId
  email: string;
  role: UserRole;
  verified: boolean;
  isImpersonated?: boolean;
  impersonatorId?: string;
  /** Set on impersonation tokens (ImpersonationService): the admin's user ID and email. */
  impersonatedBy?: string;
  impersonatedByEmail?: string;
  jti?: string; // unique per token pair, used for logout/revocation
  exp?: number; // standard JWT claim, populated by passport-jwt at verify time
  iat?: number; // standard JWT claim (seconds), set automatically when signing
}

/**
 * True for a token issued before the account's last password change/reset --
 * that ends every other session. Compared at whole-second precision (JWT `iat`
 * is in seconds), so the fresh token issued in the same second as the change
 * stays valid.
 */
export function issuedBeforePasswordChange(iat: number | undefined, passwordChangedAt: Date | null | undefined): boolean {
  if (!iat || !passwordChangedAt) return false;
  return iat < Math.floor(passwordChangedAt.getTime() / 1000);
}

/**
 * Why a banned or suspended account can't sign in or keep a session, or null.
 * Until November 6, 2026 nothing read these fields: an admin ban or
 * suspension only sent the member an email and they carried on as before.
 */
export function accountBlock(user: { bannedAt?: Date | null; suspendedUntil?: Date | null }, now = new Date()): string | null {
  if (user.bannedAt) return 'This account has been banned. Contact hello@iluase.com if you think this is a mistake.';
  if (user.suspendedUntil && user.suspendedUntil > now) {
    return `This account is suspended until ${user.suspendedUntil.toDateString()}.`;
  }
  return null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private configService: ConfigService,
    private prisma: PrismaService,
    private redisCache: RedisCacheService
  ) {
    const jwtSecret = configService.get<string>('JWT_SECRET');
    if (!jwtSecret) {
      throw new Error('JWT_SECRET environment variable is required');
    }
    super({
      // Bearer header first (native apps, older bundles); otherwise the website's
      // httpOnly cookie, read only when the request opted into cookie transport.
      jwtFromRequest: ExtractJwt.fromExtractors([
        ExtractJwt.fromAuthHeaderAsBearerToken(),
        (req) => cookieToken(req, ACCESS_COOKIE) ?? null,
      ]),
      ignoreExpiration: false,
      secretOrKey: jwtSecret,
    });
  }

  async validate(payload: JwtPayload) {
    // Revoked on logout (see AuthService.logout) — a stateless JWT is otherwise
    // valid until natural expiry with no way to invalidate it early. Strict: if
    // Redis cannot answer this fails closed (503) rather than accepting the token.
    if (payload.jti && (await this.redisCache.existsStrict(`${TOKEN_DENYLIST_PREFIX}${payload.jti}`))) {
      throw new UnauthorizedException('Token has been revoked');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    if (issuedBeforePasswordChange(payload.iat, user.passwordChangedAt)) {
      throw new UnauthorizedException('Session ended because the password was changed');
    }
    if (issuedBeforePasswordChange(payload.iat, user.sessionsRevokedAt)) {
      throw new UnauthorizedException('Session ended by an administrator');
    }

    const blocked = accountBlock(user);
    if (blocked) throw new UnauthorizedException(blocked);

    return {
      id: user.id,
      // CurrentUserPayload declares `sub` as a required field (and several
      // ownership checks — UsersController.findOne/update, ClientSessionNotesService —
      // read currentUser.sub, not currentUser.id) but this never set it, so
      // `sub` was always undefined and every one of those self-access checks
      // always failed for non-admins. This was a real, silent authorization bug.
      sub: user.id,
      email: user.email,
      role: user.role,
      verified: user.verified,
      adminSubRole: user.adminSubRole ?? undefined,
      isImpersonated: payload.isImpersonated || false,
      // Impersonation tokens carry the admin as `impersonatedBy`; this read only `impersonatorId` (never set), so
      // JwtAuthGuard's getImpersonationInfo() saw no admin and reset isImpersonated to false on every request.
      impersonatorId: payload.impersonatorId ?? payload.impersonatedBy,
      impersonatedBy: payload.impersonatedBy,
      impersonatedByEmail: payload.impersonatedByEmail,
      jti: payload.jti,
      exp: payload.exp,
    };
  }
}
