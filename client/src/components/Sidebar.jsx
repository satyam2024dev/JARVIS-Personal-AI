import { AnimatePresence, motion } from 'framer-motion';
import {
  BarChart3,
  BellRing,
  Bot,
  Brain,
  CalendarDays,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  Eye,
  Home,
  LogOut,
  MessageSquare,
  Pencil,
  Plus,
  Settings as SettingsIcon,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAssistant } from '../hooks/useAssistant';
import { useAuth } from '../hooks/useAuth';
import { formatMessageTime } from '../utils/dateFormatter';

function SidebarContent({ collapsed, isMobile = false }) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const {
    settings,
    conversations,
    activeConversationId,
    isLoadingConversations,
    startNewConversation,
    selectConversation,
    renameConversation,
    deleteConversation,
    isSidebarCollapsed,
    setIsSidebarCollapsed,
    setIsMobileMenuOpen,
  } = useAssistant();

  const [editingId, setEditingId] = useState(null);
  const [editingTitle, setEditingTitle] = useState('');

  const handleLogout = async () => {
    setIsMobileMenuOpen(false);
    await logout();
    navigate('/login', { replace: true });
  };

  const navItems = [
    { to: '/', label: 'Home', icon: Home },
    { to: '/agent', label: 'Agent', icon: Bot },
    { to: '/tasks', label: 'Tasks', icon: CheckSquare },
    { to: '/reminders', label: 'Reminders', icon: BellRing },
    { to: '/planner', label: 'Planner', icon: CalendarDays },
    { to: '/productivity', label: 'Analytics', icon: BarChart3 },
    { to: '/vision', label: 'Vision', icon: Eye },
    { to: '/memory', label: 'Memory', icon: Brain },
    { to: '/history', label: 'History', icon: Clock },
    { to: '/settings', label: 'Settings', icon: SettingsIcon },
  ];

  const handleNewConversation = () => {
    startNewConversation();
    navigate('/');
  };

  const handleSelectConversation = (id) => {
    if (editingId === id) return;
    selectConversation(id);
    navigate('/');
  };

  const beginRename = (e, conv) => {
    e.stopPropagation();
    setEditingId(conv.id);
    setEditingTitle(conv.title);
  };

  const commitRename = async (e, id) => {
    if (e) e.stopPropagation();
    if (editingTitle.trim()) {
      await renameConversation(id, editingTitle);
    }
    setEditingId(null);
    setEditingTitle('');
  };

  const cancelRename = (e) => {
    if (e) e.stopPropagation();
    setEditingId(null);
    setEditingTitle('');
  };

  return (
    <div className="flex h-full flex-col bg-[#050a18]/95 text-slate-200 backdrop-blur-2xl">
      {/* Brand & Collapse Header */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-cyan-400/12 px-3.5">
        <div className="flex items-center gap-3 overflow-hidden">
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-400/40 bg-gradient-to-br from-cyan-500/20 to-blue-600/20 text-cyan-300 shadow-[0_0_20px_rgba(0,229,255,0.22)]">
            <Cpu className="h-5 w-5" />
            <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-cyan-400 shadow-[0_0_8px_#00e5ff]" />
          </div>

          {!collapsed && (
            <div className="min-w-0">
              <div className="truncate font-display text-base font-bold tracking-[0.2em] text-white uppercase">
                {settings.assistantName}
              </div>
              <div className="truncate font-mono text-[10px] tracking-widest text-cyan-400/80 uppercase">
                Personal AI Core
              </div>
            </div>
          )}
        </div>

        {isMobile ? (
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(false)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-slate-400 transition hover:border-cyan-400/40 hover:text-white"
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
            className="hidden h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-slate-400 transition hover:border-cyan-400/40 hover:bg-cyan-500/10 hover:text-cyan-200 md:inline-flex"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        )}
      </div>

      {/* New Conversation Button */}
      <div className="p-3">
        <button
          type="button"
          onClick={handleNewConversation}
          className={`group flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-400/35 bg-gradient-to-r from-cyan-500/15 to-blue-600/20 px-3 py-2.5 text-sm font-medium text-cyan-100 shadow-[0_0_20px_rgba(0,229,255,0.12)] transition hover:border-cyan-300/60 hover:from-cyan-500/25 hover:to-blue-600/30 hover:shadow-[0_0_24px_rgba(0,229,255,0.22)] ${
            collapsed ? 'px-0' : ''
          }`}
          title="New conversation"
        >
          <Plus className="h-4 w-4 shrink-0 text-cyan-300 transition-transform group-hover:rotate-90" />
          {!collapsed && <span>New Conversation</span>}
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="space-y-1 px-3" aria-label="Main navigation">
        {!collapsed && (
          <div className="px-2 pb-1 font-mono text-[10px] tracking-[0.18em] text-slate-500 uppercase">
            Navigation
          </div>
        )}
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => isMobile && setIsMobileMenuOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  collapsed ? 'justify-center px-0' : ''
                } ${
                  isActive
                    ? 'border border-cyan-400/30 bg-cyan-500/12 text-cyan-200 shadow-[inset_0_0_16px_rgba(0,229,255,0.08)]'
                    : 'border border-transparent text-slate-400 hover:bg-white/5 hover:text-slate-100'
                }`
              }
              title={collapsed ? item.label : undefined}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span>{item.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      {/* Recent Conversations Section */}
      <div className="mt-5 flex min-h-0 flex-1 flex-col px-3">
        {!collapsed && (
          <div className="flex items-center justify-between px-2 pb-2">
            <span className="font-mono text-[10px] tracking-[0.18em] text-slate-500 uppercase">
              Recent Conversations
            </span>
            <span className="font-mono text-[10px] text-slate-500">{conversations.length}</span>
          </div>
        )}

        <div className="jarvis-scroll flex-1 space-y-1.5 overflow-y-auto pr-1">
          {isLoadingConversations ? (
            !collapsed && (
              <div className="px-2 py-3 font-mono text-[11px] text-slate-500">
                Syncing sessions...
              </div>
            )
          ) : conversations.length === 0 ? (
            !collapsed ? (
              <div className="rounded-xl border border-dashed border-cyan-400/15 bg-slate-950/40 p-3.5 text-left">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                  <MessageSquare className="h-3.5 w-3.5 text-cyan-400/70" />
                  No recent sessions
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                  Start a conversation with {settings.assistantName} to save sessions to your
                  account.
                </p>
              </div>
            ) : (
              <div
                className="flex justify-center py-3 text-slate-600"
                title="No recent conversations"
              >
                <MessageSquare className="h-4 w-4" />
              </div>
            )
          ) : (
            conversations.slice(0, 15).map((conv) => {
              const isActive = conv.id === activeConversationId;
              const isEditing = editingId === conv.id;
              const count = conv.messageCount ?? conv.messages?.length ?? 0;

              return (
                <div
                  key={conv.id}
                  className={`group flex items-center gap-1.5 rounded-xl border px-2.5 py-2 transition ${
                    isActive
                      ? 'border-cyan-400/35 bg-cyan-500/12 text-cyan-100'
                      : 'border-transparent bg-white/[0.02] text-slate-400 hover:border-white/10 hover:bg-white/[0.05] hover:text-slate-200'
                  } ${collapsed ? 'justify-center px-0' : ''}`}
                >
                  {isEditing && !collapsed ? (
                    <div className="flex min-w-0 flex-1 items-center gap-1">
                      <input
                        type="text"
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRename(e, conv.id);
                          if (e.key === 'Escape') cancelRename(e);
                        }}
                        autoFocus
                        maxLength={120}
                        className="min-w-0 flex-1 rounded border border-cyan-400/45 bg-slate-950 px-2 py-0.5 text-xs text-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={(e) => commitRename(e, conv.id)}
                        className="rounded p-1 text-cyan-300 hover:bg-cyan-500/20"
                        aria-label="Save title"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleSelectConversation(conv.id)}
                        className={`flex min-w-0 flex-1 items-center gap-2.5 text-left ${
                          collapsed ? 'justify-center' : ''
                        }`}
                        title={conv.title}
                      >
                        <MessageSquare
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isActive ? 'text-cyan-300' : 'text-slate-500'
                          }`}
                        />
                        {!collapsed && (
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium">{conv.title}</div>
                            <div className="font-mono text-[10px] text-slate-500">
                              {formatMessageTime(conv.updatedAt) ? `${formatMessageTime(conv.updatedAt)} · ` : ''}
                              {count} msgs
                            </div>
                          </div>
                        )}
                      </button>

                      {!collapsed && (
                        <div className="flex shrink-0 items-center gap-0.5 opacity-75 transition md:opacity-0 md:group-hover:opacity-100">
                          <button
                            type="button"
                            onClick={(e) => beginRename(e, conv)}
                            className="rounded-md p-1 text-slate-400 hover:bg-cyan-500/15 hover:text-cyan-200"
                            aria-label={`Rename conversation ${conv.title}`}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteConversation(conv.id);
                            }}
                            className="rounded-md p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                            aria-label={`Delete conversation ${conv.title}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* User Profile Section */}
      <div className="mt-auto border-t border-cyan-400/12 p-3">
        <div
          className={`flex items-center gap-2.5 rounded-xl border border-white/8 bg-slate-900/50 p-2.5 ${
            collapsed ? 'flex-col justify-center p-2' : ''
          }`}
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-cyan-400/35 bg-gradient-to-br from-cyan-500/20 to-blue-700/30 text-cyan-200">
            <User className="h-4 w-4" />
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-slate-100">
                {user?.name || settings.operatorName}
              </div>
              <div className="truncate font-mono text-[10px] text-cyan-400/80">
                {user?.email || 'Authenticated Session'}
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 text-slate-400 transition hover:border-rose-400/45 hover:bg-rose-500/15 hover:text-rose-200"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Sidebar() {
  const { isSidebarCollapsed, isMobileMenuOpen, setIsMobileMenuOpen } = useAssistant();

  return (
    <>
      {/* Desktop & Tablet Sidebar */}
      <aside
        className={`hidden h-full shrink-0 border-r border-cyan-400/12 transition-all duration-300 md:block ${
          isSidebarCollapsed ? 'w-20' : 'w-60 lg:w-72'
        }`}
      >
        <SidebarContent collapsed={isSidebarCollapsed} />
      </aside>

      {/* Mobile Drawer Overlay */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <div className="fixed inset-0 z-40 flex md:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMobileMenuOpen(false)}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 320, damping: 32 }}
              className="relative z-50 h-full w-72 max-w-[84vw] border-r border-cyan-400/20 shadow-2xl"
            >
              <SidebarContent collapsed={false} isMobile />
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
