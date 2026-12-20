import type { Page } from '@/components/Sidebar';
import { useAuth } from '@/context/AuthContext';
import { useLocale } from '@/context/LocaleContext';
import {
  ArrowRight,
  BarChart3,
  Drum,
  Flame,
  Gamepad2,
  MessageCircle,
  MessagesSquare,
  Mic2,
  Music2,
  Play,
  Radio,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';

const primaryActions: { id: Page; label: string; icon: typeof Music2; desc: string }[] = [
  { id: 'beat', label: 'Создать бит', icon: Drum, desc: 'Секвенсор с 16 дорожками' },
  { id: 'studio-pro', label: 'Studio Pro', icon: SlidersHorizontal, desc: 'Многодорожечная студия' },
  { id: 'trending', label: 'Горящие треки', icon: Flame, desc: 'Самое горячее прямо сейчас' },
  { id: 'feed', label: 'Лента битов', icon: Radio, desc: 'Новые публикации со всей сцены' },
];

const secondaryActions: { id: Page; label: string; icon: typeof Music2 }[] = [
  { id: 'charts', label: 'Чарты', icon: BarChart3 },
  { id: 'games', label: 'Аркады', icon: Gamepad2 },
  { id: 'chat', label: 'Чат', icon: MessageCircle },
  { id: 'messages', label: 'Сообщения', icon: MessagesSquare },
  { id: 'cords', label: 'Аккорды', icon: Mic2 },
  { id: 'coach', label: 'Тренер', icon: Sparkles },
];

export default function HomePage({ setPage }: { setPage: (p: Page) => void }) {
  const { profile } = useAuth();
  const { t } = useLocale();
  const displayName = profile?.username || t('друг');
  const isPremium = profile?.is_premium;

  return (
    <div className="resonance-home">
      <section className="resonance-hero">
        <div className="resonance-hero-glow" aria-hidden="true" />
        <p className="resonance-kicker">
          {t('Добро пожаловать')}, {displayName}
          {isPremium && <span className="resonance-vip">VIP</span>}
        </p>
        <h1 className="resonance-hero-title">Слышно с первого касания</h1>
        <p className="resonance-hero-sub">
          {t('Создавай биты, слушай сцену и оставайся на связи — всё в одном месте.')}
        </p>
        <div className="resonance-hero-actions">
          <button className="resonance-cta" onClick={() => setPage('beat')}>
            {t('Начать создавать')} <ArrowRight size={16} />
          </button>
          <button className="resonance-cta resonance-cta--ghost" onClick={() => setPage('trending')}>
            <Play size={16} /> {t('Слушать сцену')}
          </button>
        </div>
        <div className="resonance-hero-chips">
          {secondaryActions.map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.id} className="resonance-chip" onClick={() => setPage(item.id)}>
                <Icon size={14} />
                <span>{t(item.label)}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="resonance-section">
        <div className="resonance-section-head">
          <h2>{t('Быстрый старт')}</h2>
          <p>{t('Выбери, куда пойти дальше — все инструменты под рукой.')}</p>
        </div>
        <div className="resonance-card-grid">
          {primaryActions.map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.id} className="resonance-card" onClick={() => setPage(item.id)}>
                <span className="resonance-card-icon"><Icon size={20} /></span>
                <span className="resonance-card-title">{t(item.label)}</span>
                <span className="resonance-card-desc">{t(item.desc)}</span>
                <ArrowRight className="resonance-card-arrow" size={16} />
              </button>
            );
          })}
        </div>
      </section>

      <section className="resonance-section">
        <div className="resonance-section-head">
          <h2>{t('Всё для музыки')}</h2>
          <p>{t('Экосистема Soundscape — от идей до сцены.')}</p>
        </div>
        <div className="resonance-pill-grid">
          {secondaryActions.map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.id} className="resonance-pill" onClick={() => setPage(item.id)}>
                <Icon size={16} />
                <span>{t(item.label)}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
