import pg from 'pg';
import { pathToFileURL } from 'node:url';

// Restricted runtime grant matrix. New privileges are reviewed and applied
// separately from migrations, using the target's actual runtime login.
export const baseGrants = {
  SELECT: ['Category', 'FxRate'],
  'SELECT, INSERT': ['AIUsage', 'AuditLog', 'NotificationLog', 'OrderItem'],
  'SELECT, INSERT, DELETE': ['WishlistItem'],
  'SELECT, INSERT, UPDATE': [
    'Cart',
    'Order',
    'OrderShipping',
    'Payment',
    'ReturnRequest',
    'SellerDocument',
    'SellerProfile',
    'User',
  ],
  'SELECT, INSERT, UPDATE, DELETE': [
    'Address',
    'CartItem',
    'ListingImage',
    'PasswordResetToken',
    'Product',
    'ProductTranslation',
    'PushSubscription',
    'RateLimit',
    'Review',
  ],
};
export const baseTypes = [
  'PaymentGateway',
  'PaymentStatus',
  'ReturnStatus',
  'ShippingMethod',
];
export const searchFunctions = [
  'product_search_rank(text, text, text)',
  'similarity(text, text)',
  'unaccent(text)',
  'unaccent(regdictionary, text)',
];
export const table = name => `public.${pg.escapeIdentifier(name)}`;

export const jobTables = ['Job', 'ProductEnhancementSuggestion'];
export const jobTypes = ['JobType', 'JobStatus'];
export const jobPrivileges = 'SELECT, INSERT, UPDATE, DELETE';
export const grants = {
  ...baseGrants,
  [jobPrivileges]: [...baseGrants[jobPrivileges], ...jobTables],
};

export function jobGrantSql(login) {
  if (!login || login.includes('\0') || Buffer.byteLength(login) > 63)
    throw new Error('Supply the restricted runtime role name');
  const role = pg.escapeIdentifier(login);
  return [
    `GRANT ${jobPrivileges} ON TABLE ${jobTables.map(table).join(', ')} TO ${role};`,
    `GRANT USAGE ON TYPE ${jobTypes.map(table).join(', ')} TO ${role};`,
  ].join('\n');
}

// Check each permission independently. PostgreSQL treats a comma-separated
// privilege argument to has_table_privilege as ANY, rather than ALL.
export async function verifyJobGrants(client) {
  const { rows } = await client.query(
    `
    SELECT
      (SELECT bool_and(has_table_privilege(relation, privilege))
       FROM unnest($1::text[]) AS t(relation)
       CROSS JOIN unnest($2::text[]) AS p(privilege))
      AND (SELECT bool_and(has_type_privilege(type_name, 'USAGE'))
           FROM unnest($3::text[]) AS t(type_name)) AS allowed
  `,
    [jobTables.map(table), jobPrivileges.split(', '), jobTypes.map(table)]
  );
  if (rows[0]?.allowed !== true)
    throw new Error('Missing runtime job privileges');
}

// Print SQL only. This tool never connects to a database.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(jobGrantSql(process.argv[2]));
