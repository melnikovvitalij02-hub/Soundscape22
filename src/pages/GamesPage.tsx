import { useState } from 'react';
import { ArrowRight, Gamepad2, HeadphonesIcon } from 'lucide-react';
import GarticPhonePage from '@/pages/GarticPhonePage';

export default function GamesPage() {
  const [open, setOpen] = useState(false);

  if (open) {
    return (
      <div className="space-y-4">
        <button
          onClick={() => setOpen(false)}
          className="flex items-center gap-2 text-sm text-theme-muted transition-colors hover:text-theme-text"
        >
          <ArrowRight className="h-4 w-4 rotate-180" />
          Все игры
        </button>
        <GarticPhonePage />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-theme-text">
          <Gamepad2 className="h-6 w-6 text-theme-primary" />
          Игровой отсек
        </h1>
        <p className="mt-1 text-sm text-theme-muted">Аркада · Gartic Sound</p>
      </div>

      <button
        onClick={() => setOpen(true)}
        className="group relative w-full overflow-hidden rounded-2xl border border-theme-border bg-theme-surface p-5 text-left transition hover:-translate-y-1 hover:border-theme-primary"
      >
        <span className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-theme-primary opacity-20 blur-3xl transition-opacity group-hover:opacity-40" />
        <span className="relative flex items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-theme-primary to-theme-accent text-white shadow-lg shadow-theme-primary/30">
            <HeadphonesIcon className="h-6 w-6" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-bold text-theme-text group-hover:text-theme-primary">Gartic Sound</span>
            <span className="mt-1 block text-xs font-medium leading-snug text-theme-muted">Придумывай биты и описания вместе с другими игроками.</span>
          </span>
          <ArrowRight className="h-5 w-5 shrink-0 text-theme-muted transition group-hover:translate-x-1 group-hover:text-theme-primary" />
        </span>
      </button>
    </div>
  );
}
