import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ClientProviders } from '@/src/components/ClientProviders';
import {
  SITE_URL,
  SITE_NAME,
  SITE_DESCRIPTION,
  OG_IMAGE,
} from '@/src/lib/seo';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Account Store One | Digital Accounts & Subscriptions',
    template: '%s | Account Store One',
  },
  description: SITE_DESCRIPTION,
  keywords: [
    'buy premium accounts',
    'Netflix account',
    'Spotify Premium account',
    'IPTV subscription',
    'gaming accounts',
    'Valorant account',
    'GTA V modded account',
    'digital accounts store',
    'escrow protected accounts',
    'Account Store One',
  ],
  authors: [{ name: SITE_NAME, url: SITE_URL }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  applicationName: SITE_NAME,
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    siteName: SITE_NAME,
    title: 'Account Store One | Digital Accounts & Subscriptions',
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    locale: 'en_US',
    images: [
      {
        url: OG_IMAGE,
        width: 1200,
        height: 630,
        alt: 'Account Store One — verified digital accounts and subscriptions from a single seller',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Account Store One | Digital Accounts & Subscriptions',
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
      'max-video-preview': -1,
    },
  },
  category: 'shopping',
  // PWA (ধাপ ৫ঙ): the manifest itself comes from src/app/manifest.ts
  // (Next serves it at /manifest.webmanifest and links it automatically).
  // apple-touch-icon reuses the generated install icon; appleWebApp makes
  // an iOS home-screen launch open in standalone mode like Android's.
  icons: {
    apple: '/icon-192.png',
  },
  appleWebApp: {
    capable: true,
    title: SITE_NAME,
    statusBarStyle: 'default',
  },
};

export const viewport: Viewport = {
  // Storefront primary-700 — matches the manifest theme_color.
  themeColor: '#117345',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&family=Inter:wght@300;400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <ClientProviders>
          {children}
        </ClientProviders>
      </body>
    </html>
  );
}
