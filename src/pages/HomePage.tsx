import { useEffect, useMemo, useState } from 'react';
import type { Page } from '@/components/Sidebar';
import { useAuth } from '@/context/AuthContext';
import { useLocale } from '@/context/LocaleContext';
import { usePlayer } from '@/context/PlayerContext';
import { supabase } from '@/lib/supabase';
import BeatPreviewButton from '@/components/BeatPreviewButton';
import {
  BarChart3,
  ChevronDown,
  Flame,
  Heart,
  MessageCircle,
  Mic2,
  Music2,
  Pause,
  Play,
  Plus,
  Radio,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  SkipForward,
} from 'lucide-react';

type HomeBeat = {
  id: string;
  user_id: string;
  title: string;
  genre: string;
  bpm: number;
  audio_url: string | null;
  cover_url: string | null;
  play_count: number;
  created_at: string;
  description: string | null;
  data: unknown;
  creator?: { username: string; avatar_url: string | null };
};

type NetworkStats = {
  beats: number;
  comments: number;
  creators: number;
};

const FALLBACK_COVER = '/cover-igotu.webp';

function timeAgo(value: string): string {
  const minutes = Math.max(1, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  return `${Math.floor(hours / 24)} дн назад`;
}

function initials(name: string): string {
  return name.trim().slice(0, 2).toUpperCase() || 'SS';
}

export default function HomePage({ setPage }: { setPage: (p: Page) => void }) {
  const { profile } = useAuth();
  const { t } = useLocale();
  const { currentTrack, isPlaying, progress, duration, volume, play, toggle, seek, setVolume, next } = usePlayer();
  const [beats, setBeats] = useState<HomeBeat[]>([]);
  const [stats, setStats] = useState<NetworkStats>({ beats: 0, comments: 0, creators: 0 });
  const [selectedGenre, setSelectedGenre] = useState('Все темы');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'fresh' | 'plays'>('fresh');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadHome = async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from('beats')
        .select('id, user_id, title, genre, bpm, audio_url, cover_url, play_count, created_at, description, data')
        .eq('is_public', true)
        .order('created_at', { ascending: false })
        .range(0, 7);

      if (!active) return;
      if (error) {
        setLoadError(true);
        setLoading(false);
        return;
      }

      const fetched = (data || []) as HomeBeat[];
      const userIds = [...new Set(fetched.map((beat) => beat.user_id))];
      const [{ data: creators }, beatsCount, commentsCount, creatorsCount] = await Promise.all([
        userIds.length > 0
          ? supabase.from('profiles').select('id, username, avatar_url').in('id', userIds)
          : Promise.resolve({ data: [] }),
        supabase.from('beats').select('id', { count: 'exact', head: true }).eq('is_public', true),
        supabase.from('beat_comments').select('id', { count: 'exact', head: true }),
        supabase.from('profiles').select('id', { count: 'exact', head: true }),
      ]);
      const creatorMap = new Map((creators || []).map((creator) => [creator.id, creator]));

      setBeats(fetched.map((beat) => ({ ...beat, creator: creatorMap.get(beat.user_id) })));
      setStats({
        beats: beatsCount.count ?? fetched.length,
        comments: commentsCount.count ?? 0,
        creators: creatorsCount.count ?? userIds.length,
      });
      setLoading(false);
    };
    void loadHome();
    return () => { active = false; };
  }, []);

  const genres = useMemo(() => {
    const unique = [...new Set(beats.map((beat) => beat.genre).filter(Boolean))];
    return ['Все темы', ...unique.slice(0, 7)];
  }, [beats]);

  const filteredBeats = useMemo(() => {
    const query = search.trim().toLowerCase();
    return beats
      .filter((beat) => selectedGenre === 'Все темы' || beat.genre === selectedGenre)
      .filter((beat) => !query || beat.title.toLowerCase().includes(query) || (beat.creator?.username || '').toLowerCase().includes(query))
      .sort((a, b) => sort === 'fresh' ? new Date(b.created_at).getTime() - new Date(a.created_at).getTime() : b.play_count - a.play_count);
  }, [beats, search, selectedGenre, sort]);

  const playAudio = (beat: HomeBeat) => {
    if (!beat.audio_url) return;
    if (currentTrack?.id === beat.id) {
      toggle();
      return;
    }
    play({
      id: beat.id,
      title: beat.title,
      artist: beat.creator?.username || 'Soundscape',
      cover: beat.cover_url || FALLBACK_COVER,
      url: beat.audio_url,
    });
  };

  const startScene = () => {
    const firstAudioBeat = filteredBeats.find((beat) => beat.audio_url);
    if (firstAudioBeat) playAudio(firstAudioBeat);
    else setPage('feed');
  };

  const seekFromDeck = (clientX: number, currentTarget: HTMLDivElement) => {
    if (duration <= 0) return;
    const rect = currentTarget.getBoundingClientRect();
    seek(Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * duration);
  };

  return (
    <div className="resonance-feed-page">
      <div className="resonance-feed-main">
        <section className="resonance-feed-heading">
          <div>
            <p className="resonance-eyebrow">ЛЕНТА · СООБЩЕСТВО</p>
            <h1>Что звучит сегодня</h1>
            <p className="resonance-feed-lead">Реальные публикации участников Soundscape — слушай, отмечай и собирай свою сцену.</p>
          </div>
          <div className="resonance-feed-tools">
            <label className="resonance-search">
              <Search size={15} />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Поиск по людям и трекам" />
            </label>
            <button className="resonance-sort" onClick={() => setSort(sort === 'fresh' ? 'plays' : 'fresh')}>
              {sort === 'fresh' ? 'Свежее' : 'Популярное'} <ChevronDown size={14} />
            </button>
          </div>
        </section>

        <div className="resonance-avatar-row" aria-label="Быстрые действия">
          <button className="resonance-avatar-action" onClick={() => setPage('beat')}><Plus size={20} /><small>Твоя</small></button>
          <button className="resonance-avatar-chip" onClick={() => setPage('trending')}><Flame size={20} /><small>Горячее</small></button>
          <button className="resonance-avatar-chip" onClick={() => setPage('feed')}><Radio size={20} /><small>Новые</small></button>
          <button className="resonance-avatar-chip" onClick={() => setPage('charts')}><BarChart3 size={20} /><small>Чарты</small></button>
          <button className="resonance-avatar-chip" onClick={() => setPage('studio-pro')}><SlidersHorizontal size={20} /><small>Микшер</small></button>
          <button className="resonance-avatar-chip" onClick={() => setPage('chat')}><MessageCircle size={20} /><small>Чат</small></button>
        </div>

        <section className="resonance-compose-card">
          <div className="resonance-compose-avatar">{initials(profile?.username || 'Т')}</div>
          <div className="resonance-compose-content">
            <div className="resonance-compose-label"><span /> НОВАЯ ЗАПИСЬ <b>STANDARD</b></div>
            <button className="resonance-compose-input" onClick={() => setPage('beat')}>Расскажи, что собрал сегодня...</button>
            <div className="resonance-compose-actions">
              <button onClick={() => setPage('beat')}><Mic2 size={14} /> Прикрепить луп</button>
              <span>0/400</span>
              <button className="resonance-publish-button" onClick={() => setPage('beat')}><Send size={13} /> Выложить</button>
            </div>
          </div>
        </section>

        <div className="resonance-tag-row">
          {genres.map((genre) => (
            <button key={genre} className={selectedGenre === genre ? 'is-selected' : ''} onClick={() => setSelectedGenre(genre)}>
              {genre === 'Все темы' ? genre : `#${genre}`}
            </button>
          ))}
        </div>

        <section className="resonance-post-list">
          {loading && <div className="resonance-empty">Загружаем свежие публикации...</div>}
          {!loading && loadError && <div className="resonance-empty resonance-empty--error">Не удалось загрузить ленту. Попробуйте обновить страницу.</div>}
          {!loading && !loadError && filteredBeats.length === 0 && <div className="resonance-empty">Пока нет публикаций по этому фильтру.</div>}
          {filteredBeats.map((beat) => {
            const isAudioPlaying = currentTrack?.id === beat.id && isPlaying;
            return (
              <article className="resonance-post-card" key={beat.id}>
                <div className="resonance-post-topline"><span className="resonance-live-dot" /> НОВАЯ ПУБЛИКАЦИЯ <time>{timeAgo(beat.created_at)}</time></div>
                <div className="resonance-post-author">
                  <div className="resonance-post-avatar">{beat.creator?.avatar_url ? <img src={beat.creator.avatar_url} alt="" /> : initials(beat.creator?.username || 'Аноним')}</div>
                  <div><strong>{beat.creator?.username || 'Аноним'}</strong><small>@{(beat.creator?.username || 'soundscape').toLowerCase()} · {beat.genre}</small></div>
                  <button className="resonance-post-more" onClick={() => setPage('profile')} aria-label="Открыть профиль"><Users size={15} /></button>
                </div>
                {beat.description && <p className="resonance-post-description">{beat.description}</p>}
                <div className="resonance-track-card">
                  <div className="resonance-track-cover">{beat.cover_url ? <img src={beat.cover_url} alt="" /> : <Music2 size={22} />}</div>
                  <div className="resonance-track-copy"><strong>{beat.title}</strong><span>{beat.bpm} BPM · {beat.play_count || 0} прослушиваний</span></div>
                  {beat.audio_url ? (
                    <button className={`resonance-play-button ${isAudioPlaying ? 'is-playing' : ''}`} onClick={() => playAudio(beat)} aria-label={isAudioPlaying ? 'Пауза' : 'Воспроизвести'}>{isAudioPlaying ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}</button>
                  ) : <BeatPreviewButton id={beat.id} data={beat.data} activeId={activePreviewId} onActivate={setActivePreviewId} />}
                  <div className="resonance-wave" aria-hidden="true">{Array.from({ length: 24 }).map((_, index) => <i key={index} style={{ height: `${12 + ((index * 17) % 26)}%` }} />)}</div>
                </div>
                <div className="resonance-post-actions">
                  <button><Heart size={14} /> Нравится</button>
                  <button><MessageCircle size={14} /> Обсудить</button>
                  <button onClick={() => setPage('feed')}><Sparkles size={14} /> Открыть ленту</button>
                </div>
              </article>
            );
          })}
        </section>
      </div>

      <aside className="resonance-feed-aside">
        <section className="resonance-side-card">
          <div className="resonance-side-title"><span className="resonance-live-dot" /> ПУЛЬС СЕТИ</div>
          <dl><div><dt>Публичных битов</dt><dd>{stats.beats}</dd></div><div><dt>Комментариев</dt><dd>{stats.comments}</dd></div><div><dt>Создателей</dt><dd>{stats.creators}</dd></div></dl>
        </section>
        <section className="resonance-side-card">
          <div className="resonance-side-title">КУДА ДАЛЬШЕ</div>
          <button onClick={() => setPage('beat')}><SlidersHorizontal size={14} /> Собрать луп</button>
          <button onClick={() => setPage('charts')}><BarChart3 size={14} /> Смотреть чарт</button>
          <button onClick={() => setPage('studio-pro')}><Radio size={14} /> Зайти в эфир</button>
        </section>
        <section className="resonance-side-note"><Music2 size={16} /><span>{t('Слышно с первого касания')}</span></section>
      </aside>

      <div className="resonance-control-deck">
        <button className="resonance-deck-play" onClick={currentTrack ? toggle : startScene} aria-label={isPlaying ? 'Пауза' : 'Воспроизвести сцену'}>
          {isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
        </button>
        <div className="resonance-deck-track">
          <strong>{currentTrack?.title || 'Сцена готова'}</strong>
          <span>{currentTrack?.artist || 'Выберите опубликованный трек'}</span>
        </div>
        <div
          className="resonance-deck-progress"
          onClick={(event) => seekFromDeck(event.clientX, event.currentTarget)}
          role="slider"
          aria-label="Позиция воспроизведения"
          aria-valuemin={0}
          aria-valuemax={duration || 0}
          aria-valuenow={progress}
        >
          <span style={{ width: `${duration > 0 ? (progress / duration) * 100 : 0}%` }} />
        </div>
        <div className="resonance-deck-meters"><span>ТЕМП</span><b>{currentTrack ? 'LIVE' : '112 BPM'}</b></div>
        <div className="resonance-deck-meters"><span>ПЕРЕХОД</span><b>{duration > 0 ? `${Math.floor(progress)}с` : 'ГОТОВ'}</b></div>
        <button className="resonance-deck-next" onClick={next} disabled={!currentTrack} aria-label="Следующий трек"><SkipForward size={14} /></button>
        <label className="resonance-volume" aria-label="Громкость">
          {volume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
          <input type="range" min="0" max="1" step="0.05" value={volume} onChange={(event) => setVolume(Number(event.target.value))} />
        </label>
      </div>
    </div>
  );
}
