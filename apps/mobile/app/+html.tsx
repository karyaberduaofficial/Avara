import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="id">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover"
        />
        <title>AVARA Living — Smart Residential Mobile App</title>
        <meta
          name="description"
          content="Aplikasi penghuni AVARA Residence — Smart Door Access QR, Room Control IoT, Paket, Tamu, Fasilitas & CCTV."
        />
        <meta name="theme-color" content="#0F1E36" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="AVARA Living" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <ScrollViewStyleReset />
        <style
          dangerouslySetInnerHTML={{
            __html: `
              html, body { background-color: #EFECE6; height: 100%; margin: 0; padding: 0; }
              #root {
                min-height: 100%;
                width: 100%;
                max-width: 480px;
                margin: 0 auto;
                background-color: #FAF8F5;
                box-shadow: 0 24px 60px rgba(9, 19, 37, 0.16);
                display: flex;
              }
              @media (max-width: 520px) {
                html, body { background-color: #FAF8F5; }
                #root { max-width: 100%; box-shadow: none; }
              }
            `,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
