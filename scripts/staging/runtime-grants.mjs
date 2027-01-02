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
const eventTables = ['Event'];
const eventTypes = ['EventType', 'EventActorRole'];
const eventPrivileges = 'SELECT, INSERT';
const viewTables = ['ProductViewDaily'];
const viewPrivileges = jobPrivileges;
const attributeTables = ['ProductAttribute'];
const attributeTypes = ['ProductAttributeKey'];
const attributePrivileges = jobPrivileges;
const draftTables = ['ListingDraft'];
const draftPrivileges = 'SELECT, INSERT, UPDATE';
export const grants = {
  ...baseGrants,
  [draftPrivileges]: [...baseGrants[draftPrivileges], ...draftTables],
  [jobPrivileges]: [
    ...baseGrants[jobPrivileges],
    ...jobTables,
    ...viewTables,
    ...attributeTables,
  ],
  [eventPrivileges]: [...baseGrants[eventPrivileges], ...eventTables],
};

function grantSql(login, tables, privileges, types = []) {
  if (!login || login.includes('\0') || Buffer.byteLength(login) > 63)
    throw new Error('Supply the restricted runtime role name');
  const role = pg.escapeIdentifier(login);
  const statements = [
    `GRANT ${privileges} ON TABLE ${tables.map(table).join(', ')} TO ${role};`,
  ];
  if (types.length)
    statements.push(
      `GRANT USAGE ON TYPE ${types.map(table).join(', ')} TO ${role};`
    );
  return statements.join('\n');
}

export function jobGrantSql(login) {
  return grantSql(login, jobTables, jobPrivileges, jobTypes);
}

export function runtimeGrantSql(login) {
  return [
    jobGrantSql(login),
    grantSql(login, eventTables, eventPrivileges, eventTypes),
    grantSql(login, viewTables, viewPrivileges),
    grantSql(login, attributeTables, attributePrivileges, attributeTypes),
    grantSql(login, draftTables, draftPrivileges),
  ].join('\n');
}

// Check each permission independently. PostgreSQL treats a comma-separated
// privilege argument to has_table_privilege as ANY, rather than ALL.
async function hasGrants(client, tables, privileges, types = []) {
  const { rows } = await client.query(
    `
    SELECT
      (SELECT bool_and(has_table_privilege(relation, privilege))
       FROM unnest($1::text[]) AS t(relation)
       CROSS JOIN unnest($2::text[]) AS p(privilege))
      AND (SELECT COALESCE(bool_and(has_type_privilege(type_name, 'USAGE')), true)
           FROM unnest($3::text[]) AS t(type_name)) AS allowed
  `,
    [tables.map(table), privileges.split(', '), types.map(table)]
  );
  return rows[0]?.allowed === true;
}

export async function verifyJobGrants(client) {
  if (!(await hasGrants(client, jobTables, jobPrivileges, jobTypes)))
    throw new Error('Missing runtime job privileges');
}

export async function verifyEventGrants(client) {
  if (!(await hasGrants(client, eventTables, eventPrivileges, eventTypes)))
    throw new Error('Missing runtime event privileges');
  if (!(await hasGrants(client, viewTables, viewPrivileges)))
    throw new Error('Missing runtime product view privileges');
}

export async function verifyRuntimeGrants(client) {
  await verifyJobGrants(client);
  await verifyEventGrants(client);
  if (
    !(await hasGrants(
      client,
      attributeTables,
      attributePrivileges,
      attributeTypes
    ))
  )
    throw new Error('Missing runtime product attribute privileges');
  if (!(await hasGrants(client, draftTables, draftPrivileges)))
    throw new Error('Missing runtime listing draft privileges');
}

// Print SQL only. This tool never connects to a database.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(runtimeGrantSql(process.argv[2]));
