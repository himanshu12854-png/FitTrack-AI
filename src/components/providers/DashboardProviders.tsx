'use client';

import { ToastProvider } from '@/components/ui/Toast';
import { MilestoneProvider } from '@/components/ui/MilestoneCelebration';
import UsernamePromptModal from '@/components/ui/UsernamePromptModal';

export default function DashboardProviders({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ToastProvider>
      <MilestoneProvider>
        {children}
        <UsernamePromptModal />
      </MilestoneProvider>
    </ToastProvider>
  );
}
