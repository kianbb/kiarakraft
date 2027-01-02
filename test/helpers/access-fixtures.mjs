import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { verifyIdentity } from '../../scripts/dev/database.mjs';

const roles = {
  buyerA: 'BUYER',
  buyerB: 'BUYER',
  sellerA: 'SELLER',
  sellerB: 'SELLER',
  waiting: 'SELLER',
  refused: 'SELLER',
  operator: 'ADMIN',
  demoted: 'ADMIN',
  deleted: 'ADMIN',
};

export async function accessFixtures(client, kind, run) {
  await verifyIdentity(client, kind);
  const key = randomUUID().replaceAll('-', '').slice(0, 20);
  const id = label => label + key;
  const ip =
    '127.' +
    [0, 2, 4]
      .map(offset => parseInt(key.slice(offset, offset + 2), 16))
      .join('.');
  const users = Object.fromEntries(
    Object.entries(roles).map(([name, role]) => [
      name,
      {
        role,
        id: id(name),
        email: id(name).toLowerCase() + '@kiarakraft.invalid',
      },
    ])
  );
  const ids = Object.values(users).map(user => user.id);
  const stamp = '2026-01-01T00:00:00.000Z';
  const f = {
    key,
    ip,
    users,
    stamp,
    newEmail: id('new') + '@kiarakraft.invalid',
    order: id('order'),
    item: id('item'),
    address: id('addr'),
    line: id('line'),
    shop: id('shop'),
    product: id('product'),
    photo: id('photo'),
    doc: id('doc'),
    review: id('review'),
    request: id('request'),
    shipment: id('shipping'),
    pending: id('waitingShop'),
    moderation: id('cmod'),
    draft: id('draft'),
    shared: id('shared'),
    otherShop: id('second'),
    otherProduct: id('secondProduct'),
    missing: id('missing'),
    endpoint: 'https://push.invalid/' + key,
    phone: id('phone'),
    secret: id('private'),
    otherAddress: id('otherAddress'),
    otherLine: id('otherLine'),
    otherPhone: id('otherPhone'),
  };
  const shops = [f.shop, f.otherShop, f.pending, id('refusedShop')];
  const products = [
    f.product,
    f.otherProduct,
    id('hiddenWaiting'),
    id('hiddenRefused'),
  ];
  f.hidden = shops.slice(2).map((shop, i) => ({
    shop,
    product: products[i + 2],
    person: i ? 'refused' : 'waiting',
  }));
  const sql = (query, params) => client.query(query, params);
  // All fixture rows carry the run key directly or through their parent.
  // Compare whole business rows, including timestamps. Never print their values.
  const scope = [
    ['ReturnRequest', '"userId"'],
    ['Review', '"userId"'],
    ['WishlistItem', '"userId"'],
    ['CartItem', '"cartId"'],
    ['Cart', '"userId"'],
    ['Payment', '"orderId"'],
    ['OrderShipping', '"orderId"'],
    ['OrderItem', '"orderId"'],
    ['Order', '"userId"'],
    ['Address', '"userId"'],
    ['ListingImage', '"productId"'],
    ['ListingDraft', '"sellerId"'],
    ['SellerDocument', '"sellerId"'],
    ['Product', '"sellerId"'],
    ['SellerProfile', '"userId"'],
    ['PushSubscription', '"userId"'],
    ['User', 'id'],
  ];
  const where = (table, column) =>
    table === 'User'
      ? '(id=ANY($2::text[]) OR email=$3)'
      : `(id LIKE $1 OR ${column} LIKE $1)`;
  const snapshotSql = scope
    .map(
      ([table, column]) =>
        `SELECT '${table}' AS name, jsonb_agg(to_jsonb(t) ORDER BY id)::text AS rows FROM "${table}" t WHERE ${where(table, column)}`
    )
    .join(' UNION ALL ');
  async function snapshot() {
    return Object.fromEntries(
      (await sql(snapshotSql, ['%' + key, ids, f.newEmail])).rows.map(row => [
        row.name,
        row.rows,
      ])
    );
  }
  async function transaction(body) {
    await sql('BEGIN');
    try {
      await body();
      await sql('COMMIT');
    } catch (error) {
      await sql('ROLLBACK');
      throw error;
    }
  }
  await transaction(async () => {
    for (const user of Object.values(users)) {
      const created = await sql(
        `INSERT INTO "User" (id,email,password,role,name,"updatedAt")
        SELECT $1,$2,password,$3,$1,$4 FROM "User" WHERE id='kk_local_buyer' AND email='buyer@kiarakraft.invalid' AND role='BUYER'`,
        [user.id, user.email, user.role, stamp]
      );
      assert.equal(created.rowCount, 1);
    }
    for (const [i, person] of [
      'sellerA',
      'sellerB',
      'waiting',
      'refused',
    ].entries()) {
      await sql(
        `INSERT INTO "SellerProfile" (id,"userId",handle,"shopName","displayName",verified,"refusedAt","updatedAt",phone)
        VALUES ($1,$2,$1,$3,$3,$4,$5,$6,$7)`,
        [
          shops[i],
          users[person].id,
          id('studio' + i),
          i < 2,
          i === 3 ? stamp : null,
          stamp,
          id('contact' + i),
        ]
      );
      // Exercise the public predicate even if a legacy listing is still active.
      await sql(
        `INSERT INTO "Product" (id,"sellerId",title,slug,description,"priceToman",stock,"eligibilityStatus",active,"updatedAt","categoryId")
        VALUES ($1,$2,$3,$1,$4,100000,5,'APPROVED',true,$5,(SELECT id FROM "Category" WHERE slug='ceramics'))`,
        [products[i], shops[i], id('title' + i), id('description' + i), stamp]
      );
    }
    await sql(
      `INSERT INTO "Product" (id,"sellerId",title,slug,description,"priceToman","eligibilityStatus","updatedAt")
      VALUES ($1,$2,$3,$1,'Synthetic listing',100000,'REVIEW',$4)`,
      [f.moderation, f.shop, id('awaiting'), stamp]
    );
    await sql(
      `INSERT INTO "ListingImage" (id,"productId",url,alt) VALUES ($1,$2,'/categories/ceramics.webp',$3)`,
      [f.photo, f.product, id('alt')]
    );
    const unknown = { value: null, uncertain: true };
    const draft = {
      titleFa: 'کاسه آبی',
      descriptionFa: 'کاسه آبی '.repeat(30).trim(),
      titleEn: 'Blue bowl',
      descriptionEn: id('draftText'),
      category: 'ceramics',
      attributes: {
        material: unknown,
        technique: unknown,
        region: unknown,
        dimensions: unknown,
        care: unknown,
      },
      tagsFa: [],
      tagsEn: [],
      photoTips: [],
      unsupportedClaims: [],
    };
    await sql(
      `INSERT INTO "PushSubscription" (id,"userId",endpoint,p256dh,auth)
      VALUES ($1,$2,$3,'synthetic','synthetic')`,
      [id('subscription'), users.buyerA.id, f.endpoint]
    );
    await sql(
      `INSERT INTO "ListingDraft" (id,"sellerId","productId",name,description,photos,content,model,"promptVersion")
      VALUES ($1,$2,$3,$4,'Synthetic draft','{}',$5,'synthetic','synthetic')`,
      [f.draft, f.shop, f.product, id('draftText'), draft]
    );
    await sql(
      `INSERT INTO "SellerDocument" (id,"sellerId","publicId",url,mime,bytes)
      VALUES ($1,$2,$3,'','application/pdf',1)`,
      [f.doc, f.shop, id('documentLocation')]
    );
    for (const [user, address, line, phone, product] of [
      [users.buyerA, f.address, f.line, f.phone, f.product],
      [users.buyerB, f.otherAddress, f.otherLine, f.otherPhone, f.otherProduct],
    ]) {
      await sql(
        `INSERT INTO "Address" (id,"userId","fullName",phone,country,province,city,line1,"updatedAt")
        VALUES ($1,$2,'Synthetic recipient',$3,'XX','Synthetic','Synthetic',$1,$4)`,
        [address, user.id, phone, stamp]
      );
      await sql(
        'INSERT INTO "Cart" (id,"userId","updatedAt") VALUES ($1,$1,$2)',
        [user.id, stamp]
      );
      await sql(
        'INSERT INTO "CartItem" (id,"cartId","productId",quantity) VALUES ($1,$2,$3,1)',
        [line, user.id, product]
      );
    }
    await sql(
      'INSERT INTO "WishlistItem" (id,"userId","productId") VALUES ($1,$2,$3)',
      [id('saved'), users.buyerA.id, f.product]
    );
    await sql(
      `INSERT INTO "Order" (id,"userId","addressId",status,"totalToman","updatedAt")
      VALUES ($1,$3,$4,'SHIPPED',100000,$5), ($2,$3,$4,'DELIVERED',200000,$5)`,
      [f.order, f.shared, users.buyerA.id, f.address, stamp]
    );
    await sql(
      `INSERT INTO "OrderItem" (id,"orderId","productId",quantity,"unitPriceToman")
      VALUES ($1,$2,$3,1,100000),($4,$5,$3,1,100000),($6,$5,$7,1,100000)`,
      [
        id('solo'),
        f.order,
        f.product,
        f.item,
        f.shared,
        id('otherItem'),
        f.otherProduct,
      ]
    );
    await sql(
      `INSERT INTO "OrderShipping" (id,"orderId",method,"priceToman",status,"updatedAt")
      VALUES ($1,$2,'STANDARD',0,'SHIPPED',$3)`,
      [f.shipment, f.order, stamp]
    );
    await sql(
      `INSERT INTO "Payment" (id,"orderId",gateway,status,"amountToman","updatedAt")
      VALUES ($1,$2,'OFFLINE','PAID',100000,$3)`,
      [id('payment'), f.order, stamp]
    );
    await sql(
      `INSERT INTO "ReturnRequest" (id,"userId","orderId","orderItemId",reason,"updatedAt")
      VALUES ($1,$2,$3,$4,$5,$6)`,
      [f.request, users.buyerA.id, f.shared, f.item, f.secret, stamp]
    );
    await sql(
      `INSERT INTO "Review" (id,"userId","productId",rating,body,"updatedAt")
      VALUES ($1,$2,$3,4,$4,$5)`,
      [f.review, users.buyerA.id, f.product, f.secret, stamp]
    );
  });
  try {
    await run(f, snapshot);
  } finally {
    await transaction(async () => {
      await sql(
        'DELETE FROM "Event" WHERE "actorId"=ANY($1::text[]) OR "productId"=$2',
        [ids, f.moderation]
      );
      await sql(
        'DELETE FROM "AuditLog" WHERE "userId"=ANY($1::text[]) AND "targetId"=$2',
        [ids, f.moderation]
      );
      for (const [table, column] of scope) {
        if (table === 'User')
          await sql('DELETE FROM "User" WHERE id=ANY($1::text[]) OR email=$2', [
            ids,
            f.newEmail,
          ]);
        else
          await sql(`DELETE FROM "${table}" WHERE ${where(table, column)}`, [
            '%' + key,
          ]);
      }
      await sql(
        `DELETE FROM "RateLimit" WHERE identifier LIKE $1 OR identifier=$2 OR identifier LIKE $3`,
        ['ip:' + ip + ':%', 'ip_attempts:' + ip, 'user:%' + key + ':%']
      );
    });
  }
}
