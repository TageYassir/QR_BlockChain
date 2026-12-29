import React, { useEffect, useState } from 'react';
import ClaimPage from './claim/page.jsx';
import WelcomePage from './Welcome/page.jsx';
import LoginPage from './Login/Page.jsx';
import HistoryPage from './History/page.jsx';
import GlobalClaimsPage from './GlobalClaims/page.jsx';
import EvidencePage from './Evidence/page.jsx';
import EvidenceUploadPage from './EvidenceUpload/page.jsx';
import InvitationsPage from './Invitations/page.jsx';
import EvidenceViewerPage from './EvidenceViewer/page.jsx';
import InvitationCount from './components/InvitationCount';
import AuditPage from './Audit/page.jsx';
import { clearLogin } from './auth';
import ThemeControls from './components/ThemeControls';

const PAGE_TITLES = {
  welcome: 'Overview',
  login: 'Wallet sign-in',
  claim: 'Create a claim',
  history: 'My history',
  invitations: 'Invitations',
  'evidence-upload': 'Add evidence',
  'evidence-viewer': 'Evidence viewer',
  evidence: 'Evidence',
  audit: 'Access audit',
  global: 'Public ledger',
};

export default function App() {
  const qrClaimId = new URLSearchParams(window.location.search).get('evidence');
  const [userAddress, setUserAddress] = useState(
    () => localStorage.getItem('chainclaim_address') || null
  );
  const [currentPage, setCurrentPage] = useState(() => {
    if (qrClaimId) {
      return localStorage.getItem('chainclaim_token')
        ? 'evidence-viewer'
        : 'login';
    }
    return 'welcome';
  });
  const [currentClaimId, setCurrentClaimId] = useState(qrClaimId || null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const handleSessionExpired = () => {
      setUserAddress(null);
      setCurrentPage('login');
    };

    window.addEventListener('chainclaim-session-expired', handleSessionExpired);
    return () => {
      window.removeEventListener('chainclaim-session-expired', handleSessionExpired);
    };
  }, []);

  const navigate = (page, opts) => {
    setMobileMenuOpen(false);
    setCurrentPage(page);
    if (opts && opts.claimId && page === 'evidence') {
      setCurrentClaimId(opts.claimId);
      const url = new URL(window.location.href);
      url.searchParams.set('evidence', opts.claimId);
      window.history.pushState({}, '', url);
    } else if (opts && opts.claimId && page === 'evidence-upload') {
      setCurrentClaimId(opts.claimId);
      const url = new URL(window.location.href);
      url.searchParams.delete('evidence');
      window.history.pushState({}, '', url);
    } else if (page !== 'evidence' && page !== 'evidence-viewer') {
      const url = new URL(window.location.href);
      url.searchParams.delete('evidence');
      window.history.pushState({}, '', url);
    }
  };

  const handleLogout = () => {
    clearLogin();
    setUserAddress(null);
    navigate('welcome');
  };

  const navItems = [
    ...(userAddress
      ? [
          { page: 'claim', label: 'New claim', icon: '+' },
          { page: 'history', label: 'My history', icon: 'H' },
          { page: 'invitations', label: 'Invitations', icon: 'I' },
          { page: 'evidence-upload', label: 'Add evidence', icon: 'E' },
          { page: 'evidence-viewer', label: 'Evidence viewer', icon: 'V' },
          { page: 'audit', label: 'Audit log', icon: 'A' },
        ]
      : []),
    { page: 'global', label: 'Public ledger', icon: 'L' },
  ];

  const renderNavigation = () => (
    <nav className="app-nav" aria-label="Main navigation">
      <p className="nav-section-label">Workspace</p>

      {navItems.map((item) => {
        const active = currentPage === item.page;
        const className = `nav-link${active ? ' nav-link-active' : ''}`;

        if (item.page === 'invitations') {
          return (
            <div
              key={item.page}
              className="nav-link-holder"
              data-active={active}
            >
              <span className="nav-icon" aria-hidden="true">
                {item.icon}
              </span>
              <InvitationCount onNavigate={navigate} className={className} />
            </div>
          );
        }

        return (
          <button
            key={item.page}
            type="button"
            className={className}
            aria-current={active ? 'page' : undefined}
            onClick={() => navigate(item.page)}
          >
            <span className="nav-icon" aria-hidden="true">
              {item.icon}
            </span>
            <span>{item.label}</span>
          </button>
        );
      })}

      {!userAddress && (
        <button
          type="button"
          className={`nav-link${currentPage === 'login' ? ' nav-link-active' : ''}`}
          aria-current={currentPage === 'login' ? 'page' : undefined}
          onClick={() => navigate('login')}
        >
          <span className="nav-icon" aria-hidden="true">→</span>
          <span>Connect wallet</span>
        </button>
      )}
    </nav>
  );

  const pageTitle = PAGE_TITLES[currentPage] || 'ChainClaim';
  const shortAddress = userAddress
    ? `${userAddress.slice(0, 6)}…${userAddress.slice(-4)}`
    : '';

  return (
    <div className="app-shell">
      <aside className="app-sidebar">
        <button
          type="button"
          className="brand-lockup"
          onClick={() => navigate('welcome')}
          aria-label="ChainClaim overview"
        >
          <span className="brand-mark" aria-hidden="true">C</span>
          <span className="brand-copy">
            <strong>ChainClaim</strong>
            <small>Evidence workspace</small>
          </span>
        </button>

        {renderNavigation()}

        <div className="sidebar-bottom">
          <div className="privacy-note">
            <span className="privacy-dot" aria-hidden="true" />
            <span>Private evidence stays access-controlled</span>
          </div>

          {userAddress ? (
            <button
              type="button"
              className="sidebar-account"
              onClick={handleLogout}
            >
              <span className="account-avatar" aria-hidden="true">
                {userAddress.slice(2, 4).toUpperCase()}
              </span>
              <span className="account-copy">
                <strong>Connected wallet</strong>
                <small>{shortAddress}</small>
              </span>
              <span className="account-logout">Log out</span>
            </button>
          ) : (
            <div className="sidebar-account account-disconnected">
              <span className="account-avatar" aria-hidden="true">?</span>
              <span className="account-copy">
                <strong>Wallet not connected</strong>
                <small>Connect to access private records</small>
              </span>
            </div>
          )}
        </div>
      </aside>

      <div className="app-main">
        <header className="app-topbar">
          <div className="topbar-title">
            <button
              type="button"
              className="mobile-menu-button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? 'Close navigation' : 'Open navigation'}
            >
              <span aria-hidden="true">{mobileMenuOpen ? '×' : '☰'}</span>
            </button>
            <div>
              <p className="topbar-eyebrow">ChainClaim workspace</p>
              <h1>{pageTitle}</h1>
            </div>
          </div>

          <div className="topbar-actions">
            {userAddress && (
              <span className="wallet-chip" title={userAddress}>
                <span className="wallet-status-dot" />
                {shortAddress}
              </span>
            )}
            <ThemeControls />
          </div>
        </header>

        {mobileMenuOpen && (
          <div className="mobile-nav-panel">
            {renderNavigation()}
            {userAddress && (
              <button
                type="button"
                className="nav-link mobile-logout"
                onClick={handleLogout}
              >
                <span className="nav-icon" aria-hidden="true">↗</span>
                <span>Log out</span>
              </button>
            )}
          </div>
        )}

        <main className="app-content">
        {currentPage === 'welcome' && <WelcomePage onNavigate={navigate} user={userAddress} />}
        {currentPage === 'login' && (
          <LoginPage
            onLogin={setUserAddress}
            onNavigate={navigate}
            nextPage={qrClaimId ? 'evidence-viewer' : 'welcome'}
          />
        )}
        {currentPage === 'claim' && <ClaimPage onNavigate={navigate} userAddress={userAddress} />}
        {currentPage === 'history' && <HistoryPage userAddress={userAddress} onNavigate={navigate} />}
        {currentPage === 'invitations' && <InvitationsPage onNavigate={navigate} />}
        {currentPage === 'evidence-viewer' && userAddress && (
          <EvidenceViewerPage claimId={currentClaimId} />
        )}
        {currentPage === 'audit' && <AuditPage />}
        {currentPage === 'global' && <GlobalClaimsPage onNavigate={navigate} userAddress={userAddress} />}
        {currentPage === 'evidence' && <EvidencePage claimId={currentClaimId} />}
        {currentPage === 'evidence-upload' && <EvidenceUploadPage onNavigate={navigate} userAddress={userAddress} claimId={currentClaimId} />}
        </main>

        <footer className="app-footer">
          <span>ChainClaim · Evidence workspace</span>
          <span>© {new Date().getFullYear()}</span>
        </footer>
      </div>
    </div>
  );
}
