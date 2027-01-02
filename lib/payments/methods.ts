// Safe for checkout and public copy. Account settings stay on the server.
export const bankTransfer = {
  id: 'bank_transfer',
  label: 'bankTransfer',
  gateway: 'OFFLINE',
  available: true,
} as const;

export const paymentMethods = [
  bankTransfer,
  { id: 'online', label: 'onlineSoon', gateway: null, available: false },
] as const;

export function availablePaymentMethod(id: unknown) {
  return paymentMethods.find(method => method.id === id && method.available);
}

export type TransferOrder = {
  status: string;
  totalToman: number;
  payment: { gateway: string; status: string; amountToman: number } | null;
};

export function pendingTransfer(order: TransferOrder) {
  const { payment, status, totalToman } = order;
  return (
    status === 'PENDING' &&
    payment?.gateway === bankTransfer.gateway &&
    (payment.status === 'PENDING' || payment.status === 'INITIATED') &&
    totalToman > 0 &&
    payment.amountToman === totalToman
  );
}
