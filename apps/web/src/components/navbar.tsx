'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Compass, LogOut, Map, Plus } from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { Button } from '@/components/ui/button';

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();

  if (!user) return null;

  const initials = (user.name || user.username || user.email || 'U').slice(0, 1).toUpperCase();

  return (
    <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-teal-100 px-4 sm:px-6 py-3">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
        <Link href="/dashboard" className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl sea-gradient flex items-center justify-center text-white shadow-md shadow-teal-500/20">
            <Compass className="w-5 h-5" />
          </div>
          <div>
            <span className="font-bold text-base tracking-tight text-slate-900 block">
              Route Planner
            </span>
            <span className="text-xs text-slate-500">Custom Routes &amp; Digital Travel Journal</span>
          </div>
        </Link>

        <nav className="flex items-center gap-1.5 bg-teal-50/80 p-1 rounded-xl border border-teal-100">
          <Link
            href="/dashboard"
            className={`text-xs font-semibold px-3.5 py-2 rounded-lg transition ${
              pathname === '/dashboard'
                ? 'sea-gradient text-white shadow-sm'
                : 'text-slate-600 hover:text-teal-800'
            }`}
          >
            Dashboard
          </Link>
          <Link
            href="/trips/new"
            className={`text-xs font-semibold px-3.5 py-2 rounded-lg transition flex items-center gap-1.5 ${
              pathname?.startsWith('/trips')
                ? 'sea-gradient text-white shadow-sm'
                : 'text-slate-600 hover:text-teal-800'
            }`}
          >
            <Map className="w-3.5 h-3.5" />
            Plan a Trip
          </Link>
        </nav>

        <div className="flex items-center gap-2.5">
          <Button size="sm" onClick={() => router.push('/trips/new')}>
            <Plus className="w-3.5 h-3.5" />
            Plan New Trip
          </Button>
          <div className="flex items-center gap-2 bg-white border border-teal-100 rounded-full pl-1.5 pr-3 py-1">
            <div className="w-7 h-7 rounded-full bg-teal-100 text-teal-800 font-bold text-xs flex items-center justify-center">
              {initials}
            </div>
            <span className="text-xs font-medium text-slate-700 hidden sm:inline">
              {user.name || user.username || user.email}
            </span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Log out"
            onClick={async () => {
              await logout();
              router.push('/login');
            }}
          >
            <LogOut className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </header>
  );
}
