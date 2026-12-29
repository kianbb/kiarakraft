// Helper to handle payment preflight failure: cancel order and restore cart from order items
// Kept small and dependency-light for easy testing.

export type OrderItemSnapshot = {
  productId: string;
  quantity: number;
  snapshotTitle?: string | null;
  snapshotImageUrl?: string | null;
};

export type MinimalTx = {
  $queryRaw<T>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
  order: {
    updateMany(args: {
      where: { id: string; userId: string; status: 'PENDING'; payment: null };
      data: { status: 'CANCELED' };
    }): Promise<{ count: number }>;
  };
  cart: {
    upsert(args: {
      where: { userId: string };
      create: { userId: string };
      update: Record<string, never>;
    }): Promise<{ id: string }>;
  };
  cartItem: {
    upsert(args: {
      where: { cartId_productId: { cartId: string; productId: string } };
      update: { quantity: number };
      create: OrderItemSnapshot & { cartId: string };
    }): Promise<unknown>;
  };
};

// Both writers lock first, then check for a payment in a separate statement.
// A single UPDATE with a relation filter can use a pre-lock MVCC snapshot.
export async function lockPendingOrder(
  tx: Pick<MinimalTx, '$queryRaw'>,
  userId: string,
  orderId: string
) {
  const [order] = await tx.$queryRaw<{ totalToman: number }[]>`
    SELECT "totalToman" FROM "Order"
    WHERE id = ${orderId} AND "userId" = ${userId} AND status = 'PENDING'
    FOR UPDATE
  `;
  return order;
}

export async function cancelOrderAndRestoreCart(
  tx: MinimalTx,
  userId: string,
  orderId: string,
  items: OrderItemSnapshot[]
): Promise<{ orderCanceled: boolean; cartRestored: boolean }> {
  if (!(await lockPendingOrder(tx, userId, orderId))) {
    return { orderCanceled: false, cartRestored: false };
  }
  // A checkout retry after a gallery change cannot cancel a transfer that
  // has already been initiated and is awaiting operator confirmation.
  const canceled = await tx.order.updateMany({
    where: { id: orderId, userId, status: 'PENDING', payment: null },
    data: { status: 'CANCELED' },
  });
  if (canceled.count !== 1) {
    return { orderCanceled: false, cartRestored: false };
  }

  const cart = await tx.cart.upsert({
    where: { userId },
    create: { userId },
    update: {} as Record<string, never>,
  });

  for (const it of items) {
    await tx.cartItem.upsert({
      where: { cartId_productId: { cartId: cart.id, productId: it.productId } },
      update: { quantity: it.quantity },
      create: {
        cartId: cart.id,
        productId: it.productId,
        quantity: it.quantity,
        snapshotTitle: it.snapshotTitle,
        snapshotImageUrl: it.snapshotImageUrl,
      },
    });
  }

  return { orderCanceled: true, cartRestored: true };
}
