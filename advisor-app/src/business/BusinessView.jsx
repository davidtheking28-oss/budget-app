import { Suspense } from 'react';
import { lazyScreen } from '../lazyRetry.js';
import Skeleton from '../components/Skeleton.jsx';

const BizTasks = lazyScreen(() => import('./BizTasks.jsx'));
const Planner = lazyScreen(() => import('./Planner.jsx'));
const Projects = lazyScreen(() => import('./Projects.jsx'));
const Systems = lazyScreen(() => import('./Systems.jsx'));
const MarketingPlan = lazyScreen(() => import('./MarketingPlan.jsx'));
const VideoIdeas = lazyScreen(() => import('./VideoIdeas.jsx'));
const ContentPlan = lazyScreen(() => import('./ContentPlan.jsx'));
const MetricsView = lazyScreen(() => import('./MetricsView.jsx'));
const Finance = lazyScreen(() => import('./Finance.jsx'));
const ClientTasks = lazyScreen(() => import('./ClientTasks.jsx'));
const ClientService = lazyScreen(() => import('./ClientService.jsx'));
const ClientView = lazyScreen(() => import('./ClientView.jsx'));
const ClientApprovals = lazyScreen(() => import('./ClientApprovals.jsx'));
const SiteSettings = lazyScreen(() => import('./SiteSettings.jsx'));

function BusinessPage({ view, advisorId, onNavigate, onSelectClient, viewClientId, viewTab, onViewClient, onViewTab }) {
  if (view === 'tasks') return <BizTasks advisorId={advisorId} />;
  if (view === 'planner') return <Planner advisorId={advisorId} />;
  if (view === 'projects') return <Projects advisorId={advisorId} />;
  if (view === 'systems') return <Systems advisorId={advisorId} />;
  if (view === 'client-approvals') return <ClientApprovals advisorId={advisorId} />;
  if (view === 'site-settings') return <SiteSettings advisorId={advisorId} />;
  if (view === 'client-view') return <ClientView advisorId={advisorId} clientId={viewClientId} initialTab={viewTab} onClientChange={onViewClient} onTabChange={onViewTab} />;
  if (view === 'client-service') return <ClientService advisorId={advisorId} onSelect={onSelectClient} />;
  if (view === 'client-tasks') return <ClientTasks advisorId={advisorId} onSelect={onSelectClient} />;
  if (view === 'marketing') return <MarketingPlan advisorId={advisorId} onNavigate={onNavigate} />;
  if (view === 'ideas') return <VideoIdeas advisorId={advisorId} />;
  if (view === 'content-plan') return <ContentPlan advisorId={advisorId} />;
  if (view.startsWith('marketing-')) return <MetricsView advisorId={advisorId} kind="marketing" scope={view.slice(10)} onNavigate={onNavigate} />;
  if (view.startsWith('sales-')) return <MetricsView advisorId={advisorId} kind="sales" scope={view.slice(6)} />;
  if (view.startsWith('fin-')) return <Finance key={view} advisorId={advisorId} scope={view.slice(4)} onNavigate={onNavigate} />;
  return null;
}

export default function BusinessView(props) {
  return <Suspense fallback={<Skeleton height="260px" radius="18px" />}><BusinessPage {...props} /></Suspense>;
}
