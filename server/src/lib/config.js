const configuredOrigins = process.env.CLIENT_ORIGIN || '';

export const allowedOrigins = configuredOrigins
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

export const siteUrl = (allowedOrigins[0] || '').replace(/\/$/, '');
