import { getMessages } from 'next-intl/server';
import {
  SectionMessages,
  type SectionLayoutProps,
} from '@/components/providers/SectionMessages';

export default async function ExploreLayout({
  children,
  params,
}: SectionLayoutProps) {
  const { locale } = await params;
  const { explore, cart } = await getMessages({ locale });
  return (
    <SectionMessages messages={{ explore, cart }}>{children}</SectionMessages>
  );
}
