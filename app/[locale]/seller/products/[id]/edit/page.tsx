import { ProductEditor } from '../../product-editor';

export default async function EditProductPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  return <ProductEditor params={params} id={(await params).id} />;
}
