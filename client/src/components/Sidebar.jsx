import {
  BarChart3,
  BellRing,
  Bot,
  Brain,
  CalendarDays,
  Camera,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  FileText,
  Home,
  LogOut,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Settings as SettingsIcon,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAssistant } from '../hooks/useAssistant';
import { useAuth } from '../hooks/useAuth';
import { formatMessageTime } from '../utils/dateFormatter';

function SidebarContent({ collapsed, isMobile = false }) {
  const navigate = useNavigate();
  const location = useLocation();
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
  const [searchQuery, setSearchQuery] = useState('');

  const handleLogout = async () => {
    setIsMobileMenuOpen(false);
    await logout();
    navigate('/login', { replace: true });
  };

  const currentVisionTab = new URLSearchParams(location.search).get('tab')?.toLowerCase() || 'image';

  const navItems = [
    { to: '/', label: 'Home', icon: Home, match: location.pathname === '/' },
    { to: '/tasks', label: 'Tasks', icon: CheckSquare, match: location.pathname === '/tasks' },
    { to: '/memory', label: 'Memory', icon: Brain, match: location.pathname === '/memory' },
    {
      to: '/vision',
      label: 'Vision',
      icon: Eye,
      match: location.pathname === '/vision' && (currentVisionTab === 'image' || currentVisionTab === 'screen'),
    },
    {
      to: '/vision?tab=document',
      label: 'Documents',
      icon: FileText,
      match: location.pathname === '/vision' && currentVisionTab === 'document',
    },
    {
      to: '/vision?tab=camera',
      label: 'Camera',
      icon: Camera,
      match: location.pathname === '/vision' && currentVisionTab === 'camera',
    },
    { to: '/agent', label: 'Agent', icon: Bot, match: location.pathname === '/agent' },
    { to: '/reminders', label: 'Reminders', icon: BellRing, match: location.pathname === '/reminders' },
    { to: '/planner', label: 'Planner', icon: CalendarDays, match: location.pathname === '/planner' },
    { to: '/productivity', label: 'Analytics', icon: BarChart3, match: location.pathname === '/productivity' },
    { to: '/history', label: 'History', icon: Clock, match: location.pathname === '/history' },
    { to: '/settings', label: 'Settings', icon: SettingsIcon, match: location.pathname === '/settings' },
  ];

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = Array.isArray(conversations) ? conversations : [];
    if (!q) return list.slice(0, 20);
    return list
      .filter(
        (conv) =>
          String(conv.title || '').toLowerCase().includes(q) ||
          String(conv.lastMessagePreview || '').toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [conversations, searchQuery]);

  const handleNewConversation = () => {
    startNewConversation();
    if (isMobile) setIsMobileMenuOpen(false);
    navigate('/');
  };

  const handleSelectConversation = (id) => {
    if (editingId === id) return;
    selectConversation(id);
    if (isMobile) setIsMobileMenuOpen(false);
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
    <div className="flex h-full flex-col bg-[#111111] text-[#F5F5F5]">
      {/* Brand & Collapse Header */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-[#303030] px-3">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#303030] bg-[#1E1E1E] text-[#10A37F]">
            <Sparkles className="h-4 w-4" />
          </div>

          {!collapsed && (
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold tracking-tight text-[#F5F5F5]">
                {settings.assistantName || 'J.A.R.V.I.S.'}
              </div>
              <div className="truncate text-[11px] text-[#737373]">AI Assistant</div>
            </div>
          )}
        </div>

        {isMobile ? (
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(false)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#A3A3A3] transition hover:bg-[#262626] hover:text-[#F5F5F5]"
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
            className="hidden h-8 w-8 items-center justify-center rounded-lg text-[#A3A3A3] transition hover:bg-[#262626] hover:text-[#F5F5F5] md:inline-flex"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        )}
      </div>

      {/* New Chat Button */}
      <div className="px-3 pt-3 pb-2">
        <button
          type="button"
          onClick={handleNewConversation}
          className={`flex w-full items-center gap-2.5 rounded-lg border border-[#303030] bg-[#1E1E1E] px-3 py-2 text-xs font-medium text-[#F5F5F5] transition hover:border-[#404040] hover:bg-[#262626] ${
            collapsed ? 'justify-center px-0' : ''
          }`}
          title="New conversation"
          aria-label="New conversation"
        >
          <Plus className="h-4 w-4 shrink-0 text-[#10A37F]" />
          {!collapsed && <span>New Chat</span>}
        </button>
      </div>

      {/* Independent Scroll Area: Workspace Navigation + Search + Recent Conversations */}
      <div className="jarvis-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pb-2">
        {/* Primary Navigation */}
        <nav className="space-y-0.5 py-1.5" aria-label="Main navigation">
          {!collapsed && (
            <div className="px-2.5 pb-1 text-[11px] font-medium text-[#737373]">
              Workspace
            </div>
          )}
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => isMobile && setIsMobileMenuOpen(false)}
                className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition ${
                  collapsed ? 'justify-center px-0' : ''
                } ${
                  item.match
                    ? 'bg-[#262626] text-[#F5F5F5]'
                    : 'text-[#A3A3A3] hover:bg-[#1E1E1E] hover:text-[#F5F5F5]'
                }`}
                title={collapsed ? item.label : undefined}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    item.match ? 'text-[#10A37F]' : 'text-[#A3A3A3]'
                  }`}
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Search + Recent Conversations */}
        <div className="mt-3 border-t border-[#262626] pt-3">
          {!collapsed && (
            <div className="mb-2 space-y-2 px-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#737373]">Recent Chats</span>
                <span className="font-mono text-[10px] text-[#737373]">{conversations.length}</span>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#737373]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search chats..."
                  aria-label="Search conversations"
                  className="w-full rounded-lg border border-[#303030] bg-[#171717] py-1.5 pr-7 pl-8 text-xs text-[#F5F5F5] placeholder:text-[#737373] focus:border-[#10A37F] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute top-1/2 right-2 -translate-y-1/2 text-[#737373] hover:text-[#F5F5F5]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="space-y-0.5">
            {isLoadingConversations ? (
              !collapsed && (
                <div className="px-2.5 py-2 text-xs text-[#737373]">Loading chats...</div>
              )
            ) : filteredConversations.length === 0 ? (
              !collapsed ? (
                <div className="rounded-lg border border-dashed border-[#303030] px-3 py-3 text-xs text-[#737373]">
                  {conversations.length === 0 ? 'No conversations yet' : 'No matching chats'}
                </div>
              ) : (
                <div
                  className="flex justify-center py-2 text-[#737373]"
                  title="No recent conversations"
                >
                  <MessageSquare className="h-4 w-4" />
                </div>
              )
            ) : (
              filteredConversations.map((conv) => {
                const isActive = conv.id === activeConversationId;
                const isEditing = editingId === conv.id;

                return (
                  <div
                    key={conv.id}
                    className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 transition ${
                      isActive
                        ? 'bg-[#262626] text-[#F5F5F5]'
                        : 'text-[#A3A3A3] hover:bg-[#1E1E1E] hover:text-[#F5F5F5]'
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
                          className="min-w-0 flex-1 rounded border border-[#10A37F] bg-[#171717] px-2 py-0.5 text-xs text-[#F5F5F5] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={(e) => commitRename(e, conv.id)}
                          className="rounded p-1 text-[#10A37F] hover:bg-[#262626]"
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
                          className={`flex min-w-0 flex-1 items-center gap-2 text-left ${
                            collapsed ? 'justify-center' : ''
                          }`}
                          title={conv.title}
                        >
                          <MessageSquare
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isActive ? 'text-[#10A37F]' : 'text-[#737373]'
                            }`}
                          />
                          {!collapsed && (
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[13px] font-medium">{conv.title}</div>
                              {formatMessageTime(conv.updatedAt) && (
                                <div className="text-[10px] text-[#737373]">
                                  {formatMessageTime(conv.updatedAt)}
                                </div>
                              )}
                            </div>
                          )}
                        </button>

                        {!collapsed && (
                          <div className="flex shrink-0 items-center gap-0.5 opacity-80 transition md:opacity-0 md:group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={(e) => beginRename(e, conv)}
                              className="rounded p-1 text-[#737373] hover:bg-[#303030] hover:text-[#F5F5F5]"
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
                              className="rounded p-1 text-[#737373] hover:bg-[#EF4444]/15 hover:text-[#EF4444]"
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
      </div>

      {/* User Profile Section */}
      <div className="mt-auto border-t border-[#303030] p-2.5">
        <div
          className={`flex items-center gap-2.5 rounded-lg px-2 py-2 transition hover:bg-[#1E1E1E] ${
            collapsed ? 'flex-col justify-center px-1' : ''
          }`}
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#303030] bg-[#262626] text-[#F5F5F5]">
            <User className="h-4 w-4 text-[#A3A3A3]" />
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-[#F5F5F5]">
                {user?.name || settings.operatorName}
              </div>
              <div className="truncate text-[11px] text-[#737373]">
                {user?.email || 'Authenticated'}
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#A3A3A3] transition hover:bg-[#262626] hover:text-[#EF4444]"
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
        className={`hidden h-full shrink-0 border-r border-[#303030] bg-[#111111] transition-[width] duration-200 md:block ${
          isSidebarCollapsed ? 'w-[68px]' : 'w-[260px]'
        }`}
      >
        <SidebarContent collapsed={isSidebarCollapsed} />
      </aside>

      {/* Mobile Drawer Overlay */}
      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            onClick={() => setIsMobileMenuOpen(false)}
            className="fixed inset-0 bg-black/70"
            aria-hidden="true"
          />
          <aside className="relative z-50 h-full w-[260px] max-w-[85vw] border-r border-[#303030] bg-[#111111] shadow-2xl">
            <SidebarContent collapsed={false} isMobile />
          </aside>
        </div>
      )}
    </>
  );
}
