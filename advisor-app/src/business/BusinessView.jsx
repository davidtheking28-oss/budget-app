import { Suspense } from 'react';
import { lazyScreen } from '../lazyRetry.js';
import Skeleton from '../components/Skeleton.jsx';
import { periodsOf } from './BusinessNav.jsx';
import styles from './Business.module.css';

const BizTasks = lazyScreen(() => import('./BizTasks.jsx'));
const Planner = lazyScreen(() => import('./Planner.jsx'));
const MarketingPlan = lazyScreen(() => import('./MarketingPlan.jsx'));
const VideoIdeas = lazyScreen(() => import('./VideoIdeas.jsx'));
const Videos = lazyScreen(() => import('./Videos.jsx'));
const ContentPlan = lazyScreen(() => import('./ContentPlan.jsx'));
const MetricsView = lazyScreen(() => import('./MetricsView.jsx'));
const Finance = lazyScreen(() => import('./Finance.jsx'));
const ClientView = lazyScreen(() => import('./ClientView.jsx'));
const ClientApprovals = lazyScreen(() => import('./ClientApprovals.jsx'));
const SiteSettings = lazyScreen(() => import('./SiteSettings.jsx'));

function BusinessPage({ view, advisorId, onNavigate, viewClientId, viewTab, onViewClient, onViewTab }) {
  if (view === 'tasks') return <BizTasks advisorId={advisorId} />;
  if (view === 'planner') return <Planner advisorId={advisorId} />;
  if (view === 'client-approvals') return <ClientApprovals advisorId={advisorId} />;
  if (view === 'site-settings') return <SiteSettings advisorId={advisorId} />;
  if (view === 'client-view') return <ClientView advisorId={advisorId} clientId={viewClientId} initialTab={viewTab} onClientChange={onViewClient} onTabChange={onViewTab} />;
  if (view === 'marketing') return <MarketingPlan advisorId={advisorId} onNavigate={onNavigate} />;
  if (view === 'ideas') return <VideoIdeas advisorId={advisorId} />;
  if (view === 'videos') return <Videos advisorId={advisorId} />;
  if (view === 'content-plan') return <ContentPlan advisorId={advisorId} />;
  if (view.startsWith('marketing-')) return <MetricsView advisorId={advisorId} kind="marketing" scope={view.slice(10)} />;
  if (view.startsWith('sales-')) return <MetricsView advisorId={advisorId} kind="sales" scope={view.slice(6)} />;
  if (view.startsWith('fin-')) return <Finance key={view} advisorId={advisorId} scope={view.slice(4)} onNavigate={onNavigate} />;
  return null;
}

export default function BusinessView(props) {
  const periods = periodsOf(props.view);
  const page = <Suspense fallback={<Skeleton height="260px" radius="18px" />}><BusinessPage {...props} /></Suspense>;
  if (!periods.length) return page;
  return (
    <div className={styles.stack}>
      <div>
        <div className={styles.segment} role="group" aria-label="תקופה">
          {periods.map(p => <button key={p.key} type="button" className={props.view === p.key ? styles.segBtnOn : styles.segBtn} aria-pressed={props.view === p.key} onClick={() => props.onNavigate(p.key)}>{p.period}</button>)}
        </div>
      </div>
      {page}
    </div>
  );
}
