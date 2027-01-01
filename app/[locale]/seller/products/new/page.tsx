import type { SellerPageProps } from '../../read-page';
import { ProductEditor } from '../product-editor';

export default function NewProductPage({ params }: SellerPageProps) {
  return <ProductEditor params={params} />;
}
