import { Suspense } from 'react';
import AdminDashboard from './components/AdminDashboard';

export default function Home() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-zinc-50 text-sm text-zinc-500 dark:bg-zinc-950 dark:text-zinc-400">
          Loading Astro Video Studio...
        </div>
      }
    >
      <AdminDashboard />
    </Suspense>
  );
}
