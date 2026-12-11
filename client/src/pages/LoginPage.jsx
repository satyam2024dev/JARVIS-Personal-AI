import { motion } from 'framer-motion';
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AssistantOrb from '../components/AssistantOrb';
import { useAuth } from '../hooks/useAuth';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const redirectTo = location.state?.from?.pathname || '/';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setIsSubmitting(true);
    try {
      await login({ email: cleanEmail, password });
      navigate(redirectTo, { replace: true });
    } catch (err) {
      const msg =
        err?.response?.data?.message ||
        'Unable to sign in. Please verify your credentials and backend connection.';
      setError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-dvh w-full items-center justify-center overflow-x-hidden overflow-y-auto bg-[#171717] px-4 py-8 text-[#F5F5F5]">
      <div className="hud-grid-bg pointer-events-none fixed inset-0 z-0 opacity-40" />

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="relative z-10 w-full max-w-md rounded-2xl border border-[#303030] bg-[#1E1E1E] p-6 shadow-[0_12px_40px_rgba(0,0,0,0.45)] sm:p-8"
      >
        <div className="flex flex-col items-center text-center">
          <AssistantOrb size="md" status={isSubmitting ? 'THINKING' : 'ONLINE'} />
          <div className="mt-4 text-[11px] font-medium tracking-wider text-[#10A37F] uppercase">
            Operator Authentication
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#F5F5F5]">
            J.A.R.V.I.S.
          </h1>
          <p className="mt-1.5 text-sm text-[#A3A3A3]">
            Sign in to access your command workspace.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-red-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          <div>
            <label
              htmlFor="login-email"
              className="mb-1.5 block text-xs font-medium text-[#A3A3A3]"
            >
              Email Address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#737373]" />
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operator@jarvis.local"
                className="w-full rounded-xl border border-[#303030] bg-[#171717] py-2.5 pr-3.5 pl-10 text-sm text-[#F5F5F5] placeholder:text-[#737373] transition focus:border-[#10A37F] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="mb-1.5 block text-xs font-medium text-[#A3A3A3]"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#737373]" />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-xl border border-[#303030] bg-[#171717] py-2.5 pr-10 pl-10 text-sm text-[#F5F5F5] placeholder:text-[#737373] transition focus:border-[#10A37F] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute top-1/2 right-3 -translate-y-1/2 text-[#737373] transition hover:text-[#F5F5F5]"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#10A37F] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#0E8F70] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span>{isSubmitting ? 'Authenticating...' : 'Initialize Session'}</span>
            {!isSubmitting && <ArrowRight className="h-4 w-4" />}
          </button>
        </form>

        <div className="mt-6 border-t border-[#303030] pt-4 text-center text-xs text-[#A3A3A3]">
          New operator?{' '}
          <Link
            to="/register"
            className="font-medium text-[#10A37F] transition hover:text-[#0E8F70] hover:underline"
          >
            Create an account
          </Link>
        </div>
      </motion.div>
    </div>
  );
}
