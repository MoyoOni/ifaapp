import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';

/**
 * Account recovery (November 30, 2026): what a password reset or change must end, and who wins when one lands while the
 * old password is being used. Real AuthService methods and real bcrypt over a small in-memory store that honours the
 * `where` clauses. The same rules run against a real database in test/google-account-linking.integration.spec.ts.
 */
type Row = Record<string, unknown>;
const matches = (r: Row, where: Row) => Object.entries(where).every(([k, v]) => r[k] === v);

function setup() {
  const users: Row[] = [];
  const resets: Row[] = [];
  const changes: Row[] = [];
  let beforeTransaction: (() => Promise<void>) | null = null;
  const model = (rows: Row[]) => ({
    findUnique: async ({ where, include }: { where: Row; include?: unknown }) => {
      const r = rows.find((x) => matches(x, where));
      return r ? { ...r, ...(include ? { user: users.find((u) => u.id === r.userId) } : {}) } : null;
    },
    create: async ({ data }: { data: Row }) => (rows.push({ id: `t${rows.length}`, usedAt: null, ...data }), data),
    update: async ({ where, data }: { where: Row; data: Row }) => Object.assign(rows.find((x) => matches(x, where))!, data),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const hit = rows.filter((x) => matches(x, where));
      hit.forEach((r) => Object.assign(r, data));
      return { count: hit.length };
    },
  });
  const prisma: Row = { user: model(users), passwordResetToken: model(resets), emailChangeToken: model(changes) };
  prisma.$transaction = async (work: unknown) => {
    const hook = beforeTransaction;
    beforeTransaction = null;
    if (hook) await hook();
    return typeof work === 'function' ? work(prisma) : Promise.all(work as Promise<unknown>[]);
  };
  const service = Object.create(AuthService.prototype);
  const emails: Array<{ to: string; html: string }> = [];
  Object.assign(service, {
    prisma,
    logger: { log() {}, warn() {}, error() {} },
    configService: { get: () => 'https://example.test' },
    sesEmailService: { sendEmail: async (to: string, _s: string, html: string) => void emails.push({ to, html }) },
    generateTokens: async () => ({ accessToken: 'a' }),
  });
  const token = () => /#token=([a-f0-9]+)/.exec(emails[emails.length - 1].html)![1];
  return {
    service, users, changes, token,
    onNextTransaction: (f: () => Promise<void>) => void (beforeTransaction = f),
    member: async (id: string, password = 'old-password') =>
      void users.push({ id, email: `${id}@example.com`, name: id, role: 'CLIENT', passwordHash: await bcrypt.hash(password, 4) }),
    passwordIs: (id: string, p: string) => bcrypt.compare(p, users.find((u) => u.id === id)!.passwordHash as string),
  };
}

describe('account recovery', () => {
  it('control: an email change confirms when nothing happened to the password', async () => {
    const t = setup();
    await t.member('m');
    await t.service.requestEmailChange('m', 'new@example.com', 'old-password');
    await t.service.confirmEmailChange(t.token());
    expect(t.users[0].email).toBe('new@example.com');
  });

  it('a reset cancels a pending email change', async () => {
    const t = setup();
    await t.member('m');
    await t.service.requestEmailChange('m', 'attacker@example.com', 'old-password');
    const link = t.token();
    await t.service.requestPasswordReset('m@example.com');
    await t.service.resetPassword(t.token(), 'owner-password');
    await expect(t.service.confirmEmailChange(link)).rejects.toThrow('invalid or has expired');
    expect(t.users[0].email).toBe('m@example.com');
    expect(await t.passwordIs('m', 'owner-password')).toBe(true);
  });

  it('a password change cancels a pending email change', async () => {
    const t = setup();
    await t.member('m');
    await t.service.requestEmailChange('m', 'attacker@example.com', 'old-password');
    const link = t.token();
    await t.service.changePassword('m', 'old-password', 'owner-password');
    await expect(t.service.confirmEmailChange(link)).rejects.toThrow('invalid or has expired');
  });

  it.each(['reset', 'change'])("a password %s leaves other members' email changes alone", async (how) => {
    const t = setup();
    await t.member('m');
    await t.member('other');
    await t.service.requestEmailChange('other', 'other-new@example.com', 'old-password');
    const link = t.token();
    if (how === 'reset') {
      await t.service.requestPasswordReset('m@example.com');
      await t.service.resetPassword(t.token(), 'owner-password');
    } else await t.service.changePassword('m', 'old-password', 'owner-password');
    await t.service.confirmEmailChange(link);
    expect(t.users[1].email).toBe('other-new@example.com');
  });

  it('does not rewrite the record of an email change that was already used', async () => {
    const t = setup();
    await t.member('m');
    await t.service.requestEmailChange('m', 'new@example.com', 'old-password');
    await t.service.confirmEmailChange(t.token());
    const used = (t.changes[0].usedAt = new Date(2020, 1, 1));
    await t.service.changePassword('m', 'old-password', 'owner-password');
    expect(t.changes[0].usedAt).toBe(used);
  });

  it('a password change that checked the old password loses to a reset that lands first', async () => {
    const t = setup();
    await t.member('m');
    const ownerHash = await bcrypt.hash('owner-password', 4);
    t.onNextTransaction(async () => void Object.assign(t.users[0], { passwordHash: ownerHash }));
    await expect(t.service.changePassword('m', 'old-password', 'attacker-again')).rejects.toThrow('incorrect');
    expect(await t.passwordIs('m', 'owner-password')).toBe(true);
  });

  it('an email change request that checked the old password loses to a reset that lands first', async () => {
    const t = setup();
    await t.member('m');
    const ownerHash = await bcrypt.hash('owner-password', 4);
    t.onNextTransaction(async () => void Object.assign(t.users[0], { passwordHash: ownerHash }));
    await expect(t.service.requestEmailChange('m', 'attacker@example.com', 'old-password')).rejects.toThrow('incorrect');
    expect(t.changes).toHaveLength(0);
  });
});
