'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Menu, X, PlusCircle, Activity, Sparkles, LogOut } from 'lucide-react';
import { useSession } from 'next-auth/react';
import { performInstantLogout } from '@/lib/client-logout';
import { formatDate } from '@/lib/utils';

export default function DashboardHeader() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [todayLabel, setTodayLabel] = useState('');
  const pathname = usePathname();
  const router = useRouter();
  const { data: session } = useSession();

  // Formatting a date during the server render can disagree with the user's
  // browser timezone and cause a hydration mismatch that breaks click events.
  useEffect(() => {
    setTodayLabel(formatDate(new Date()));
    router.prefetch('/login?logout=1');
  }, [router]);

  const getPageTitle = () => {
    switch (pathname) {
      case '/dashboard':
        return 'Overview Dashboard';
      case '/dashboard/calories':
        return 'Calorie & Diet Log';
      case '/dashboard/workouts':
        return 'Workout Routine Split';
      case '/dashboard/workout-session':
        return 'Live Workout Session';
      case '/dashboard/progress':
        return 'Performance Analytics';
      case '/dashboard/ai-assistant':
        return 'AI Coach & Plan Builder';
      case '/dashboard/chat':
        return 'Community Chat';
      case '/dashboard/communities':
        return 'Private Communities';
      case '/dashboard/profile':
        return 'Fitness Profile & Targets';
      case '/dashboard/settings':
        return 'Account Settings';
      default:
        return 'Dashboard';
    }
  };

  const navLinks = [
    { name: 'Dashboard', href: '/dashboard' },
    { name: 'Calories', href: '/dashboard/calories' },
    { name: 'Workouts', href: '/dashboard/workouts' },
    { name: 'Active Session', href: '/dashboard/workout-session' },
    { name: 'Progress', href: '/dashboard/progress' },
    { name: 'AI Coach', href: '/dashboard/ai-assistant' },
    { name: 'Community Chat', href: '/dashboard/chat' },
    { name: 'Private Communities', href: '/dashboard/communities' },
    { name: 'Profile', href: '/dashboard/profile' },
    { name: 'Account Settings', href: '/dashboard/settings' },
  ];

  return (
    <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 shrink-0"
          aria-label="Toggle Navigation"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>

        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight leading-tight truncate">
            {getPageTitle()}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5 hidden sm:block truncate" suppressHydrationWarning>
            {todayLabel}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
        <Link
          href="/dashboard/ai-assistant"
          aria-label="Ask AI Coach"
          title="Ask AI Coach"
          className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center gap-1.5 p-2 sm:px-3 sm:py-1.5 rounded-lg bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 transition border border-emerald-200"
        >
          <Sparkles className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-emerald-600 shrink-0" />
          <span className="hidden sm:inline">Ask AI Coach</span>
        </Link>
        <Link
          href="/dashboard/calories"
          aria-label="Log Food"
          title="Log Food"
          className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center gap-1.5 p-2 sm:px-3 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition shadow-xs"
        >
          <PlusCircle className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
          <span className="hidden sm:inline">Log Food</span>
        </Link>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-x-0 top-16 bg-white border-b border-slate-200 shadow-xl p-4 space-y-1 z-50">
          {navLinks.map((link) => (
            <Link
              key={link.name}
              href={link.href}
              onClick={() => setMobileMenuOpen(false)}
              className={`block px-3 py-2 rounded-lg text-sm font-medium ${
                pathname === link.href
                  ? 'bg-emerald-50 text-emerald-700 font-semibold'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {link.name}
            </Link>
          ))}
          <div className="pt-3 mt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                performInstantLogout(router);
              }}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold text-rose-700 hover:bg-rose-50 transition"
            >
              <LogOut className="w-4 h-4" />
              Log out
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
