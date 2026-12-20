import type { Page } from '@/components/Sidebar';
import { useAuth } from '@/context/AuthContext';
import { useLocale } from '@/context/LocaleContext';
import {
  ArrowRight,
  Brain,
  Crown,
  Drum,
  Gamepad2,
  Headphones,
  Mic,
  Music2,
  Sparkles,
  TrendingUp,
} from 'lucide-react';

const stars = [
  { left: '8%', top: '18%', size: 2, delay: '0s' },
  { left: '17%', top: '32%', size: 3, delay: '1s' },
  { left: '28%', top: '14%', size: 2, delay: '2.5s' },
  { left: '41%', top: '27%', size: 2, delay: '.8s' },
  { left: '55%', top: '11%', size: 3, delay: '1.8s' },
  { left: '68%', top: '24%', size: 2, delay: '3s' },
  { left: '82%', top: '17%', size: 2, delay: '1.2s' },
  { left: '91%', top: '38%', size: 3, delay: '2.1s' },
  { left: '12%', top: '54%', size: 2, delay: '1.5s' },
  { left: '33%', top: '62%', size: 2, delay: '3.3s' },
  { left: '74%', top: '58%', size: 2, delay: '.4s' },
];

const quickLinks: { id: Page; label: string; icon: typeof Music2; desc: string }[] = [
  { id: 'beat', label: 'Создать бит', icon: Drum, desc: 'Секвенсор ритмов' },
  { id: 'coach', label: 'Тренер', icon: Brain, desc: 'Анализ твоих битов' },
  { id: 'studio', label: 'Открыть студию аккордов', icon: Mic, desc: 'Подбор аккордов и идей' },
  { id: 'trending', label: 'Горящие треки', icon: TrendingUp, desc: 'Что слушают сейчас' },
];

export default function HomePage({ setPage }: { setPage: (p: Page) => void }) {
  const { profile } = useAuth();
  const { t } = useLocale();
  const displayName = profile?.username || t('исследователь');
  const isPremium = profile?.is_premium;

  return (
    <div className="initial-home">
      <section className="initial-home-hero">
        <div className="initial-home-stars" aria-hidden="true">
          {stars.map((star, index) => (
            <span key={index} style={{ left: star.left, top: star.top, width: star.size, height: star.size, animationDelay: star.delay }} />
          ))}
        </div>
        <div className="initial-home-aurora initial-home-aurora-one" aria-hidden="true" />
        <div className="initial-home-aurora initial-home-aurora-two" aria-hidden="true" />
        <div className="initial-home-orbit initial-home-orbit-one" aria-hidden="true" />
        <div className="initial-home-orbit initial-home-orbit-two" aria-hidden="true" />
        <div className="initial-home-orbit initial-home-orbit-three" aria-hidden="true" />
        <div className="initial-home-vinyl" aria-hidden="true">
          <div className="initial-home-vinyl-label" />
        </div>
        <div className="initial-home-eq" aria-hidden="true">
          <span /><span /><span /><span /><span />
        </div>

        <div className="initial-home-hero-content">
          <div className="initial-home-kicker">
            <span />
            <span>{t('Добро пожаловать')}, {displayName}</span>
            {isPremium && <span className="initial-home-vip"><Crown size={11} /> VIP</span>}
          </div>
          <h1>Музыка,<br />которая <em>живёт</em><br />внутри тебя.</h1>
          <p>Твоя личная вселенная звука. Создавай, находи и слушай музыку, которая превращает обычный день в путешествие.</p>
          <div className="initial-home-actions">
            <button className="initial-home-primary" onClick={() => setPage('beat')}>Начать создавать <ArrowRight size={16} /></button>
            <button className="initial-home-text-button" onClick={() => setPage('trending')}>Исследовать музыку <TrendingUp size={15} /></button>
          </div>
          <div className="initial-home-stats">
            <div><strong>{profile?.level ?? 1}</strong><span>Уровень</span></div>
            <i />
            <div><strong>{profile?.xp ?? 0}</strong><span>XP</span></div>
            <i />
            <div><strong>{profile?.coins ?? 0}</strong><span>Монеты</span></div>
          </div>
        </div>
        <div className="initial-home-vertical-label">SOUNDSCAPE PRO</div>
        <div className="initial-home-scroll-cue"><span>SCROLL TO EXPLORE</span><ArrowRight size={14} /></div>
      </section>

      <section className="initial-home-intro">
        <div>
          <span className="initial-home-section-label">01 / THE SOUND UNIVERSE</span>
          <h2>Твоя музыка.<br /><em>Твои правила.</em></h2>
        </div>
        <div className="initial-home-intro-copy">
          <p>Soundscape Pro собирает всё, что нужно для музыкального путешествия, в одном пространстве — от первого ритма до любимого трека.</p>
          <div className="initial-home-features">
            <span><Headphones size={18} /> HD звук</span>
            <span><Sparkles size={18} /> Аккорды</span>
            <span><TrendingUp size={18} /> Геймификация</span>
          </div>
          <button className="initial-home-outline" onClick={() => setPage('studio')}>Открыть студию <ArrowRight size={15} /></button>
        </div>
      </section>

      <section className="initial-home-tools">
        <div className="initial-home-tools-heading">
          <div><span className="initial-home-section-label">02 / YOUR FREQUENCY</span><h2>Настройся на<br /><em>свою частоту.</em></h2></div>
          <Headphones className="initial-home-headphones" size={52} strokeWidth={1} />
        </div>
        <div className="initial-home-tool-grid">
          {quickLinks.map((link, index) => {
            const Icon = link.icon;
            return (
              <button className="initial-home-tool-card" key={link.id} onClick={() => setPage(link.id)}>
                <span className="initial-home-tool-number">0{index + 1}</span>
                <span className="initial-home-tool-icon"><Icon size={21} /></span>
                <strong>{t(link.label as Parameters<typeof t>[0])}</strong>
                <small>{t(link.desc as Parameters<typeof t>[0])}</small>
                <ArrowRight className="initial-home-tool-arrow" size={17} />
              </button>
            );
          })}
        </div>
      </section>

      <section className="initial-home-bottom">
        <Music2 size={22} />
        <div><span className="initial-home-section-label">03 / KEEP EXPLORING</span><h2>Слышно с первого касания.</h2></div>
        <button className="initial-home-primary" onClick={() => setPage('games')}>Зайти в аркады <Gamepad2 size={16} /></button>
      </section>
    </div>
  );
}
