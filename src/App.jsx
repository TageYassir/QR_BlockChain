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
  'evidence-viewer': 'Viewer',
  evidence: 'Evidence',
  audit: 'Access audit',
  global: 'Public ledger',
};

const ICONS = {
  claim: 'M12 5v14M5 12h14',
  history: 'M12 8v5l3 2M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
  invitations: 'M3 6h18v12H3zM3 7l9 7 9-7',
  'evidence-upload': 'M12 16V4M7 9l5-5 5 5M4 20h16',
  'evidence-viewer': 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  audit: 'M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6zM9 12l2 2 4-4',
  global: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M3 12h18M12 3c3 3 3 15 0 18-3-3-3-15 0-18',
  login: 'M4 6h16v13H4zM16 12.5h4',
  logout: 'M10 4H4v16h6M16 8l4 4-4 4M9 12h11',
};

function Icon({ name }) {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

export default function App() {
  const queryParams = new URLSearchParams(window.location.search);
  const qrClaimId = queryParams.get('claim') || queryParams.get('evidence');
  const qrEvidenceId = queryParams.get('claim')
    ? queryParams.get('evidence')
    : null;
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
  const [currentEvidenceId, setCurrentEvidenceId] = useState(qrEvidenceId || null);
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

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [mobileMenuOpen]);

  const navigate = (page, opts) => {
    setMobileMenuOpen(false);
    setCurrentPage(page);
    if (page === 'evidence-viewer') {
      if (opts?.claimId) {
        setCurrentClaimId(opts.claimId);
        setCurrentEvidenceId(opts.evidenceId || null);
      } else if (!qrClaimId) {
        setCurrentClaimId(null);
        setCurrentEvidenceId(null);
      }
    } else if (page !== 'evidence-viewer' && page !== 'login') {
      setCurrentEvidenceId(null);
    }
    if (opts && opts.claimId && page === 'evidence') {
      setCurrentClaimId(opts.claimId);
      const url = new URL(window.location.href);
      url.searchParams.delete('claim');
      url.searchParams.set('evidence', opts.claimId);
      window.history.pushState({}, '', url);
    } else if (opts && opts.claimId && page === 'evidence-upload') {
      setCurrentClaimId(opts.claimId);
      const url = new URL(window.location.href);
      url.searchParams.delete('evidence');
      url.searchParams.delete('claim');
      window.history.pushState({}, '', url);
    } else if (opts && opts.claimId && page === 'evidence-viewer') {
      setCurrentClaimId(opts.claimId);
      const url = new URL(window.location.href);
      url.searchParams.set('evidence', opts.claimId);
      window.history.pushState({}, '', url);
    } else if (page !== 'evidence' && page !== 'evidence-viewer') {
      const url = new URL(window.location.href);
      url.searchParams.delete('evidence');
      url.searchParams.delete('claim');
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
          { page: 'claim', group: 'Claims', label: 'New claim' },
          { page: 'history', label: 'My history' },
          { page: 'invitations', label: 'Invitations' },
          { page: 'evidence-upload', group: 'Evidence', label: 'Add evidence' },
          { page: 'evidence-viewer', label: 'Viewer' },
          { page: 'audit', group: 'Records', label: 'Audit log' },
        ]
      : []),
    { page: 'global', group: userAddress ? null : 'Records', label: 'Public ledger' },
  ];

  const renderNavigation = () => (
    <nav className="app-nav" aria-label="Main navigation">
      {navItems.map((item) => {
        const active = currentPage === item.page;
        const className = `nav-link${active ? ' nav-link-active' : ''}`;

        const heading = item.group && (
          <p className="nav-section-label">{item.group}</p>
        );

        if (item.page === 'invitations') {
          return (
            <React.Fragment key={item.page}>
            {heading}
            <div
              className="nav-link-holder"
              data-active={active}
            >
              <Icon name={item.page} />
              <InvitationCount onNavigate={navigate} className={className} />
            </div>
            </React.Fragment>
          );
        }

        return (
          <React.Fragment key={item.page}>
          {heading}
          <button
            type="button"
            className={className}
            aria-current={active ? 'page' : undefined}
            onClick={() => navigate(item.page)}
          >
            <Icon name={item.page} />
            <span>{item.label}</span>
          </button>
          </React.Fragment>
        );
      })}

      {!userAddress && (
        <button
          type="button"
          className={`nav-link${currentPage === 'login' ? ' nav-link-active' : ''}`}
          aria-current={currentPage === 'login' ? 'page' : undefined}
          onClick={() => navigate('login')}
        >
          <Icon name="login" />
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
      <a className="skip-link" href="#main-content">Skip to content</a>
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
            <div className="sidebar-account">
              <span className="account-avatar" aria-hidden="true">
                {userAddress.slice(2, 4).toUpperCase()}
              </span>
              <span className="account-copy">
                <strong>Connected wallet</strong>
                <small>{shortAddress}</small>
              </span>
              <button type="button" className="account-logout" onClick={handleLogout}>
                Log out
              </button>
            </div>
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
                <Icon name="logout" />
                <span>Log out</span>
              </button>
            )}
          </div>
        )}

        <main className="app-content" id="main-content">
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
          <EvidenceViewerPage
            claimId={currentClaimId}
            evidenceId={currentEvidenceId}
          />
        )}
        {currentPage === 'evidence-viewer' && !userAddress && (
          <div className="empty-state">
            <h2>Connect your wallet to view this record</h2>
            <p>Private claims and evidence are only shown to authorized wallets.</p>
            <button type="button" className="primary-button" onClick={() => navigate('login')}>
              Connect wallet
            </button>
          </div>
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

