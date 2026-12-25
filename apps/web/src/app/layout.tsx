import type { Metadata } from 'next';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';
import './globals.css';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

const jetbrains = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jetbrains',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'AVARA Management — Smart Building Operations',
  description: 'Premium enterprise building operations and resident governance platform for AVARA Residence.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon-512.png', apple: '/icon-512.png' },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id" className={`${jakarta.variable} ${jetbrains.variable}`}>
      <body className="min-h-screen bg-avara-canvas font-sans text-avara-ink antialiased selection:bg-avara-gold-bg selection:text-avara-navy">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
