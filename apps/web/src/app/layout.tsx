import type { Metadata } from 'next';
import { AuthProvider } from '@/components/auth-provider';
import { Navbar } from '@/components/navbar';
import './globals.css';

export const metadata: Metadata = {
  title: 'Route Planner — Custom Routes & Digital Travel Journal',
  description:
    'Plan custom travel routes without optimal-route bias, capture GPS audio/video/text journals, and track odometer fuel metrics.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <AuthProvider>
          <Navbar />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
