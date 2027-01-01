import { listQuery, productFilters, readProducts } from '@/lib/seller-read';
import { SellerList } from '../list';
import { ProductRow } from '../product-row';
import { readSellerPage, type SellerPageProps } from '../read-page';

export default async function SellerProductsPage({
  params,
  searchParams,
}: SellerPageProps) {
  const query = listQuery(await searchParams, productFilters);
  const { userId, data } = await readSellerPage(params, '/products', (tx, id) =>
    readProducts(tx, id, query)
  );
  return (
    <SellerList
      userId={userId}
      section="products"
      query={query}
      result={data?.result ?? null}
    >
      {data && data.result.products.length > 0 && (
        <ul role="list" className="divide-y border-y">
          {data.result.products.map(product => (
            <li key={product.id}>
              <ProductRow product={product} verified={data.verified} />
            </li>
          ))}
        </ul>
      )}
    </SellerList>
  );
}
