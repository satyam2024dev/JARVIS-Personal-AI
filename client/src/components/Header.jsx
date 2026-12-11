import { Cpu, Menu, Settings as SettingsIcon } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAssistant } from '../hooks/useAssistant';
import NotificationCenter from './NotificationCenter';
import StatusIndicator from './StatusIndicator';

const ROUTE_LABELS = {
  '/': 'Command Workspace',
  '/agent': 'Autonomous Agent Workspace',
  '/tasks': 'Task Management',
  '/reminders': 'Smart Reminders',
  '/planner': 'AI Daily Planner',
  '/productivity': 'Productivity Analytics',
  '/vision': 'Multimodal Vision Core',
  '/memory': 'AI Memory Vault',
  '/history': 'Transmission History',
  '/settings': 'System Configuration',
};

export default function Header() {
  const { settings, status, setIsMobileMenuOpen } = useAssistant();
  const navigate = useNavigate();
  const location = useLocation();

  const currentSection = ROUTE_LABELS[location.pathname] || 'Command Workspace';

  return (
    <header className="relative z-20 flex h-16 shrink-0 items-center justify-between gap-2 border-b border-cyan-400/12 bg-[#040916]/85 px-3 backdrop-blur-xl sm:px-6">
      {/* Left: Mobile Menu + Brand Title */}
      <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
        <button
          type="button"
          onClick={() => setIsMobileMenuOpen(true)}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-400/20 bg-slate-900/70 text-cyan-300 transition hover:border-cyan-400/45 hover:bg-cyan-500/10 md:hidden"
          aria-label="Open navigation menu"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cyan-400/30 bg-cyan-500/10 text-cyan-300 shadow-[0_0_15px_rgba(0,229,255,0.18)] md:hidden">
            <Cpu className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate font-display text-base font-bold tracking-[0.16em] text-white uppercase sm:text-lg sm:tracking-[0.18em]">
                {settings.assistantName || 'J.A.R.V.I.S.'}
              </span>
              <span className="hidden shrink-0 rounded border border-cyan-400/20 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] tracking-wider text-cyan-300 sm:inline-block">
                HUD v1.0
              </span>
            </div>
            <p className="truncate font-mono text-[10px] tracking-wider text-slate-400 uppercase sm:text-[11px]">
              {currentSection}
            </p>
          </div>
        </div>
      </div>

      {/* Right: System Status + Phase 1 Indicator + Settings */}
      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <div
          className="hidden items-center gap-1.5 rounded-full border border-cyan-400/25 bg-cyan-500/10 px-2.5 py-1 font-mono text-[10px] tracking-wider text-cyan-200/90 lg:inline-flex"
          title="Gemini AI Core & MongoDB Conversations Active"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />
          GEMINI AI · MONGODB ACTIVE
        </div>

        <StatusIndicator status={status} compact />

        <NotificationCenter />

        <button
          type="button"
          onClick={() => navigate('/settings')}
          className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border transition ${
            location.pathname === '/settings'
              ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200 shadow-[0_0_16px_rgba(0,229,255,0.25)]'
              : 'border-white/10 bg-slate-900/60 text-slate-300 hover:border-cyan-400/35 hover:bg-cyan-500/10 hover:text-cyan-200'
          }`}
          aria-label="Open Settings"
          title="System Settings"
        >
          <SettingsIcon className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
