import { useState } from 'react';
import { X } from 'lucide-react';
import {
  friendlyAuthError,
  registerWithEmail,
  sendResetEmail,
  signInWithEmail,
  signInWithGoogle,
} from '../lib/firebase';

type AuthMode = 'login' | 'register' | 'reset';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function AuthModal({ open, onClose, onSuccess }: AuthModalProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  if (!open) return null;

  const resetMessages = () => {
    setErrorMsg('');
    setInfoMsg('');
  };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    resetMessages();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!email.trim()) {
      setErrorMsg('Please enter your email address.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password);
        onSuccess('Signed in successfully.');
        onClose();
      } else if (mode === 'register') {
        if (!displayName.trim()) {
          setErrorMsg('Please enter your full name.');
          setLoading(false);
          return;
        }
        if (password.length < 6) {
          setErrorMsg('Password must be at least 6 characters long.');
          setLoading(false);
          return;
        }
        if (password !== confirmPassword) {
          setErrorMsg('Passwords do not match.');
          setLoading(false);
          return;
        }
        await registerWithEmail(displayName, email, password);
        onSuccess('Account created! Please check your email to verify your address.');
        onClose();
      } else {
        await sendResetEmail(email);
        setInfoMsg('Password reset link sent. Check your inbox (and spam folder).');
      }
    } catch (error) {
      setErrorMsg(friendlyAuthError(error));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    resetMessages();
    setLoading(true);
    try {
      await signInWithGoogle();
      onSuccess('Signed in with Google.');
      onClose();
    } catch (error) {
      setErrorMsg(friendlyAuthError(error));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 shadow-lg">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="auth-modal-title" className="text-lg font-semibold text-slate-900">
              {mode === 'login'
                ? 'Sign In to SeatFlow'
                : mode === 'register'
                ? 'Create Staff Account'
                : 'Reset Password'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {mode === 'login'
                ? 'Sync exam sessions, faculty rosters, and published QR links to the cloud.'
                : mode === 'register'
                ? 'Register your exam cell staff account.'
                : 'Enter your email to receive a password reset link.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-900 rounded"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        {mode !== 'reset' && (
          <div className="mt-4 grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`py-1.5 text-xs font-medium rounded ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`py-1.5 text-xs font-medium rounded ${
                mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Register
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="mt-4 px-3 py-2 text-xs text-red-900 bg-red-50 border border-red-200 rounded-md">
            {errorMsg}
          </div>
        )}
        {infoMsg && (
          <div className="mt-4 px-3 py-2 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-md">
            {infoMsg}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3.5">
          {mode === 'register' && (
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Full Name</span>
              <input
                type="text"
                required
                maxLength={100}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Dr. A. Prakash"
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </label>
          )}

          <label className="block">
            <span className="text-xs font-medium text-slate-600">Email Address</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="staff@college.edu"
              className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
          </label>

          {mode !== 'reset' && (
            <label className="block">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">Password</span>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    className="text-xs font-medium text-blue-800 hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <input
                type="password"
                required
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </label>
          )}

          {mode === 'register' && (
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Confirm Password</span>
              <input
                type="password"
                required
                autoComplete="new-password"
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </label>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 text-sm font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50"
          >
            {loading
              ? 'Please wait...'
              : mode === 'login'
              ? 'Sign In'
              : mode === 'register'
              ? 'Create Account'
              : 'Send Reset Link'}
          </button>
        </form>

        {mode === 'reset' ? (
          <button
            type="button"
            onClick={() => switchMode('login')}
            className="mt-4 w-full text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            Back to Sign In
          </button>
        ) : (
          <>
            <div className="my-4 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200" />
              <span className="text-xs text-slate-400">or</span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleGoogle()}
              className="w-full py-2.5 px-4 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
              </svg>
              Continue with Google
            </button>
          </>
        )}
      </div>
    </div>
  );
}
