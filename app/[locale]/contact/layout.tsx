import { getMessages } from 'next-intl/server';
import {
  SectionMessages,
  type SectionLayoutProps,
} from '@/components/providers/SectionMessages';

export default async function ContactLayout({
  children,
  params,
}: SectionLayoutProps) {
  const { locale } = await params;
  const { contact } = await getMessages({ locale });
  return <SectionMessages messages={{ contact }}>{children}</SectionMessages>;
}
