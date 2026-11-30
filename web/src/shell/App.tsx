import { lazy, Suspense, useEffect, useState } from 'react';
import { ConversationProvider, today, useConversation } from '../engine/conversation';
import { api as diaryApi } from '../diary/api';
import { Icon } from '../ui/kit';
import Aaj from '../screens/Aaj';
import Coach from '../screens/Coach';
import Foods from '../screens/Foods';
import Profile from '../screens/Profile';
import ConfirmSheet from '../screens/ConfirmSheet';
import Onboarding from '../screens/Onboarding';
import { useDemoProfile } from '../shared/demo';
import KeyNotice from '../shared/KeyNotice';

// The camera workout pulls in MediaPipe (big): load it only when the Workout tab opens.
const Workout = lazy(() => import('../screens/WorkoutScreen'));
const Analytics = lazy(() => import('../screens/Analytics'));

/** Testing switch: show the profile setup every time the app loads. Set to false before launch. */
const SETUP_ON_EVERY_LOAD = true;

export type Tab = 'aaj' | 'coach' | 'foods' | 'workout' | 'analytics' | 'profile';
const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: 'aaj', label: 'Today', icon: Icon.home },
  { id: 'coach', label: 'Coach', icon: Icon.coach },
  { id: 'foods', label: 'Foods', icon: Icon.food },
  { id: 'workout', label: 'Workout', icon: Icon.workout },
  { id: 'analytics', label: 'Analytics', icon: Icon.chart },
  { id: 'profile', label: 'Profile', icon: Icon.me },
];

const tabFromHash = (): Tab => {
  const h = location.hash.replace(/^#\/?/, '') as Tab;
  return TABS.some((t) => t.id === h) ? h : 'aaj';
};

export function go(tab: Tab) {
  location.hash = tab === 'aaj' ? '/' : `/${tab}`;
}

function Shell() {
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const { pauseVoice, onboard, openSetup, setDiary } = useConversation();
  useDemoProfile();
  // TESTING: open setup on every page load (language first).
  // Each load also starts today empty (past days and Analytics keep the sample history) with a fresh chat.
  useEffect(() => {
    if (!SETUP_ON_EVERY_LOAD) return;
    openSetup();
    void diaryApi.clearDay(today()).then(setDiary).catch(() => { /* diary offline */ });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const on = () => setTab(tabFromHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // One mic at a time: the workout has its own always-on voice commands.
  useEffect(() => {
    pauseVoice(tab === 'workout');
    document.getElementById('main')?.scrollTo({ top: 0 });
  }, [tab, pauseVoice]);

  return (
    <div className={`app tab-${tab}`}>
      <a className="skip" href="#main">Skip to content</a>
      <nav className="nav" aria-label="Main">
        <div className="nav-brand" aria-hidden="true">
          <span className="brand-dot" />
          <span>Bolo<em>Fit</em></span>
        </div>
        {TABS.map((t) => (
          <a key={t.id} href={t.id === 'aaj' ? '#/' : `#/${t.id}`} className={`nav-item ${tab === t.id ? 'on' : ''}`} aria-current={tab === t.id ? 'page' : undefined}>
            {t.icon}<span>{t.label}</span>
          </a>
        ))}
        <p className="nav-foot">English · Hinglish<br />Not medical advice</p>
      </nav>
      <main id="main" className="main" tabIndex={-1}>
        <KeyNotice className="key-notice-bar" />
        {tab === 'aaj' && <Aaj />}
        {tab === 'coach' && <Coach />}
        {tab === 'foods' && <Foods />}
        {tab === 'workout' && (
          <Suspense fallback={<div className="loading">Loading the camera coach…</div>}>
            <Workout />
          </Suspense>
        )}
        {tab === 'analytics' && (
          <Suspense fallback={<div className="loading">Loading your progress…</div>}>
            <Analytics />
          </Suspense>
        )}
        {tab === 'profile' && <Profile />}
      </main>
      {tab !== 'workout' && <ConfirmSheet />}
      {onboard.active && <Onboarding />}
    </div>
  );
}

export default function App() {
  return (
    <ConversationProvider fresh={SETUP_ON_EVERY_LOAD}>
      <Shell />
    </ConversationProvider>
  );
}
