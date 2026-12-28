import { useState, useRef, useEffect } from 'react';
import { useAuth } from '@/context/AuthContext';
import { xpProgress } from '@/lib/supabase';
import { LOCALES, useLocale } from '@/context/LocaleContext';
import { type Page } from '@/components/Sidebar';
import {
  Music,
  Globe,
  ChevronDown,
  LogOut,
  Crown,
  Check,
  Star,
  Gem,
  Plus,
} from 'lucide-react';

export default function Header({
  setPage,
  page,
  onToggleSidebar,
  className = '',
}: {
  setPage: (p: Page) => void;
  page: Page;
  onToggleSidebar?: () => void;
  className?: string;
}) {
  const { profile, signOut } = useAuth();
  const { locale, setLocale, t } = useLocale();
  const [langOpen, setLangOpen] = useState(false);
  const langRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (langRef.current && !langRef.current.contains(e.target as Node)) setLangOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const progress = profile ? xpProgress(profile.xp) : null;
  const currentLocale = LOCALES.find((l) => l.id === locale);

  return (
    <header className={`app-header resonance-header ${className}`}>
      <div className="header-left">
        <button
          className="lg:hidden p-2 text-theme-muted hover:text-theme-text transition-colors"
          onClick={onToggleSidebar}
          aria-label="Menu"
        >
          <Music className="w-5 h-5" />
        </button>
      </div>

      <div className="header-right">
        {/* Language dropdown */}
        <div ref={langRef} className={`dropdown ${langOpen ? 'open' : ''}`}>
          <button
            className="dropdown-trigger lang-trigger"
            onClick={() => setLangOpen(!langOpen)}
          >
            <Globe className="w-4 h-4" />
            <span className="hidden sm:inline">{currentLocale?.nativeName}</span>
            <ChevronDown className={`w-2.5 h-2.5 arrow ${langOpen ? 'rotate-180' : ''} transition-transform`} />
          </button>
          {langOpen && (
            <div className="dropdown-menu">
              {LOCALES.map((l) => (
                <button
                  key={l.id}
                  className={`dropdown-item ${locale === l.id ? 'active' : ''}`}
                  onClick={() => { setLocale(l.id); setLangOpen(false); }}
                >
                  {l.nativeName}
                  {locale === l.id && <Check className="w-3.5 h-3.5 ml-auto" />}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Balance */}
        {profile && (
          <div className="balance-pill balance-pill--donate">
            <Gem className="w-3.5 h-3.5" />
            {profile.donate_coins ?? 0}
            <button
              className="donate-add-btn"
              onClick={() => setPage('shop')}
              title={t('Купить донат-монеты')}
              aria-label={t('Купить донат-монеты')}
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        )}
        {profile && (
          <div className="balance-pill">
            <span className="coin coin-sm" />
            {profile.coins}
          </div>
        )}

        {/* Level widget */}
        {profile && progress && (
          <div className="level-widget">
            <div className="level-header">
              <span className="level-title">
                <Star className="w-3.5 h-3.5" fill="currentColor" />
                LVL {profile.level}
              </span>
              <span className="level-xp">{progress.current}/{progress.needed}</span>
            </div>
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${progress.percent}%` }} />
            </div>
          </div>
        )}

        {/* Profile */}
        {profile && (
          <button
            className="user-profile-btn"
            onClick={() => setPage('profile')}
          >
            <span className="user-name max-w-[120px] truncate">{profile.username}</span>
            {profile.is_premium && <Crown className="w-3 h-3 user-crown" fill="currentColor" />}
          </button>
        )}

        {/* Logout */}
        <button
          className="logout-btn-icon"
          onClick={signOut}
          title={t('Выйти из космоса')}
          aria-label={t('Выйти из космоса')}
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
