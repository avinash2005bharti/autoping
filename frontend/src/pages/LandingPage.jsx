import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Check,
  Clock,
  Globe,
  Layers,
  Lock,
  Server,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function LandingPage() {
  const { isAuthenticated } = useAuth();

  return (
    <div className="landing">
      <header className="landing-nav">
        <div className="landing-container landing-nav-inner">
          <Link
            to="/"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              color: 'var(--text-primary)',
              fontWeight: 700,
              fontSize: 19,
              textDecoration: 'none',
            }}
          >
            <span className="brand-mark">
              <Activity size={18} strokeWidth={2.5} />
            </span>
            AutoPing
          </Link>

          <nav className="landing-links" aria-label="Landing navigation">
            <a href="#how-it-works">How It Works</a>
            <a href="#features">Features</a>
            <a href="#benefits">Benefits</a>
            <a href="#pricing">Pricing</a>
          </nav>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {isAuthenticated ? (
              <Link to="/dashboard" className="btn btn-primary btn-sm">
                Go to Dashboard
                <ArrowRight size={15} />
              </Link>
            ) : (
              <>
                <Link to="/login" className="btn btn-ghost btn-sm">
                  Log in
                </Link>
                <Link to="/register" className="btn btn-primary btn-sm">
                  Get Started
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="hero">
          <div className="landing-container">
            <div className="hero-badge">
              <Zap size={14} />
              Timezone-Aware Scheduled Health Monitoring
            </div>
            <h1>Keep Your Apps Awake & Monitored on Your Exact Schedule</h1>
            <p>
              AutoPing sends automated HTTP health checks to your websites and APIs strictly inside your
              configured time windows, timezones, and active weekdays—backed by an independent,
              SSRF-hardened worker process.
            </p>
            <div className="hero-actions">
              <Link to={isAuthenticated ? '/dashboard' : '/register'} className="btn btn-primary btn-lg">
                Get Started Free
                <ArrowRight size={18} />
              </Link>
              <a href="#how-it-works" className="btn btn-secondary btn-lg">
                How It Works
              </a>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="section section-muted">
          <div className="landing-container">
            <div className="section-header">
              <div className="section-eyebrow">How It Works</div>
              <h2>Automated monitoring in three straightforward steps</h2>
              <p>Configure once, and our dedicated background worker handles every scheduled ping reliably.</p>
            </div>
            <div className="grid-3">
              <div className="feature-card">
                <div className="feature-icon">
                  <Globe size={20} />
                </div>
                <h3>1. Register Your Endpoint</h3>
                <p>
                  Add your health-check endpoint URL (such as <code>https://example.com/health</code>) with
                  GET or HEAD requests.
                </p>
              </div>
              <div className="feature-card">
                <div className="feature-icon">
                  <Clock size={20} />
                </div>
                <h3>2. Define Your Schedule</h3>
                <p>
                  Set your ping interval, start and end time window, IANA timezone (like Asia/Kolkata),
                  and active weekdays.
                </p>
              </div>
              <div className="feature-card">
                <div className="feature-icon">
                  <BarChart3 size={20} />
                </div>
                <h3>3. Track Real Results</h3>
                <p>
                  Monitor real uptime percentages, HTTP status codes, response latency trends, and full
                  paginated ping logs in your dashboard.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="section">
          <div className="landing-container">
            <div className="section-header">
              <div className="section-eyebrow">Features</div>
              <h2>Built for reliability, multi-tenancy, and security</h2>
              <p>Every component is engineered cleanly—from atomic MongoDB job locking to DNS-rebinding defense.</p>
            </div>
            <div className="grid-3">
              <div className="feature-card">
                <div className="feature-icon">
                  <Server size={20} />
                </div>
                <h3>Independent Ping Worker</h3>
                <p>
                  Monitoring executes inside a dedicated Node.js worker process decoupled from the REST
                  API, so pings run continuously even when no user is logged in.
                </p>
              </div>
              <div className="feature-card">
                <div className="feature-icon">
                  <ShieldCheck size={20} />
                </div>
                <h3>SSRF Protection Built In</h3>
                <p>
                  Strict protocol checks, private IPv4/IPv6 blocking, DNS pinning to stop rebinding,
                  disabled automatic redirects, and response size caps.
                </p>
              </div>
              <div className="feature-card">
                <div className="feature-icon">
                  <Clock size={20} />
                </div>
                <h3>DST & Overnight Windows</h3>
                <p>
                  Powered by Luxon with start-inclusive, end-exclusive semantics, full overnight shift
                  support, and automatic DST handling.
                </p>
              </div>
              <div className="feature-card">
                <div className="feature-icon">
                  <Layers size={20} />
                </div>
                <h3>Atomic Job Locking</h3>
                <p>
                  Run multiple worker instances safely without duplicate pings thanks to MongoDB atomic
                  claiming, lock expiration, and abandoned-lock recovery.
                </p>
              </div>
              <div className="feature-card">
                <div className="feature-icon">
                  <Lock size={20} />
                </div>
                <h3>Strict Multi-Tenant Isolation</h3>
                <p>
                  JWT access tokens, rotating HTTP-only refresh cookies with reuse detection, and
                  ownership authorization on every private endpoint.
                </p>
              </div>
              <div className="feature-card">
                <div className="feature-icon">
                  <BarChart3 size={20} />
                </div>
                <h3>Honest Real-Time Metrics</h3>
                <p>
                  Uptime and latency are computed exclusively from persisted PingLog records—no fake data
                  and clear &ldquo;No data&rdquo; states before checks run.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Benefits */}
        <section id="benefits" className="section section-muted">
          <div className="landing-container">
            <div className="section-header">
              <div className="section-eyebrow">Benefits</div>
              <h2>Why teams choose scheduled health monitoring</h2>
              <p>Keep services responsive during business hours without wasting unnecessary off-hour requests.</p>
            </div>
            <div className="grid-3">
              <div className="feature-card">
                <h3>Prevent Cold Starts</h3>
                <p>
                  Keep supported web services warm during the exact hours your customers or teams rely on
                  them.
                </p>
              </div>
              <div className="feature-card">
                <h3>Respect Quotas & Windows</h3>
                <p>
                  Limit automated pings to active weekdays and hours so you never burn bandwidth overnight
                  or on weekends.
                </p>
              </div>
              <div className="feature-card">
                <h3>Zero Config Restarts</h3>
                <p>
                  Edit intervals, endpoints, or schedules anytime from the dashboard; the worker picks up
                  changes automatically via MongoDB.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Pricing (UI only) */}
        <section id="pricing" className="section">
          <div className="landing-container">
            <div className="section-header">
              <div className="section-eyebrow">Pricing</div>
              <h2>Simple plans for solo builders and growing teams</h2>
              <p>Transparent tier previews while AutoPing is available free during early access.</p>
            </div>
            <div className="grid-3">
              <div className="pricing-card">
                <div>
                  <h3 style={{ fontSize: 18, fontWeight: 700 }}>Starter</h3>
                  <p style={{ color: 'var(--text-muted)', fontSize: 13.5, marginTop: 4 }}>
                    For personal projects and side apps
                  </p>
                </div>
                <div className="pricing-price">
                  $0 <span>/ month</span>
                </div>
                <ul className="pricing-list">
                  <li><Check size={16} color="var(--success)" /> Up to 5 websites</li>
                  <li><Check size={16} color="var(--success)" /> 5-minute minimum interval</li>
                  <li><Check size={16} color="var(--success)" /> Timezone & weekday windows</li>
                  <li><Check size={16} color="var(--success)" /> 7-day ping history</li>
                </ul>
                <Link to="/register" className="btn btn-secondary">
                  Get Started
                </Link>
              </div>

              <div className="pricing-card featured">
                <div
                  style={{
                    position: 'absolute',
                    top: -12,
                    right: 24,
                    background: 'var(--primary)',
                    color: '#fff',
                    fontSize: 12,
                    fontWeight: 600,
                    padding: '3px 10px',
                    borderRadius: 999,
                  }}
                >
                  Popular
                </div>
                <div>
                  <h3 style={{ fontSize: 18, fontWeight: 700 }}>Pro</h3>
                  <p style={{ color: 'var(--text-muted)', fontSize: 13.5, marginTop: 4 }}>
                    For developers shipping production APIs
                  </p>
                </div>
                <div className="pricing-price">
                  $12 <span>/ month</span>
                </div>
                <ul className="pricing-list">
                  <li><Check size={16} color="var(--success)" /> Up to 25 websites</li>
                  <li><Check size={16} color="var(--success)" /> 1-minute minimum interval</li>
                  <li><Check size={16} color="var(--success)" /> Automatic in-window retries</li>
                  <li><Check size={16} color="var(--success)" /> 30-day ping history & analytics</li>
                </ul>
                <Link to="/register" className="btn btn-primary">
                  Start with Pro Preview
                </Link>
              </div>

              <div className="pricing-card">
                <div>
                  <h3 style={{ fontSize: 18, fontWeight: 700 }}>Team</h3>
                  <p style={{ color: 'var(--text-muted)', fontSize: 13.5, marginTop: 4 }}>
                    For organizations running multiple services
                  </p>
                </div>
                <div className="pricing-price">
                  $39 <span>/ month</span>
                </div>
                <ul className="pricing-list">
                  <li><Check size={16} color="var(--success)" /> Unlimited websites</li>
                  <li><Check size={16} color="var(--success)" /> Dedicated worker capacity</li>
                  <li><Check size={16} color="var(--success)" /> Priority SSRF-safe execution</li>
                  <li><Check size={16} color="var(--success)" /> Extended log retention</li>
                </ul>
                <Link to="/register" className="btn btn-secondary">
                  Create Account
                </Link>
              </div>
            </div>
            <p style={{ textAlign: 'center', fontSize: 12.5, color: 'var(--text-muted)', marginTop: 20 }}>
              Pricing shown is informational UI only — no billing or payment collection is active in this release.
            </p>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-container footer-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, color: 'var(--text-primary)' }}>
            <span className="brand-mark" style={{ width: 26, height: 26, borderRadius: 7 }}>
              <Activity size={14} strokeWidth={2.5} />
            </span>
            AutoPing
          </div>
          <div>Multi-tenant website uptime &amp; scheduled health monitoring platform.</div>
          <div>&copy; {new Date().getFullYear()} AutoPing</div>
        </div>
      </footer>
    </div>
  );
}
