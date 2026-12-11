import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Header from './components/Header';
import ProtectedRoute from './components/ProtectedRoute';
import Settings from './components/Settings';
import Sidebar from './components/Sidebar';
import ToastContainer from './components/ToastContainer';
import { AssistantProvider } from './context/AssistantContext';
import { AuthProvider } from './context/AuthContext';
import { useAssistant } from './hooks/useAssistant';
import { useAuth } from './hooks/useAuth';
import AgentPage from './pages/AgentPage';
import HistoryPage from './pages/HistoryPage';
import HomePage from './pages/HomePage';
import LoginPage from './pages/LoginPage';
import MemoryPage from './pages/MemoryPage';
import PlannerPage from './pages/PlannerPage';
import ProductivityPage from './pages/ProductivityPage';
import RegisterPage from './pages/RegisterPage';
import RemindersPage from './pages/RemindersPage';
import TasksPage from './pages/TasksPage';
import VisionPage from './pages/VisionPage';

function PublicOnlyRoute({ children }) {
  const { isAuthenticated } = useAuth();
  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }
  return children;
}

function DashboardShell() {
  const { settings } = useAssistant();

  return (
    <div className="relative flex h-dvh w-full overflow-hidden bg-[#03060f] text-slate-100">
      {/* Ambient Radial Lighting */}
      <div
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background:
            'radial-gradient(circle at 60% 25%, rgba(0, 229, 255, 0.08), transparent 45%), radial-gradient(circle at 20% 80%, rgba(37, 99, 235, 0.09), transparent 50%)',
        }}
      />

      {/* Optional Tactical HUD Grid */}
      {settings.showHudGrid && (
        <div className="hud-grid-bg pointer-events-none fixed inset-0 z-0 opacity-80" />
      )}

      {/* Navigation Sidebar */}
      <div className="relative z-10 flex h-full shrink-0">
        <Sidebar />
      </div>

      {/* Main Content Area */}
      <div className="relative z-10 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <Header />
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/agent" element={<AgentPage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/reminders" element={<RemindersPage />} />
            <Route path="/planner" element={<PlannerPage />} />
            <Route path="/productivity" element={<ProductivityPage />} />
            <Route path="/vision" element={<VisionPage />} />
            <Route path="/memory" element={<MemoryPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
      <ToastContainer />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route
            path="/login"
            element={
              <PublicOnlyRoute>
                <LoginPage />
              </PublicOnlyRoute>
            }
          />
          <Route
            path="/register"
            element={
              <PublicOnlyRoute>
                <RegisterPage />
              </PublicOnlyRoute>
            }
          />
          <Route
            path="/*"
            element={
              <ProtectedRoute>
                <AssistantProvider>
                  <DashboardShell />
                </AssistantProvider>
              </ProtectedRoute>
            }
          />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
