import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  User,
  AlertCircle,
} from 'lucide-react';
import {
  EngineUser,
  hasRegisteredUsers,
  loginEngineUser,
  registerEngineUser,
} from '../engine/authStorage';
import { HeroCastleBackdrop, PixelLogoMark } from './ProjectArtwork';
import { LegalDoc, LegalModal } from './LegalModal';

interface AuthScreenProps {
  initialUser?: EngineUser | null;
  onAuthenticated: (user: EngineUser) => void;
}

type AuthMode = 'login' | 'register';

export const AuthScreen: React.FC<AuthScreenProps> = ({
  initialUser,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<AuthMode>(() =>
    hasRegisteredUsers() ? 'login' : 'register'
  );
  const [name, setName] = useState('');
  const [studio, setStudio] = useState('');
  const [email, setEmail] = useState(initialUser?.email ?? '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDoc | null>(null);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setPassword('');
    setConfirmPassword('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'register') {
      if (password !== confirmPassword) {
        setError('As senhas digitadas não coincidem.');
        return;
      }
      setSubmitting(true);
      try {
        const result = await registerEngineUser({
          name,
          studio,
          email,
          password,
        });
        if (result.ok === false) {
          setError(result.error);
          return;
        }
        onAuthenticated(result.user);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      const result = await loginEngineUser({ email, password });
      if (result.ok === false) {
        setError(result.error);
        return;
      }
      onAuthenticated(result.user);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="h-[100dvh] w-full bg-[#050507] text-zinc-100 overflow-x-hidden overflow-y-auto lg:overflow-hidden pt-safe pb-safe">
      <div className="min-h-full lg:h-full w-full flex flex-col overflow-hidden">
        {/* Top Window Chrome Bar matching Pixel Studio Pictures shell */}
        <header className="h-11 sm:h-10 px-4 bg-[#060608] border-b border-white/10 flex items-center justify-between gap-2 shrink-0 select-none">
          <div className="flex items-center gap-2.5 min-w-0">
            <PixelLogoMark className="w-4 h-4 text-white shrink-0" />
            <span className="font-display text-xs font-semibold text-zinc-200 tracking-tight truncate">
              Pixel Studio Pictures
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline text-[11px] text-zinc-500">
              Autenticação · Login Permanente
            </span>
          </div>
        </header>

        {/* Responsive 2-column stage (Desktop) / Single-column touch stage (Mobile) */}
        <div className="flex-1 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
          {/* Left Atmospheric Brand Panel */}
          <section className="hidden lg:flex flex-1 relative bg-[#050507] overflow-hidden flex-col justify-between p-10 lg:p-14">
            <div className="absolute inset-0 opacity-50">
              <HeroCastleBackdrop />
            </div>
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(125deg, rgba(5,5,7,0.96) 0%, rgba(5,5,7,0.86) 52%, rgba(5,5,7,0.58) 100%)',
              }}
            />

            {/* Subtle architectural grid lines */}
            <div
              className="absolute inset-0 pointer-events-none opacity-25"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)',
                backgroundSize: '48px 48px',
              }}
            />

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: 'easeOut' }}
              className="relative z-10 flex items-center gap-4"
            >
              <div className="w-12 h-12 rounded-xl bg-white/6 border border-white/15 flex items-center justify-center">
                <PixelLogoMark className="w-7 h-7 text-white" />
              </div>
              <div>
                <div className="font-display text-sm font-bold tracking-[0.22em] text-white">
                  PIXEL STUDIO PICTURES
                </div>
                <div className="text-xs text-zinc-400">
                  Estúdio Profissional 2D & 3D
                </div>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.08, ease: 'easeOut' }}
              className="relative z-10 max-w-xl space-y-5"
            >
              <h1 className="font-display text-4xl lg:text-5xl font-bold tracking-tight text-white leading-[1.08]">
                Construa mundos reais com pipeline gráfico Forward+.
              </h1>
              <p className="text-sm lg:text-base text-zinc-300 leading-relaxed max-w-lg">
                Acesse seus projetos locais, importe modelos FBX, OBJ, GLTF e
                GLB, edite materiais PBR e teste física e scripts C# e
                JavaScript em tempo real.
              </p>

              <div className="pt-2 grid grid-cols-2 gap-x-8 gap-y-3 border-t border-white/10 text-xs text-zinc-300">
                <div>
                  <span className="text-white font-medium">Renderização GPU</span>
                  <span className="text-zinc-500"> · WebGL2 & PBR</span>
                </div>
                <div>
                  <span className="text-white font-medium">Modelos 3D</span>
                  <span className="text-zinc-500"> · FBX, OBJ, GLTF, GLB</span>
                </div>
                <div>
                  <span className="text-white font-medium">Física Integrada</span>
                  <span className="text-zinc-500"> · AABB & Esfera</span>
                </div>
                <div>
                  <span className="text-white font-medium">Programação</span>
                  <span className="text-zinc-500"> · C# & JavaScript</span>
                </div>
              </div>
            </motion.div>

            <div className="relative z-10 flex items-center justify-between text-[11px] text-zinc-500 border-t border-white/10 pt-4">
              <span>Pixel Studio Pictures · Arquitetura Horizontal</span>
              <span className="font-mono-tabular">v2.4 · Forward+</span>
            </div>
          </section>

          {/* Right Auth Form Column */}
          <aside className="flex-1 lg:flex-none w-full lg:w-[460px] shrink-0 bg-[#070709] lg:border-l border-white/10 flex flex-col justify-center px-5 sm:px-10 py-6 sm:py-8 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.4, ease: 'easeOut' }}
              className="w-full max-w-md mx-auto space-y-5 sm:space-y-6"
            >
              <div className="flex lg:hidden items-center gap-3 pb-2 border-b border-white/10">
                <div className="w-10 h-10 rounded-xl bg-white/8 border border-white/15 flex items-center justify-center shrink-0">
                  <PixelLogoMark className="w-6 h-6 text-white" />
                </div>
                <div>
                  <div className="font-display text-sm font-bold tracking-[0.18em] text-white">
                    PIXEL STUDIO PICTURES
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Versão Mobile & PC · Forward+
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
                  {mode === 'login' ? 'Entrar na sua conta' : 'Criar nova conta'}
                </h2>
                <p className="text-xs text-zinc-400">
                  {mode === 'login'
                    ? 'Seu login fica salvo para não perder seus projetos.'
                    : 'Cadastre seu perfil de desenvolvedor para iniciar seus jogos.'}
                </p>
              </div>

              {/* Segmented Auth Mode Switcher */}
              <div className="grid grid-cols-2 p-1 rounded-lg bg-[#0B0B0E] border border-white/12">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className={`h-11 lg:h-9 rounded-md text-xs transition-colors cursor-pointer ${
                    mode === 'login'
                      ? 'bg-white text-[#070709] font-semibold'
                      : 'text-zinc-400 hover:text-white font-medium'
                  }`}
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className={`h-11 lg:h-9 rounded-md text-xs transition-colors cursor-pointer ${
                    mode === 'register'
                      ? 'bg-white text-[#070709] font-semibold'
                      : 'text-zinc-400 hover:text-white font-medium'
                  }`}
                >
                  Cadastro
                </button>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/35 text-xs text-red-200 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'register' && (
                  <>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-zinc-300">
                        Nome completo
                      </span>
                      <div className="relative">
                        <User className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          required
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Ex: Lucas Andrade"
                          className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#0B0B0E] border border-white/12 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-white/35"
                        />
                      </div>
                    </label>

                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-zinc-300">
                        Estúdio ou Equipe{' '}
                        <span className="text-zinc-500 font-normal">
                          (opcional)
                        </span>
                      </span>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={studio}
                          onChange={(e) => setStudio(e.target.value)}
                          placeholder="Ex: Vertex Interactive"
                          className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#0B0B0E] border border-white/12 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-white/35"
                        />
                      </div>
                    </label>
                  </>
                )}

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-zinc-300">
                    E-mail
                  </span>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="voce@estudio.com"
                      className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#0B0B0E] border border-white/12 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-white/35"
                    />
                  </div>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-zinc-300">
                    Senha
                  </span>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        mode === 'register'
                          ? 'Mínimo 6 caracteres'
                          : 'Digite sua senha'
                      }
                      className="w-full h-10 pl-9 pr-10 rounded-lg bg-[#0B0B0E] border border-white/12 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-white/35"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={
                        showPassword ? 'Ocultar senha' : 'Mostrar senha'
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </label>

                {mode === 'register' && (
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-zinc-300">
                      Confirmar senha
                    </span>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repita a senha"
                        className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#0B0B0E] border border-white/12 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-white/35"
                      />
                    </div>
                  </label>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 lg:h-10 mt-2 rounded-lg bg-white text-[#070709] text-sm font-semibold hover:bg-zinc-200 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>
                    {submitting
                      ? 'Validando...'
                      : mode === 'login'
                      ? 'Entrar na Pixel Studio Pictures'
                      : 'Criar Conta e Entrar'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="pt-4 border-t border-white/10 text-xs text-zinc-400 flex items-center justify-between">
                <span>
                  {mode === 'login'
                    ? 'Ainda não possui conta?'
                    : 'Já possui uma conta?'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    switchMode(mode === 'login' ? 'register' : 'login')
                  }
                  className="text-white font-semibold hover:underline cursor-pointer"
                >
                  {mode === 'login' ? 'Fazer Cadastro' : 'Ir para Login'}
                </button>
              </div>

              <div className="flex items-center justify-center gap-3 text-[11px] text-zinc-500">
                <button
                  type="button"
                  onClick={() => setLegalDoc('terms')}
                  className="hover:text-zinc-200 hover:underline cursor-pointer"
                >
                  Termos de Uso
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setLegalDoc('privacy')}
                  className="hover:text-zinc-200 hover:underline cursor-pointer"
                >
                  Política de Privacidade
                </button>
              </div>
            </motion.div>
          </aside>
        </div>
      </div>
      <LegalModal
        open={legalDoc !== null}
        initialDoc={legalDoc ?? 'terms'}
        onClose={() => setLegalDoc(null)}
      />
    </div>
  );
};
