'use client';

import { useState, useEffect, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { allowedShippingStatuses, shippingStatuses } from '@/lib/orderStatus';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Truck,
  Package,
  CheckCircle,
  RefreshCw,
  Search,
  Edit,
} from 'lucide-react';

interface ShippingRecord {
  id: string;
  method: string;
  status: string;
  priceToman: number;
  trackingNo: string | null;
  createdAt: string;
  updatedAt: string;
  order: {
    id: string;
    status: string;
    totalToman: number;
    user: {
      email: string;
      name: string | null;
    };
    address: {
      fullName: string;
      city: string;
      province: string;
    };
    items: Array<{
      quantity: number;
      product: {
        title: string;
      };
    }>;
  };
}

interface ShippingResponse {
  shippingRecords: ShippingRecord[];
  pagination: {
    page: number;
    limit: number;
    totalCount: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}

export default function AdminShippingPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useTranslations('admin');

  const [shippingData, setShippingData] = useState<ShippingResponse | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState(
    () => searchParams.get('order') ?? ''
  );
  const [statusFilter, setStatusFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [editingShipping, setEditingShipping] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    expectedUpdatedAt: '',
    status: '',
    trackingNo: '',
    notes: '',
  });

  const fetchShippingRecords = useCallback(
    (signal?: AbortSignal) => {
      const params = new URLSearchParams({
        page: currentPage.toString(),
        limit: '20',
      });

      if (statusFilter !== 'all') params.append('status', statusFilter);
      if (methodFilter !== 'all') params.append('method', methodFilter);
      if (searchTerm) params.append('search', searchTerm);

      return fetch(`/api/admin/shipping?${params}`, { signal })
        .then(async response => {
          if (signal?.aborted) return;
          if (response.ok) {
            const data = await response.json();
            if (signal?.aborted) return;
            setShippingData(data);
          }
        })
        .catch(error => {
          if (signal?.aborted) return;
          console.error('Error fetching shipping records:', error);
        })
        .finally(() => {
          if (!signal?.aborted) setLoading(false);
        });
    },
    [currentPage, statusFilter, methodFilter, searchTerm]
  );

  useEffect(() => {
    if (status === 'loading') return;
    if (status === 'unauthenticated') {
      router.push('/auth/login');
      return;
    }
    if (session?.user?.role !== 'ADMIN') {
      router.push('/');
      return;
    }
    const controller = new AbortController();
    void fetchShippingRecords(controller.signal);
    return () => controller.abort();
  }, [
    session,
    status,
    router,
    currentPage,
    statusFilter,
    methodFilter,
    fetchShippingRecords,
  ]);

  const handleSearch = () => {
    setCurrentPage(1);
    fetchShippingRecords();
  };

  const handleEditShipping = (shipping: ShippingRecord) => {
    setEditingShipping(shipping.id);
    setEditForm({
      expectedUpdatedAt: shipping.updatedAt,
      status: shipping.status,
      trackingNo: shipping.trackingNo || '',
      notes: '',
    });
  };

  const handleSaveShipping = async () => {
    if (!editingShipping) return;

    try {
      const response = await fetch(`/api/admin/shipping/${editingShipping}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm),
      });

      if (response.ok) {
        setEditingShipping(null);
        fetchShippingRecords();
      } else if (response.status === 409) {
        setEditingShipping(null);
        await fetchShippingRecords();
        alert(t('shippingUpdateConflict'));
      } else {
        alert(t('updateFailed'));
      }
    } catch (error) {
      console.error('Error updating shipping:', error);
      alert(t('updateFailed'));
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'PROCESSING':
        return (
          <Badge className="bg-yellow-100 text-yellow-800">
            {t('shippingStatus.PROCESSING')}
          </Badge>
        );
      case 'SHIPPED':
        return (
          <Badge className="bg-blue-100 text-blue-800">
            {t('shippingStatus.SHIPPED')}
          </Badge>
        );
      case 'DELIVERED':
        return (
          <Badge className="bg-green-100 text-green-800">
            {t('shippingStatus.DELIVERED')}
          </Badge>
        );
      case 'RETURNED':
        return (
          <Badge className="bg-red-100 text-red-800">
            {t('shippingStatus.RETURNED')}
          </Badge>
        );
      default:
        return <Badge className="bg-gray-100 text-gray-800">{status}</Badge>;
    }
  };

  const getMethodIcon = (method: string) => {
    switch (method) {
      case 'STANDARD':
        return <Package className="h-4 w-4" />;
      case 'EXPRESS':
        return <Truck className="h-4 w-4" />;
      case 'PICKUP':
        return <CheckCircle className="h-4 w-4" />;
      default:
        return <Package className="h-4 w-4" />;
    }
  };

  if (status === 'loading' || loading) {
    return (
      <div className="min-h-screen py-8">
        <div className="container mx-auto px-4">
          <div className="animate-pulse space-y-8">
            <div className="bg-gray-200 h-8 rounded"></div>
            <div className="space-y-4">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="bg-gray-200 h-32 rounded"></div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!session || session.user.role !== 'ADMIN') {
    return null;
  }

  return (
    <div className="min-h-screen py-8">
      <div className="container mx-auto px-4">
        <h1 className="text-3xl font-bold mb-8">{t('shippingManagement')}</h1>

        {/* Filters */}
        <div className="mb-6 rounded-lg border bg-white p-4 sm:p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <Label htmlFor="search">{t('search')}</Label>
              <div className="flex gap-2">
                <Input
                  id="search"
                  placeholder={t('searchPlaceholder')}
                  value={searchTerm}
                  className="min-w-0"
                  onChange={e => setSearchTerm(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleSearch()}
                />
                <Button
                  variant="outline"
                  className="shrink-0"
                  onClick={handleSearch}
                >
                  <Search className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div>
              <Label htmlFor="status">{t('status')}</Label>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger>
                  <SelectValue placeholder={t('allStatuses')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('allStatuses')}</SelectItem>
                  {shippingStatuses.map(status => (
                    <SelectItem key={status} value={status}>
                      {t(`shippingStatus.${status}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="method">{t('shippingMethod')}</Label>
              <Select value={methodFilter} onValueChange={setMethodFilter}>
                <SelectTrigger>
                  <SelectValue placeholder={t('allMethods')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('allMethods')}</SelectItem>
                  <SelectItem value="STANDARD">Standard</SelectItem>
                  <SelectItem value="EXPRESS">Express</SelectItem>
                  <SelectItem value="PICKUP">Pickup</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-end">
              <Button onClick={() => fetchShippingRecords()} className="w-full">
                <RefreshCw className="h-4 w-4 mr-2" />
                {t('refresh')}
              </Button>
            </div>
          </div>
        </div>

        {/* Shipping Records */}
        <div className="space-y-4">
          {shippingData?.shippingRecords.map(shipping => (
            <div
              key={shipping.id}
              className="rounded-lg border bg-white p-4 sm:p-6"
            >
              <div className="grid grid-cols-1 items-start gap-4 wrap-anywhere lg:grid-cols-12">
                {/* Order Info */}
                <div className="min-w-0 lg:col-span-3">
                  <div className="font-semibold text-sm text-gray-600">
                    {t('orderId')} <bdi>{shipping.order.id.slice(-8)}</bdi>
                  </div>
                  <div className="font-medium">
                    {shipping.order.address.fullName}
                  </div>
                  <div className="text-sm text-gray-600">
                    {shipping.order.address.city},{' '}
                    {shipping.order.address.province}
                  </div>
                  <div className="text-sm text-gray-600">
                    <bdi>{shipping.order.user.email}</bdi>
                  </div>
                </div>

                {/* Items */}
                <div className="min-w-0 lg:col-span-3">
                  <div className="text-sm">
                    {shipping.order.items.map((item, idx) => (
                      <div key={idx}>
                        {item.quantity}x {item.product.title}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Shipping Info */}
                <div className="min-w-0 lg:col-span-2">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    {getMethodIcon(shipping.method)}
                    <span className="text-sm font-medium">
                      {shipping.method}
                    </span>
                  </div>
                  {getStatusBadge(shipping.status)}
                  {shipping.trackingNo && (
                    <div className="text-xs font-mono mt-1">
                      <bdi>{shipping.trackingNo}</bdi>
                    </div>
                  )}
                </div>

                {/* Dates */}
                <div className="lg:col-span-2">
                  <div className="text-xs text-gray-600">
                    Created: {new Date(shipping.createdAt).toLocaleDateString()}
                  </div>
                  <div className="text-xs text-gray-600">
                    Updated: {new Date(shipping.updatedAt).toLocaleDateString()}
                  </div>
                </div>

                {/* Actions */}
                <div className="lg:col-span-2">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={t('editShipment')}
                      onClick={() => handleEditShipping(shipping)}
                    >
                      <Edit className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </div>

              {/* Edit Form */}
              {editingShipping === shipping.id && (
                <div className="mt-4 p-4 bg-gray-50 rounded-lg">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <Label htmlFor="edit-status">{t('status')}</Label>
                      <Select
                        value={editForm.status}
                        onValueChange={value =>
                          setEditForm({ ...editForm, status: value })
                        }
                      >
                        <SelectTrigger id="edit-status">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {allowedShippingStatuses(
                            shipping.order.status,
                            shipping.status
                          ).map(status => (
                            <SelectItem key={status} value={status}>
                              {t(`shippingStatus.${status}`)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label htmlFor="edit-tracking">
                        {t('trackingNumber')}
                      </Label>
                      <Input
                        id="edit-tracking"
                        value={editForm.trackingNo}
                        onChange={e =>
                          setEditForm({
                            ...editForm,
                            trackingNo: e.target.value,
                          })
                        }
                        placeholder={t('trackingPlaceholder')}
                      />
                    </div>

                    <div>
                      <Label htmlFor="edit-notes">{t('notes')}</Label>
                      <Input
                        id="edit-notes"
                        value={editForm.notes}
                        onChange={e =>
                          setEditForm({ ...editForm, notes: e.target.value })
                        }
                        placeholder={t('notesPlaceholder')}
                      />
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      disabled={
                        !allowedShippingStatuses(
                          shipping.order.status,
                          shipping.status
                        ).some(status => status === editForm.status)
                      }
                      onClick={handleSaveShipping}
                    >
                      {t('save')}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => setEditingShipping(null)}
                    >
                      {t('cancel')}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Pagination */}
        {shippingData && shippingData.pagination.totalPages > 1 && (
          <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
            <Button
              variant="outline"
              disabled={!shippingData.pagination.hasPrev}
              onClick={() => setCurrentPage(currentPage - 1)}
            >
              {t('previous')}
            </Button>

            <span className="px-2 text-center">
              {t('pageInfo', {
                current: currentPage,
                total: shippingData.pagination.totalPages,
              })}
            </span>

            <Button
              variant="outline"
              disabled={!shippingData.pagination.hasNext}
              onClick={() => setCurrentPage(currentPage + 1)}
            >
              {t('next')}
            </Button>
          </div>
        )}

        {shippingData && shippingData.shippingRecords.length === 0 && (
          <div className="text-center py-12">
            <Package className="h-16 w-16 mx-auto mb-4 text-gray-400" />
            <h3 className="text-lg font-medium text-gray-900">
              {t('noShippingRecords')}
            </h3>
            <p className="text-gray-600">{t('noShippingRecordsDesc')}</p>
          </div>
        )}
      </div>
    </div>
  );
}
