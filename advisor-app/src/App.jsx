import { Suspense, useEffect, useState } from 'react';
import { clearToasts } from './toast.js';
import { lazyScreen } from './lazyRetry.js';
import { useSession } from './auth/useSession.js';
import Login from './auth/Login.jsx';
import NotAdvisor from './auth/NotAdvisor.jsx';
import ConnectClaude from './auth/ConnectClaude.jsx';
import LegalGate from './auth/LegalGate.jsx';
import MfaChallenge from './auth/MfaChallenge.jsx';
import { useMfaGate } from './auth/useMfaGate.js';
import { useLegalConsent } from './auth/useLegalConsent.js';
import { useIsAdvisor } from './auth/useIsAdvisor.js';
import { useAdvisorRequest } from './auth/useAdvisorRequest.js';
import { usePendingRequestsCount } from './business/usePendingRequestsCount.js';
import { useAgreementSigns } from './business/useAgreementSigns.js';
import { useAutoPush } from './business/useAutoPush.js';
import { useNewClientBookings } from './business/useNewClientBookings.js';
import { useClientActivity } from './business/useClientActivity.js';
import Shell from './components/Shell.jsx';
import Toaster from './components/Toaster.jsx';
import QuickSwitcher from './components/QuickSwitcher.jsx';
import Skeleton from './components/Skeleton.jsx';
import ClientList from './clients/ClientList.jsx';
import { signupMessage } from './business/clientApp.js';
import { toast } from './toast.js';
import { useTheme } from './useTheme.js';
import { useUrlParam } from './useUrlParam.js';
import { requestNavigation } from './navigationGuard.js';
import Prospects from './clients/Prospects.jsx';
import { PERSONAL_NAV, PERSONAL_KEYS } from './business/PersonalNav.jsx';
import { BUSINESS_NAV, BUSINESS_KEYS, DEPARTMENTS, deptOf, pageTitle, menuKey } from './business/BusinessNav.jsx';

const BusinessView = lazyScreen(() => import('./business/BusinessView.jsx'));
const PersonalView = lazyScreen(() => import('./business/PersonalView.jsx'));

// Older links opened a standalone client screen (?client=<id>&nav=<tab>); that
// screen now lives inside the department's "תצוגת לקוח".
const legacyParams = new URLSearchParams(window.location.search);
const legacyClient = legacyParams.get('client');
const legacyTab = legacyParams.get('nav');
const authorizationId = legacyParams.get('authorization_id');

export default function App() {
  const { session, loading, isRecovery, clearRecovery } = useSession();
  const [homeView, setHomeView] = useUrlParam('view', 'clients', legacyClient ? 'client-view' : 'clients', { history: true });
  const [workspace, setWorkspace] = useUrlParam('ws', 'advisor', 'advisor', { history: true });
  const [personalView, setPersonalView] = useUrlParam('pview', 'personal-expenses', 'personal-expenses', { history: true });
  const [viewClientId, setViewClientId] = useUrlParam('client', null, legacyClient);
  const [viewTab, setViewTab] = useUrlParam('nav', null, legacyTab);
  const [searchOpen, setSearchOpen] = useState(false);
  useEffect(() => { clearToasts(); }, [viewClientId, homeView]);
  const [legalAccepted, markLegalAccepted] = useLegalConsent(session?.user?.id);
  const isAdvisor = useIsAdvisor(session?.user?.id);
  const mfa = useMfaGate(session?.user?.id);
  const { status: advisorRequestStatus, submit: submitAdvisorRequest } = useAdvisorRequest(!isAdvisor ? session?.user?.id : null);
  const { theme, toggle: toggleTheme } = useTheme();
  const pendingRequests = usePendingRequestsCount(isAdvisor ? session?.user?.id : null);
  const { unseenCount: newSignatures } = useAgreementSigns(isAdvisor ? session?.user?.id : null);
  const newBookings = useNewClientBookings(isAdvisor ? session?.user?.id : null);
  useClientActivity(isAdvisor ? session?.user?.id : null);
  useAutoPush(isAdvisor ? session?.user?.id : null);



  if (loading) return <div style={{ maxWidth: 360, margin: '20vh auto' }}><Skeleton height="64px" radius="14px" /></div>;
  if (isRecovery) return (<><Login recovery onRecoveryDone={clearRecovery} /><Toaster /></>);
  if (!session) return (<><Login /><Toaster /></>);
  if (legalAccepted === null) return <div style={{ maxWidth: 360, margin: '20vh auto' }}><Skeleton height="64px" radius="14px" /></div>;
  if (!legalAccepted) return (<><LegalGate onAccepted={markLegalAccepted} /><Toaster /></>);
  if (isAdvisor === null) return <div style={{ maxWidth: 360, margin: '20vh auto' }}><Skeleton height="64px" radius="14px" /></div>;
  if (!isAdvisor) {
    if (advisorRequestStatus === null) return <div style={{ maxWidth: 360, margin: '20vh auto' }}><Skeleton height="64px" radius="14px" /></div>;
    return (<><NotAdvisor email={session.user.email} userId={session.user.id} requestStatus={advisorRequestStatus} onSubmitRequest={submitAdvisorRequest} /><Toaster /></>);
  }

  if (mfa.loading) return <div style={{ maxWidth: 360, margin: '20vh auto' }}><Skeleton height="64px" radius="14px" /></div>;
  if (mfa.factorId) return (<><MfaChallenge factorId={mfa.factorId} onVerified={mfa.refresh} /><Toaster /></>);

  if (authorizationId) return <ConnectClaude authorizationId={authorizationId} email={session.user.email} />;

  const navigate = setter => async next => {
    if (await requestNavigation()) setter(next);
  };
  const navigateHome = navigate(setHomeView);
  const navigatePersonal = navigate(setPersonalView);
  const changeWorkspace = async next => {
    if (!await requestNavigation()) return;
    setWorkspace(next);
    if (next === 'advisor') setPersonalView('personal-expenses');
  };
  const openInView = async (clientId, clientEmail, destination) => {
    if (!await requestNavigation()) return;
    setViewClientId(clientId);
    setViewTab(destination?.nav || null);
    setHomeView('client-view');
  };

  const activeHome = BUSINESS_KEYS.includes(homeView) ? homeView : 'clients';
  const activeDept = deptOf(activeHome);
  const homeItem = BUSINESS_NAV.find(n => n.key === activeHome);
  const personal = workspace === 'personal';
  const activePersonal = PERSONAL_KEYS.includes(personalView) ? personalView : 'personal-expenses';
  const personalItem = PERSONAL_NAV.find(n => n.key === activePersonal);
  const withBadge = n => (n.key === 'client-approvals' && pendingRequests > 0 ? { ...n, badge: pendingRequests } : n.key === 'clients' && newSignatures > 0 ? { ...n, badge: newSignatures } : n.key === 'planner' && newBookings > 0 ? { ...n, badge: newBookings } : n);

  return (
    <>
      <Shell
        email={session.user.email}
        advisorId={session.user.id}
        workspaceKey={personal ? `${session.user.id}:personal:${activePersonal}` : `${session.user.id}:home:${homeView}`}
        onSearch={personal ? undefined : () => setSearchOpen(true)}
        theme={theme}
        onToggleTheme={toggleTheme}
        inert={searchOpen}
        onHomeClients={personal ? () => changeWorkspace('advisor') : () => navigateHome('clients')}
        workspace={workspace}
        onWorkspaceChange={changeWorkspace}
        homeNav={personal ? PERSONAL_NAV : BUSINESS_NAV.filter(n => n.dept === activeDept.key && !n.parent).map(withBadge)}
        homeActive={personal ? activePersonal : menuKey(activeHome)}
        onHomeNavChange={personal ? navigatePersonal : navigateHome}
        homeDepts={personal ? undefined : DEPARTMENTS.map(d => ({ key: d.key, label: d.label, icon: d.icon, open: d.key === activeDept.key, badge: d.items.reduce((sum, item) => sum + (withBadge(item).badge || 0), 0), onClick: () => navigateHome(d.items[0].key) }))}
        title={personal ? personalItem?.label || '' : activeHome === 'client-view' ? '' : pageTitle(homeItem)}
        description={personal ? personalItem?.description : activeHome === 'tasks' ? new Date().toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : homeItem?.description}
        homeLinks={personal ? PERSONAL_NAV.map(n => ({ key: n.key, label: n.label, active: activePersonal === n.key, onClick: () => navigatePersonal(n.key), icon: n.icon })) : BUSINESS_NAV.filter(n => n.key !== 'clients' && !n.parent).map(withBadge).map(n => ({ key: n.key, label: n.label, badge: n.badge, active: menuKey(activeHome) === n.key, onClick: () => navigateHome(n.key), icon: n.icon }))}
      >
        <Suspense fallback={<Skeleton height="260px" radius="18px" />}>
          {personal
            ? <PersonalView view={activePersonal} userId={session.user.id} email={session.user.email} />
            : activeHome === 'prospects'
            ? <Prospects advisorId={session.user.id} onConvert={async () => { try { await navigator.clipboard.writeText(signupMessage(session.user.id)); toast('קישור ההרשמה הועתק, שלח אותו ללקוח', 'success'); } catch { toast('אפשר להעתיק את הקישור ממסך אישור לקוחות', 'info'); } await navigateHome('client-approvals'); }} />
            : activeHome !== 'clients'
            ? <BusinessView view={activeHome} advisorId={session.user.id} onNavigate={navigateHome} viewClientId={viewClientId} viewTab={viewTab} onViewClient={setViewClientId} onViewTab={setViewTab} />
            : <ClientList key={session.user.id} advisorId={session.user.id} onSelect={clientId => openInView(clientId)} />}
        </Suspense>
      </Shell>
      <QuickSwitcher advisorId={session.user.id} onSelect={openInView} open={searchOpen} onOpenChange={setSearchOpen} />
      <Toaster />
    </>
  );
}
