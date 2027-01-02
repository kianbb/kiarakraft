import { bankTransfer } from './methods';
import { OfflineAdapter } from './adapters/offline';

export function getOfflinePaymentAdapter() {
  const gateway = process.env.PAYMENT_GATEWAY;
  return gateway === undefined || gateway === bankTransfer.gateway
    ? OfflineAdapter
    : null;
}
