import * as jsonInput from '../lib/json-input';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { crc32 } from 'node:zlib';
import sharp from 'sharp';
import {
  turnPhoto,
  turnedSize,
  fitSquare,
  originalPhoto,
  type PhotoAdjustment,
} from '../lib/photo-adjustment';
import * as fields from '../lib/product-fields';
import * as imageInput from '../lib/product-image-input';
import * as deploymentPolicy from '../lib/deployment-policy';
import * as photoId from '../lib/product-image-id';
import type { UploadApiOptions } from 'cloudinary';
import { loadRoute } from './helpers/load-route';

const { ProductImageInputError, readImageMultipart, readProductImage } =
  imageInput;
const url = 'https://uploads.example.invalid/';
const jpegType = 'image/jpeg';
const pngType = 'image/png';
const webpType = 'image/webp';
const image = (bytes: Buffer<ArrayBuffer>, type: string) =>
  new File([bytes], 'synthetic-image', { type });

const inputStatus = (status: number) => (error: unknown) =>
  error instanceof ProductImageInputError && error.status === status;

function multipart(name: string, files: (File | string)[]) {
  const data = new FormData();
  for (const file of files) data.append(name, file);
  return data;
}

function request(body: FormData) {
  return new Request(url, { method: 'POST', body });
}

function animatedPng(png: Buffer<ArrayBuffer>) {
  function chunk(type: string, data: Buffer<ArrayBuffer>) {
    const bytes = Buffer.alloc(data.length + 12);
    bytes.writeUInt32BE(data.length);
    bytes.write(type, 4, 4, 'ascii');
    data.copy(bytes, 8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
    return bytes;
  }
  function frame(sequence: number) {
    const control = Buffer.alloc(26);
    control.writeUInt32BE(sequence);
    png.copy(control, 4, 16, 24); // Width and height from IHDR.
    control.writeUInt16BE(1, 20);
    control.writeUInt16BE(10, 22);
    return chunk('fcTL', control);
  }
  const control = Buffer.alloc(8);
  control.writeUInt32BE(2);
  const idat = png.indexOf('IDAT');
  assert.ok(idat > 33);
  const length = png.readUInt32BE(idat - 4);
  const second = Buffer.alloc(length + 4);
  second.writeUInt32BE(2);
  png.copy(second, 4, idat + 4, idat + 4 + length);
  return Buffer.concat([
    png.subarray(0, idat - 4),
    chunk('acTL', control),
    frame(0),
    png.subarray(idat - 4, idat + 8 + length),
    frame(1),
    chunk('fdAT', second),
    png.subarray(idat + 8 + length),
  ]);
}

async function checkMultipart(jpeg: File) {
  const makeHeaders = (length?: string) =>
    new Headers({
      'content-type': 'multipart/form-data; boundary=test-boundary',
      ...(length ? { 'content-length': length } : {}),
    });
  const signal = new AbortController().signal;
  const noRead = {
    headers: makeHeaders('10000000'),
    signal,
    get body(): Request['body'] {
      throw new Error('Declared oversized request accessed its body');
    },
  };
  await assert.rejects(readImageMultipart(noRead), inputStatus(413));
  await assert.rejects(
    readImageMultipart(
      new Request(url, { method: 'POST', body: 'not multipart' })
    ),
    inputStatus(415)
  );
  await assert.rejects(
    readImageMultipart(
      new Request(url, {
        method: 'POST',
        headers: makeHeaders(),
        body: 'invalid multipart',
      })
    ),
    inputStatus(400)
  );

  let canceled = 0;
  const oversized = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      const chunk = new Uint8Array(1024 * 1024);
      for (let i = 0; i < 6; i++) controller.enqueue(chunk);
    },
    cancel() {
      canceled++;
      return new Promise(() => {});
    },
  });
  await assert.rejects(
    readImageMultipart({ body: oversized, headers: makeHeaders('1'), signal }),
    inputStatus(413)
  );
  assert.equal(canceled, 1);
  assert.equal(oversized.locked, false);

  const deadline = new AbortController();
  const stalled = new ReadableStream<Uint8Array<ArrayBuffer>>({
    cancel() {
      canceled++;
    },
  });
  const pending = readImageMultipart(
    { body: stalled, headers: makeHeaders(), signal },
    deadline.signal
  );
  deadline.abort();
  await assert.rejects(pending, inputStatus(400));
  assert.equal(canceled, 2);
  assert.equal(stalled.locked, false);

  const parsed = await readImageMultipart(request(multipart('file', [jpeg])));
  assert.deepEqual(
    await readProductImage(parsed.get('file')),
    Buffer.from(await jpeg.arrayBuffer())
  );
}

function entryPoints(
  options: {
    staging?: boolean;
    preview?: boolean;
    signedIn?: boolean;
    role?: 'ADMIN' | 'SELLER';
    owned?: boolean;
    failAt?: number;
    rollback?: boolean;
    failEncoding?: boolean;
    failCleanup?: boolean;
    blockedRate?: boolean;
    photoCount?: number;
    committedDuringUpload?: string;
    saved?: string;
  } = {}
) {
  const calls = {
    auth: 0,
    rateLimit: 0,
    persist: 0,
    revalidate: 0,
    sent: [] as { publicId: string; type: string; bytes: Buffer }[],
    errors: [] as string[],
    warnings: [] as string[],
    deleted: [] as string[],
  };
  const role = options.role ?? 'SELLER';
  const session = {
    user: {
      id: role === 'ADMIN' ? 'admin-user-test' : 'seller-user-test',
      email: 'synthetic@example.invalid',
      role,
    },
  };
  const context = { params: Promise.resolve({ id: 'product-test' }) };
  const stored = new Map<string, Buffer>();
  const providerDetail = 'internal-provider-message';
  const env = {
    NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: 'test',
    CLOUDINARY_API_KEY: 'test',
    CLOUDINARY_API_SECRET: 'test',
    KK_DEPLOYMENT_MODE: options.staging ? 'staging' : undefined,
    VERCEL_ENV: options.preview ? 'preview' : undefined,
  };
  const policy = {
    isStagingDeployment: () => deploymentPolicy.isStagingDeployment(env),
    assertProviderAllowed: () =>
      deploymentPolicy.assertProviderAllowed('uploads', env),
  };
  const cloudinary = loadRoute<typeof import('../lib/cloudinary')>(
    'lib/cloudinary.ts',
    {
      './deployment-policy': policy,
      cloudinary: {
        v2: {
          config() {},
          api: {
            async resource(publicId: string, options: { type: string }) {
              assert.equal(options.type, 'upload');
              const bytes = stored.get('upload:' + publicId);
              if (!bytes) throw { error: { http_code: 404 } };
              const { width, height, format } = await sharp(bytes).metadata();
              return {
                public_id: publicId,
                type: 'upload',
                width,
                height,
                format,
                bytes: bytes.length,
                secure_url: 'https://images.example.invalid/upload/' + publicId,
              };
            },
          },
          uploader: {
            upload_stream(
              optionsSent: UploadApiOptions,
              callback: (error: unknown, result?: unknown) => void
            ) {
              const { public_id: publicId, type } = optionsSent;
              assert.ok(
                publicId && (type === 'authenticated' || type === 'upload')
              );
              assert.equal(optionsSent.overwrite, false);
              assert.equal(optionsSent.resource_type, 'image');
              assert.equal(optionsSent.transformation, undefined);
              assert.equal(optionsSent.eager, undefined);
              const sink = new PassThrough();
              sink.on('data', (bytes: Buffer) => {
                calls.sent.push({ publicId, type, bytes });
                if (stored.has(type + ':' + publicId)) {
                  callback(null, { existing: true, public_id: publicId, type });
                  return;
                }
                stored.set(type + ':' + publicId, bytes);
                if (calls.sent.length === options.failAt) {
                  callback(new Error(providerDetail));
                  return;
                }
                void sharp(bytes)
                  .metadata()
                  .then(metadata =>
                    callback(null, {
                      public_id: publicId,
                      type,
                      secure_url: `https://images.example.invalid/${type}/${publicId}`,
                      width: metadata.width,
                      height: metadata.height,
                      format: metadata.format,
                      bytes: bytes.length,
                    })
                  );
              });
              return sink;
            },
            async destroy(publicId: string, { type }: { type: string }) {
              const key = type + ':' + publicId;
              calls.deleted.push(key);
              if (options.failCleanup && type === 'authenticated')
                throw new Error(providerDetail);
              return { result: stored.delete(key) ? 'ok' : 'not found' };
            },
          },
        },
      },
    },
    { env }
  );
  const log = {
    error(event: string) {
      calls.errors.push(event);
    },
    warn(event: string) {
      calls.warnings.push(event);
    },
  };
  const publish = loadRoute<typeof import('../lib/product-image-publish')>(
    'lib/product-image-publish.ts',
    {
      'node:crypto': { randomUUID },
      sharp: options.failEncoding
        ? () => {
            throw new Error(providerDetail);
          }
        : sharp,
      './cloudinary': cloudinary,
      './log': { log },
      './product-image-id': photoId,
      './product-image-input': imageInput,
    }
  );
  const dependencies = {
    '@/lib/json-input': jsonInput,
    '@/lib/log': { log },
    '@/lib/product-image-publish': publish,
    'next/server': {
      NextResponse: {
        json: (data: unknown, options?: { status: number }) =>
          Response.json(data, options),
      },
    },
    'next/cache': {
      revalidateTag() {
        calls.revalidate++;
      },
    },
    '@/lib/deployment-policy': policy,
    '@/lib/jobs/schedule': { scheduleDueJobs() {} },
    '@/lib/auth': {
      async auth() {
        calls.auth++;
        return options.signedIn === false ? null : session;
      },
    },
    '@/lib/csrf': {
      validateCSRF: () => true,
      withCSRF: (handler: unknown) => handler,
    },
    '@/lib/rateLimit': {
      uploadRateLimit: {},
      withRateLimit:
        (_limit: unknown, handler: (...args: unknown[]) => unknown) =>
        (...args: unknown[]) => {
          calls.rateLimit++;
          return options.blockedRate
            ? Response.json({ error: 'Rate limit exceeded' }, { status: 429 })
            : handler(...args);
        },
    },
    '@/lib/product-fields': fields,
    '@/lib/product-image-input': imageInput,
    '@/lib/product-image-order': {},
    '@/lib/product-image-delete': {},
    '@/lib/jobs/product-enqueue': {
      withImageRevision: async (
        db: { $transaction: (fn: unknown) => Promise<unknown> },
        id: string,
        seller: string,
        write: unknown
      ) => {
        assert.equal(id, 'product-test');
        assert.equal(seller, 'seller-test');
        return db.$transaction(write);
      },
    },
    '@/lib/prisma': {
      prisma: {
        async $transaction(operation: (tx: unknown) => Promise<unknown>) {
          const result = await operation(this);
          if (options.rollback) throw new Error('synthetic rollback');
          return result;
        },
        user: {
          findUnique: async () => ({
            id: session.user.id,
            role: 'SELLER',
            sellerProfile: { id: 'seller-test' },
          }),
        },
        product: {
          findUnique: async () => ({
            id: 'product-test',
            sellerId: options.owned === false ? 'other-seller' : 'seller-test',
          }),
          findFirst: async ({ where }: { where: Record<string, string> }) => {
            assert.equal(where.sellerId, 'seller-test');
            assert.equal(where.id, 'product-test');
            return options.owned === false ? null : { title: 'Sample' };
          },
        },
        listingImage: {
          count: async () => options.photoCount ?? 0,
          findMany: async () =>
            options.saved
              ? [{ id: 'prior', url: options.saved }]
              : calls.sent.length && options.committedDuringUpload
                ? [{ id: 'winner', url: options.committedDuringUpload }]
                : [],
          findFirst: async () => null,
          async create({ data }: { data: Record<string, unknown> }) {
            assert.equal(data.productId, 'product-test');
            calls.persist++;
            return { id: 'image-test', ...data };
          },
        },
      },
    },
  };
  const create = loadRoute<{ POST(request: Request): Promise<Response> }>(
    'app/api/upload/image/route.ts',
    dependencies,
    { env }
  );
  const batch = loadRoute<{
    POST(request: Request, routeContext: typeof context): Promise<Response>;
  }>('app/api/seller/products/[id]/images/route.ts', dependencies);
  const { PATCH } = loadRoute<{
    PATCH(request: Request, ctx: unknown): Promise<Response>;
  }>('app/api/seller/products/[id]/images/[imageId]/route.ts', dependencies);
  const edit = loadRoute<{
    updateProductImageAlt(
      imageId: string,
      productId: string,
      alt: string
    ): Promise<{ success: boolean; error?: string }>;
    uploadProductImage(
      data: FormData
    ): Promise<{ success: boolean; error?: string; status?: number }>;
  }>('lib/actions/upload.ts', dependencies);
  const editBody = (file: File | string) => {
    const data = multipart('file', [file]);
    data.append('productId', 'product-test');
    return data;
  };
  return {
    calls,
    stored,
    create: create.POST,
    batch: (request: Request) => batch.POST(request, context),
    edit: edit.uploadProductImage,
    updateAlt: (alt: string) =>
      edit.updateProductImageAlt('image-test', 'product-test', alt),
    patchAlt: (alt: string) =>
      PATCH(
        new Request(url, { method: 'PATCH', body: JSON.stringify({ alt }) }),
        {
          params: Promise.resolve({
            id: 'product-test',
            imageId: 'image-test',
          }),
        }
      ),
    editBody,
  };
}

async function checkEntryPoints(jpeg: File, badJpeg: File) {
  const unreadable = new Request(url, { method: 'POST' });
  for (const field of ['headers', 'body']) {
    Object.defineProperty(unreadable, field, {
      get() {
        throw new Error('Upload denial read upload input');
      },
    });
  }
  for (const mode of [{ staging: true }, { preview: true }]) {
    const entry = entryPoints(mode);
    assert.equal((await entry.create(unreadable)).status, 403);
    assert.equal((await entry.batch(unreadable)).status, 403);
    assert.equal(
      (await entry.edit(null as unknown as FormData)).error,
      'Image uploads are disabled in staging'
    );
    assert.deepEqual(entry.calls, {
      auth: 0,
      rateLimit: 0,
      persist: 0,
      revalidate: 0,
      sent: [],
      errors: [],
      warnings: [],
      deleted: [],
    });
  }

  const blocked = entryPoints({ blockedRate: true });
  assert.equal((await blocked.create(unreadable)).status, 429);
  assert.equal((await blocked.batch(unreadable)).status, 429);
  assert.equal(blocked.calls.rateLimit, 2);
  assert.equal(blocked.calls.auth, 0);
  assert.equal(blocked.calls.sent.length, 0);

  const anonymous = entryPoints({ signedIn: false });
  assert.equal((await anonymous.create(unreadable)).status, 401);
  assert.equal((await anonymous.batch(unreadable)).status, 401);
  assert.equal(
    (await anonymous.edit(null as unknown as FormData)).error,
    'Unauthorized'
  );
  assert.equal(anonymous.calls.sent.length, 0);

  const foreign = entryPoints({ owned: false });
  assert.equal((await foreign.batch(unreadable)).status, 404);
  assert.equal((await foreign.edit(foreign.editBody(jpeg))).success, false);
  assert.equal(foreign.calls.persist, 0);
  assert.equal(foreign.calls.sent.length, 0);

  const switched = entryPoints();
  for (const field of ['file', 'files']) {
    const data = multipart(field, [jpeg]);
    data.append('expectedUserId', 'prior-account');
    const send = field === 'file' ? switched.create : switched.batch;
    assert.equal((await send(request(data))).status, 403);
  }
  assert.equal(switched.calls.sent.length, 0);
  for (const alt of ['<script>bad()</script>', 'See https://example.invalid']) {
    assert.equal((await switched.patchAlt(alt)).status, 400);
    assert.equal((await switched.updateAlt(alt)).error, 'Invalid alt text');
  }
  for (const photoCount of [7, 8, 10]) {
    const full = entryPoints({ photoCount });
    assert.equal(
      (await full.batch(request(multipart('files', [jpeg, jpeg])))).status,
      409
    );
    if (photoCount >= 8)
      assert.equal((await full.edit(full.editBody(jpeg))).status, 409);
    assert.equal(full.calls.persist, 0);
    assert.equal(full.stored.size, 0);
  }
  const eighth = entryPoints({ photoCount: 7 });
  const data = multipart('files', [jpeg]);
  data.append('expectedUserId', 'seller-user-test');
  assert.equal((await eighth.batch(request(data))).status, 200);

  const entry = entryPoints();
  assert.equal(
    (await entry.create(request(multipart('file', [jpeg, jpeg])))).status,
    400
  );
  assert.equal(
    (await entry.create(request(multipart('file', ['text'])))).status,
    400
  );
  assert.equal(
    (await entry.batch(request(multipart('files', [jpeg, badJpeg])))).status,
    415
  );
  assert.equal(
    (await entry.batch(request(multipart('files', Array<File>(6).fill(jpeg)))))
      .status,
    400
  );
  const rejectedEdit = await entry.edit(entry.editBody(badJpeg));
  assert.equal(rejectedEdit.success, false);
  assert.equal(rejectedEdit.status, 415);
  assert.equal(entry.calls.persist, 0);
  assert.equal(entry.calls.sent.length, 0);

  const created = await entry.create(request(multipart('file', [jpeg])));
  assert.equal(created.status, 200);
  const [original, publicCopy] = entry.calls.sent;
  assert.equal(original.type, 'authenticated');
  assert.equal(publicCopy.type, 'upload');
  assert.equal(original.publicId, publicCopy.publicId);
  assert.deepEqual(original.bytes, Buffer.from(await jpeg.arrayBuffer()));
  assert.deepEqual(await created.json(), {
    success: true,
    url: `https://images.example.invalid/upload/${publicCopy.publicId}`,
    publicId: publicCopy.publicId,
    width: 4,
    height: 4,
    format: 'jpeg',
    size: publicCopy.bytes.length,
  });
  const batchResult = await entry.batch(
    request(multipart('files', [jpeg, jpeg]))
  );
  assert.equal(batchResult.status, 200);
  const { images } = await batchResult.json();
  assert.equal(images.length, 2);
  assert.ok(
    images.every((item: { url: string }) => item.url.includes('/upload/'))
  );
  const edited = await entry.edit(entry.editBody(jpeg));
  assert.ok(edited.success);
  assert.equal(entry.calls.persist, 3);
  assert.equal(entry.calls.revalidate, 2);
  assert.equal(entry.calls.sent.length, 8);
  const sellerOwner = createHash('sha256')
    .update('seller-user-test')
    .digest('hex')
    .slice(0, 16);
  for (const { publicId } of entry.calls.sent) {
    assert.match(
      publicId,
      new RegExp(`^kiarakraft/photos/${sellerOwner}/[0-9a-f-]{36}$`)
    );
  }
  assert.equal(entry.stored.size, 8);
  assert.deepEqual(entry.calls.deleted, []);

  const keyed = entryPoints();
  const uploadId = randomUUID();
  for (const [ids, files] of [
    [[''], [jpeg]],
    [['not-a-uuid'], [jpeg]],
    [[uploadId, uploadId], [jpeg]],
    [[uploadId], [jpeg, jpeg]],
  ] as [string[], File[]][]) {
    const data = multipart('files', files);
    for (const id of ids) data.append('uploadId', id);
    assert.equal((await keyed.batch(request(data))).status, 400);
  }
  assert.equal(keyed.calls.sent.length, 0);
  const single = multipart('files', [jpeg]);
  single.append('uploadId', uploadId);
  assert.equal((await keyed.batch(request(single))).status, 200);
  const [originalId, copyId] = keyed.calls.sent.map(item => item.publicId);
  assert.match(
    originalId,
    new RegExp(`^kiarakraft/photos/${sellerOwner}/${uploadId}-[0-9a-f-]{36}$`)
  );
  assert.equal(originalId, copyId);

  // The last slot was taken by the original attempt during this retry.
  const winner = url + originalId + '.jpg';
  const late = entryPoints({ photoCount: 8, committedDuringUpload: winner });
  const repeated = await late.batch(request(single));
  assert.equal(repeated.status, 200);
  assert.deepEqual((await repeated.json()).images, [
    { id: 'winner', url: winner },
  ]);
  assert.equal(late.calls.persist, 0);
  assert.notEqual(late.calls.sent[0].publicId, originalId);
  assert.equal(late.calls.deleted.length, 2);
  assert.equal(late.stored.size, 0);

  const admin = entryPoints({ role: 'ADMIN' });
  const adminResponse = await admin.create(request(multipart('file', [jpeg])));
  assert.equal(adminResponse.status, 200);
  const { publicId: adminId } = await adminResponse.json();
  const adminOwner = createHash('sha256')
    .update('admin-user-test')
    .digest('hex')
    .slice(0, 16);
  assert.match(
    adminId,
    new RegExp(`^kiarakraft/photos/${adminOwner}/[0-9a-f-]{36}$`)
  );
  assert.deepEqual(
    admin.calls.sent.map(upload => upload.publicId),
    [adminId, adminId]
  );

  for (const options of [
    { failEncoding: true },
    { failAt: 1 },
    { failAt: 2 },
  ]) {
    const failed = entryPoints(options);
    const response = await failed.create(request(multipart('file', [jpeg])));
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), {
      error: 'Upload failed. Please try again.',
    });
    assert.equal(failed.stored.size, 0);
    assert.equal(failed.calls.deleted.length, options.failAt ?? 0);
  }
  const partial = entryPoints({ failAt: 4 });
  const failedBatch = await partial.batch(
    request(multipart('files', [jpeg, jpeg]))
  );
  assert.equal(failedBatch.status, 500);
  assert.deepEqual(await failedBatch.json(), { error: 'Upload failed' });
  assert.equal(partial.calls.deleted.length, 4);
  assert.equal(partial.calls.persist, 0);
  assert.equal(partial.stored.size, 0);

  const rolledBack = entryPoints({ rollback: true });
  assert.equal(
    (await rolledBack.batch(request(multipart('files', [jpeg, jpeg])))).status,
    500
  );
  assert.equal(rolledBack.calls.deleted.length, 4);
  assert.equal(rolledBack.stored.size, 0);

  const failedEdit = entryPoints({ rollback: true });
  assert.deepEqual(
    { ...(await failedEdit.edit(failedEdit.editBody(jpeg))) },
    {
      success: false,
      error: 'Upload failed',
    }
  );
  assert.equal(failedEdit.calls.deleted.length, 2);
  assert.equal(failedEdit.stored.size, 0);

  const failedCleanup = entryPoints({ failAt: 2, failCleanup: true });
  const response = await failedCleanup.create(
    request(multipart('file', [jpeg]))
  );
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), {
    error: 'Upload failed. Please try again.',
  });
  assert.equal(failedCleanup.calls.deleted.length, 2);
  assert.equal(failedCleanup.stored.size, 1);
  assert.deepEqual(failedCleanup.calls.errors, [
    'product_image_upload_cleanup_failed',
    'product_image_upload_failed',
  ]);
}

async function checkPublicCopies() {
  const blue = await sharp({
    create: { width: 1500, height: 1500, channels: 3, background: 'blue' },
  })
    .png()
    .toBuffer();
  const withMetadata = await sharp({
    create: { width: 3000, height: 1500, channels: 3, background: 'red' },
  })
    .composite([{ input: blue, left: 1500, top: 0 }])
    .jpeg()
    .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '12/1 30/1 0/1' } })
    .withMetadata({ orientation: 6 })
    .withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/">fixture</x:xmpmeta>')
    .toBuffer();
  const comment = Buffer.from('synthetic JPEG comment');
  const iptc = Buffer.concat([
    Buffer.from('Photoshop 3.0\0' + '8BIM'),
    Buffer.from([4, 4, 0, 0, 0, 0, 0, 9]),
    Buffer.from([0x1c, 2, 5, 0, 4, 116, 101, 115, 116, 0]),
  ]);
  const original = Buffer.concat([
    withMetadata.subarray(0, 2),
    Buffer.from([0xff, 0xfe, 0, comment.length + 2]),
    comment,
    Buffer.from([0xff, 0xed, 0, iptc.length + 2]),
    iptc,
    withMetadata.subarray(2),
  ]);
  const originalMetadata = await sharp(original).metadata();
  assert.equal(originalMetadata.orientation, 6);
  // The EXIF GPS IFD pointer (0x8825), written little-endian.
  assert.ok(originalMetadata.exif?.includes(Buffer.from([0x25, 0x88, 4, 0])));
  assert.ok(originalMetadata.xmp);
  assert.ok(originalMetadata.icc);
  assert.ok(originalMetadata.iptc);

  const entry = entryPoints();
  const response = await entry.create(
    request(multipart('file', [image(original, jpegType)]))
  );
  assert.equal(response.status, 200);
  assert.deepEqual(entry.calls.sent[0].bytes, original);
  const publicBytes = entry.calls.sent[1].bytes;
  const metadata = await sharp(publicBytes).metadata();
  assert.equal(metadata.width, 1200);
  assert.equal(metadata.height, 2400);
  assert.equal(metadata.space, 'srgb');
  for (const field of ['orientation', 'exif', 'icc', 'iptc', 'xmp'] as const)
    assert.equal(metadata[field], undefined);
  assert.equal(publicBytes.includes(comment), false);
  const { data, info } = await sharp(publicBytes)
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.ok(data[0] > 240 && data[2] < 15);
  const bottom = data.length - info.channels;
  assert.ok(data[bottom] < 15 && data[bottom + 2] > 240);

  const fixture = sharp(Buffer.from([255, 0, 0, 0, 255, 0, 0, 127]), {
    raw: { width: 2, height: 1, channels: 4 },
  });
  for (const format of ['png', 'webp'] as const) {
    const small = await fixture.clone().toFormat(format).toBuffer();
    const result = await entry.create(
      request(multipart('file', [image(small, `image/${format}`)]))
    );
    assert.equal(result.status, 200);
    const [originalUpload, publicUpload] = entry.calls.sent.slice(-2);
    assert.deepEqual(originalUpload.bytes, small);
    const copy = sharp(publicUpload.bytes);
    const metadata = await copy.metadata();
    assert.equal(metadata.format, format);
    assert.equal(metadata.width, 2);
    assert.equal(metadata.height, 1);
    assert.equal(metadata.hasAlpha, true);
    const pixels = await copy.raw().toBuffer();
    assert.equal(pixels[3], 0);
    assert.equal(pixels[7], 127);
  }
}

async function checkAdjustments() {
  const dimensions = { width: 1000, height: 800 };
  const square = { left: 40, top: 60, size: 400 };
  const positions = [
    [40, 60],
    [340, 40],
    [560, 340],
    [60, 560],
  ];
  let value: PhotoAdjustment = { ...originalPhoto, crop: square };
  for (const [turns, [left, top]] of positions.entries()) {
    assert.equal(value.turns, turns);
    assert.deepEqual(value.crop, { left, top, size: 400 });
    assert.deepEqual(
      turnedSize(dimensions, turns),
      turns % 2 ? { width: 800, height: 1000 } : dimensions
    );
    const next = turnPhoto(dimensions, value, 1);
    assert.deepEqual(turnPhoto(dimensions, next, -1), value);
    value = next;
  }
  assert.deepEqual(value.crop, square);
  assert.deepEqual(fitSquare(dimensions, { left: 999, top: -1, size: 210 }), {
    left: 600,
    top: 0,
    size: 400,
  });

  const colours = [
    [180, 20, 30],
    [30, 160, 40],
    [40, 50, 150],
    [140, 120, 60],
  ];
  const picture = sharp({
    create: { ...dimensions, channels: 4, background: 'transparent' },
  }).composite(
    colours.map(([r, g, b], i) => ({
      input: {
        create: {
          width: 500,
          height: 400,
          channels: 4 as const,
          background: { r, g, b, alpha: 0.5 },
        },
      },
      left: (i % 2) * 500,
      top: Math.floor(i / 2) * 400,
    }))
  );
  const original = await picture.clone().png().toBuffer();
  const file = image(original, pngType);
  const invalid = entryPoints();
  for (const raw of [
    'bad',
    'null',
    '{}',
    '[]',
    file,
    ...[
      { other: 1 },
      { turns: -1 },
      { turns: 4 },
      { turns: 0.5 },
      { brightness: 60 },
      { brightness: 110 },
      { brightness: 180 },
      { brightness: '100' },
      { crop: {} },
      { crop: { ...square, other: 1 } },
      { crop: { ...square, size: 399 } },
      { crop: { ...square, size: 401.5 } },
      { crop: { ...square, left: -1 } },
      { crop: { ...square, top: 0.5 } },
      { crop: { ...square, top: 401 } },
      { turns: 1, crop: { ...square, left: 401 } },
    ].map(change => JSON.stringify({ ...value, ...change })),
  ]) {
    const body = multipart('file', [file]);
    body.append('adjustment', raw);
    assert.equal((await invalid.create(request(body))).status, 400);
  }
  const multiple = multipart('files', [file, file]);
  multiple.append('adjustment', JSON.stringify(value));
  assert.equal((await invalid.batch(request(multiple))).status, 400);
  multiple.set('files', file);
  multiple.append('adjustment', JSON.stringify(value));
  assert.equal((await invalid.batch(request(multiple))).status, 400);
  assert.equal(invalid.calls.sent.length, 0);
  assert.equal(invalid.calls.persist, 0);

  async function render(adjustment: PhotoAdjustment, bytes = original) {
    const entry = entryPoints();
    const body = multipart('files', [image(bytes, pngType)]);
    body.append('uploadId', randomUUID());
    body.append('adjustment', JSON.stringify(adjustment));
    assert.equal((await entry.batch(request(body))).status, 200);
    assert.equal(entry.calls.persist, 1);
    const [privateImage, displayed] = entry.calls.sent;
    assert.equal(privateImage.type, 'authenticated');
    assert.deepEqual(privateImage.bytes, bytes);
    const copy = sharp(displayed.bytes);
    assert.equal((await copy.metadata()).orientation, undefined);
    const {
      data,
      info: { width, height, channels },
    } = await copy.raw().toBuffer({ resolveWithObject: true });
    assert.equal(channels, 4);
    function pixel(x: number, y: number, colour: number) {
      const offset = (width * y + x) * 4;
      assert.equal(data[offset + 3], 128);
      colours[colour].forEach((channel, i) => {
        const expected = (channel * adjustment.brightness) / 100;
        assert.ok(
          Math.abs(data[offset + i] - expected) <= 2,
          'unexpected colour at ' + x + ', ' + y
        );
      });
    }
    return { width, height, pixel };
  }
  const corners = [
    [0, 1, 2, 3],
    [2, 0, 3, 1],
    [3, 2, 1, 0],
    [1, 3, 0, 2],
  ];
  for (const [turns, order] of corners.entries()) {
    const { width, height, pixel } = await render({ ...originalPhoto, turns });
    assert.deepEqual({ width, height }, turnedSize(dimensions, turns));
    pixel(0, 0, order[0]);
    pixel(width - 1, 0, order[1]);
    pixel(0, height - 1, order[2]);
    pixel(width - 1, height - 1, order[3]);
    const cropped = await render({
      turns,
      brightness: turns % 2 ? 160 : 80,
      crop: { left: width - 400, top: height - 400, size: 400 },
    });
    assert.equal(cropped.width, 400);
    assert.equal(cropped.height, 400);
    cropped.pixel(0, 0, order[3]);
    cropped.pixel(399, 399, order[3]);
  }
  const camera = await picture
    .clone()
    .withMetadata({ orientation: 6 })
    .png()
    .toBuffer();
  assert.equal((await sharp(camera).metadata()).orientation, 6);
  const upright = await render(
    { turns: 3, brightness: 100, crop: { left: 600, top: 0, size: 400 } },
    camera
  );
  upright.pixel(0, 0, 1);
  upright.pixel(399, 399, 1);

  const key = randomUUID();
  const body = multipart('file', [file]);
  body.append('uploadId', key);
  body.append('adjustment', JSON.stringify(value));
  const draft = entryPoints();
  const first = await draft.create(request(body));
  assert.equal(first.status, 200);
  const retry = await draft.create(request(body));
  assert.equal(retry.status, 200);
  assert.deepEqual(await retry.json(), await first.json());
  assert.equal(draft.stored.size, 2);
  assert.deepEqual(draft.calls.deleted, []);
  assert.deepEqual(draft.calls.sent[0].bytes, original);
  assert.equal((await sharp(draft.calls.sent[1].bytes).metadata()).width, 400);
  for (const failAt of [1, 2]) {
    const failed = entryPoints({ failAt });
    assert.equal((await failed.create(request(body))).status, 500);
    assert.equal(failed.stored.size, 0);
  }
  const saved = url + key + '-' + randomUUID() + '.png';
  const edit = entryPoints({ saved });
  body.delete('file');
  body.append('files', file);
  assert.deepEqual(await (await edit.batch(request(body))).json(), {
    success: true,
    images: [{ id: 'prior', url: saved }],
  });
  body.set(
    'adjustment',
    JSON.stringify({ ...value, crop: { ...square, left: 601 } })
  );
  assert.equal((await edit.batch(request(body))).status, 400);
  assert.equal(edit.calls.sent.length, 0);
  assert.equal(edit.calls.persist, 0);
}

async function main() {
  const fixture = sharp({
    create: { width: 4, height: 4, channels: 3, background: '#1b4a34' },
  });
  const jpeg = await fixture.clone().jpeg().toBuffer();
  const png = await fixture.clone().png().toBuffer();
  const webp = await fixture.clone().webp().toBuffer();
  for (const [bytes, mediaType] of [
    [jpeg, jpegType],
    [jpeg, 'image/jpg'],
    [png, pngType],
    [webp, webpType],
  ] as const) {
    assert.deepEqual(await readProductImage(image(bytes, mediaType)), bytes);
  }
  await assert.rejects(
    readProductImage(image(png, jpegType)),
    inputStatus(415)
  );
  await assert.rejects(
    readProductImage(image(png, 'image/gif')),
    inputStatus(415)
  );
  await assert.rejects(
    readProductImage(new File([], 'empty', { type: pngType })),
    inputStatus(400)
  );
  await assert.rejects(
    readProductImage(
      new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large', {
        type: pngType,
      })
    ),
    inputStatus(413)
  );
  const truncated = jpeg.subarray(0, -2);
  assert.equal((await sharp(truncated).metadata()).format, 'jpeg');
  await assert.rejects(
    readProductImage(image(truncated, jpegType)),
    inputStatus(400)
  );

  const oversize = await sharp({
    create: { width: 6000, height: 4001, channels: 3, background: '#000' },
  })
    .png()
    .toBuffer();
  await assert.rejects(
    readProductImage(image(oversize, pngType)),
    inputStatus(400)
  );

  const frames = await sharp(
    Buffer.from([
      255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 255, 0, 0, 255,
      0, 0, 255, 0,
    ]),
    {
      raw: { width: 2, height: 4, pageHeight: 2, channels: 3 },
    }
  )
    .webp({ delay: [100, 100] })
    .toBuffer();
  assert.equal((await sharp(frames).metadata()).pages, 2);
  await assert.rejects(
    readProductImage(image(frames, webpType)),
    inputStatus(400)
  );
  const apng = animatedPng(png);
  assert.equal((await sharp(apng).metadata()).format, 'png');
  await assert.rejects(
    readProductImage(image(apng, pngType)),
    inputStatus(400)
  );

  await checkAdjustments();
  await checkPublicCopies();
  await checkMultipart(image(jpeg, jpegType));
  await checkEntryPoints(image(jpeg, jpegType), image(png, jpegType));
  console.log(
    'Product image bytes, multipart bounds, ownership, and provider boundaries passed'
  );
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
