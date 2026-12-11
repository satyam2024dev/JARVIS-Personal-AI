import { Menu, Settings as SettingsIcon, Trash2 } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAssistant } from '../hooks/useAssistant';
import NotificationCenter from './NotificationCenter';
import StatusIndicator from './StatusIndicator';

const ROUTE_LABELS = {
  '/': 'Assistant Chat',
  '/agent': 'Agent & Automation',
  '/tasks': 'Tasks',
  '/reminders': 'Reminders',
  '/planner': 'Daily Planner',
  '/productivity': 'Analytics',
  '/vision': 'Multimodal Studio',
  '/memory': 'Memory',
  '/history': 'History',
  '/settings': 'Settings',
};

export default function Header() {
  const {
    settings,
    status,
    activeMessages,
    clearCurrentConversation,
    setIsMobileMenuOpen,
  } = useAssistant();
  const navigate = useNavigate();
  const location = useLocation();

  const currentSection = ROUTE_LABELS[location.pathname] || 'Assistant Chat';
  const showDeleteChat = location.pathname === '/' && activeMessages.length > 0;

  return (
    <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[#303030] bg-[#171717] px-3 sm:px-5">
      {/* Left: Mobile Menu + Identity */}
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <button
          type="button"
          onClick={() => setIsMobileMenuOpen(true)}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#303030] bg-[#1E1E1E] text-[#F5F5F5] transition hover:bg-[#262626] md:hidden"
          aria-label="Open navigation menu"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="flex min-w-0 items-baseline gap-2.5">
          <span className="truncate text-sm font-semibold tracking-tight text-[#F5F5F5] sm:text-base">
            {settings.assistantName || 'J.A.R.V.I.S.'}
          </span>
          <span className="hidden text-xs text-[#737373] sm:inline">/</span>
          <span className="hidden truncate text-xs text-[#A3A3A3] sm:inline">
            {currentSection}
          </span>
        </div>
      </div>

      {/* Right: Model + Status + Actions */}
      <div className="flex shrink-0 items-center gap-2">
        <span
          className="hidden rounded-md border border-[#303030] bg-[#1E1E1E] px-2 py-1 font-mono text-[11px] text-[#A3A3A3] lg:inline-flex"
          title="Active Gemini multimodal model"
        >
          gemini-3.5-flash-lite
        </span>

        <StatusIndicator status={status} compact />

        {showDeleteChat && (
          <button
            type="button"
            onClick={clearCurrentConversation}
            className="hidden items-center gap-1.5 rounded-lg border border-[#303030] bg-[#1E1E1E] px-2.5 py-1.5 text-xs font-medium text-[#A3A3A3] transition hover:border-[#EF4444]/40 hover:text-[#EF4444] sm:inline-flex"
            title="Delete current conversation"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete Chat</span>
          </button>
        )}

        <NotificationCenter />

        <button
          type="button"
          onClick={() => navigate('/settings')}
          className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border transition ${
            location.pathname === '/settings'
              ? 'border-[#10A37F]/60 bg-[#262626] text-[#10A37F]'
              : 'border-[#303030] bg-[#1E1E1E] text-[#A3A3A3] hover:bg-[#262626] hover:text-[#F5F5F5]'
          }`}
          aria-label="Open Settings"
          title="Settings"
        >
          <SettingsIcon className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
