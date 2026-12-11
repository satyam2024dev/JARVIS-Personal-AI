import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import AssistantOrb from './AssistantOrb';

export default function ProtectedRoute({ children }) {
  const { isAuthenticated, isAuthLoading } = useAuth();
  const location = useLocation();

  if (isAuthLoading) {
    return (
      <div className="relative flex h-dvh w-full flex-col items-center justify-center overflow-hidden bg-[#03060f] px-4 text-slate-100">
        <div className="hud-grid-bg pointer-events-none fixed inset-0 z-0 opacity-75" />
        <div className="relative z-10 flex flex-col items-center gap-5 text-center">
          <AssistantOrb size="md" status="THINKING" />
          <div>
            <p className="font-display text-xl font-bold tracking-[0.2em] text-white uppercase">
              Verifying Security Clearance
            </p>
            <p className="mt-1 font-mono text-xs tracking-wider text-cyan-300/80 uppercase">
              Authenticating Session Token...
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return children;
}
