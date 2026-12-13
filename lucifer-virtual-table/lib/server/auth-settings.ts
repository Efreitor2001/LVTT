import 'server-only';

export function requiresVerifiedEmail() {
  return process.env.AUTH_REQUIRE_EMAIL_VERIFICATION === 'true';
}

export function hasAccountMail() {
  return Boolean(process.env.PUBLIC_APP_URL && process.env.SMTP_FROM &&
    (process.env.SMTP_URL_FILE || process.env.SMTP_URL));
}
