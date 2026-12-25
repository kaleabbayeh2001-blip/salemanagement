import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, LogIn, Package2 } from 'lucide-react';
import api from '../../api/client';
import { useAuthStore } from '../../store/authStore';
import { AuthResponse, UserRole } from '../../types';

const DEMO_CREDENTIALS = [
  { label: 'General Manager',  email: 'gm@stika.com',    password: 'Password123!' },
  { label: 'Sales Person',     email: 'sp1@stika.com',   password: 'Password123!' },
  { label: 'Order Booker',     email: 'ob1@stika.com',   password: 'Password123!' },
  { label: 'Accountant',       email: 'acc@stika.com',   password: 'Password123!' },
  { label: 'Storekeeper',      email: 'store@stika.com', password: 'Password123!' },
  { label: 'System Admin',     email: 'admin@stika.com', password: 'stika#123456' },
];

const ROLE_HOME: Record<UserRole, string> = {
  GENERAL_MANAGER: '/dashboard',
  SALES_PERSON: '/sp/dashboard',
  ORDER_BOOKER: '/ob/dashboard',
  ACCOUNTANT: '/acc/dashboard',
  STOREKEEPER: '/store/dashboard',
  SYSTEM_ADMIN: '/dashboard',
};

export default function LoginPage() {
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAuth);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post<AuthResponse>('/auth/login', { email, password });
      setAuth(data.user, data.accessToken, data.refreshToken);
      navigate(ROLE_HOME[data.user.role]);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="flex-1 flex items-center justify-center p-4 relative overflow-hidden overflow-y-auto"
      style={{
        background: 'linear-gradient(135deg, #0F766E 0%, #115E59 40%, #134E4A 100%)',
      }}
    >
      {/* Decorative background circles */}
      <div
        className="absolute top-[-80px] right-[-80px] w-80 h-80 rounded-full opacity-10"
        style={{ backgroundColor: '#5EEAD4' }}
      />
      <div
        className="absolute bottom-[-100px] left-[-60px] w-96 h-96 rounded-full opacity-10"
        style={{ backgroundColor: '#99F6E4' }}
      />
      <div
        className="absolute top-1/2 left-[-120px] w-64 h-64 rounded-full opacity-5"
        style={{ backgroundColor: '#CCFBF1' }}
      />

      <div className="w-full max-w-md relative z-10">
        {/* Header */}
        <div className="text-center mb-8">
          <div
            className="inline-flex items-center justify-center w-20 h-20 rounded-3xl mb-5 shadow-2xl"
            style={{
              background: 'linear-gradient(145deg, #14B8A6, #0F766E)',
              boxShadow: '0 8px 32px rgba(20,184,166,0.4)',
            }}
          >
            <Package2 size={36} color="white" strokeWidth={1.8} />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white drop-shadow">
            Distribution Management System
          </h1>
        </div>

        {/* Card */}
        <div
          className="bg-white rounded-3xl shadow-2xl p-8"
          style={{ boxShadow: '0 24px 64px rgba(0,0,0,0.25)' }}
        >
          <div className="mb-6">
            <h2 className="text-gray-900 text-2xl font-bold">Welcome back</h2>
            <p className="text-gray-500 text-sm mt-1">Sign in to continue to your workspace</p>
          </div>

          {error && (
            <div className="mb-5 p-3 bg-red-50 border border-red-200 rounded-xl text-red-600 text-sm flex items-start gap-2">
              <span className="mt-0.5 shrink-0">⚠️</span>
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                Email address
              </label>
              <input
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="your.email@company.com"
                required
                autoComplete="email"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  className="input pr-10"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
                  onClick={() => setShowPass(!showPass)}
                >
                  {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-white font-semibold text-sm transition-all duration-200 mt-2 disabled:opacity-70 disabled:cursor-not-allowed"
              style={{
                background: loading
                  ? '#0F766E'
                  : 'linear-gradient(135deg, #14B8A6 0%, #0F766E 100%)',
                boxShadow: loading ? 'none' : '0 4px 16px rgba(15,118,110,0.4)',
              }}
            >
              {loading ? (
                <>
                  <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  Signing in...
                </>
              ) : (
                <>
                  <LogIn size={16} />
                  Sign In
                </>
              )}
            </button>
          </form>

          {/* Demo credentials */}
          <div className="mt-6 pt-5 border-t border-gray-100">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">
              Demo Accounts — click to login instantly
            </p>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_CREDENTIALS.map((cred) => (
                <button
                  key={cred.email}
                  type="button"
                  onClick={async () => {
                    setEmail(cred.email);
                    setPassword(cred.password);
                    setError('');
                    setLoading(true);
                    try {
                      const { data } = await api.post<AuthResponse>('/auth/login', {
                        email: cred.email,
                        password: cred.password,
                      });
                      setAuth(data.user, data.accessToken, data.refreshToken);
                      navigate(ROLE_HOME[data.user.role]);
                    } catch (err: any) {
                      setError(err.response?.data?.error || 'Login failed.');
                    } finally {
                      setLoading(false);
                    }
                  }}
                  className="text-left px-3 py-2.5 rounded-xl border-2 border-gray-200 hover:border-teal-500 hover:bg-teal-50 active:scale-95 transition-all duration-150 group"
                >
                  <span className="block text-xs font-bold text-gray-800 leading-tight group-hover:text-teal-700">
                    {cred.label}
                  </span>
                  <span className="block text-[11px] text-gray-400 truncate mt-0.5">{cred.email}</span>
                  <span className="block text-[10px] text-teal-500 font-semibold mt-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    Click to login →
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>


      </div>
    </div>
  );
}
