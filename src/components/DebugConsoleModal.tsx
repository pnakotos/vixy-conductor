import React, { useState } from 'react';
import { DriverProfile } from '../types';
import { buildDiagnostics, DiagnosticResult } from '../services/diagnostics';
import {
  Bug,
  X,
  Play,
  Loader2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';

interface DebugConsoleModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: DriverProfile;
  driverPosition: { lat: number; lng: number };
}

const STATUS_ICON: Record<string, React.ReactNode> = {
  idle: <span className="w-2 h-2 rounded-full bg-zinc-600" />,
  running: <Loader2 className="w-4 h-4 text-purple-400 animate-spin" />,
  success: <CheckCircle2 className="w-4 h-4 text-emerald-400" />,
  warning: <AlertTriangle className="w-4 h-4 text-amber-400" />,
  error: <XCircle className="w-4 h-4 text-red-400" />,
};

export const DebugConsoleModal: React.FC<DebugConsoleModalProps> = ({
  isOpen,
  onClose,
  profile,
  driverPosition,
}) => {
  const [results, setResults] = useState<DiagnosticResult[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (!isOpen) return null;

  const runAll = async () => {
    setIsRunning(true);
    const tests = buildDiagnostics(profile, driverPosition);
    setResults(tests.map((t) => ({
      id: t.id, label: t.label, description: t.description, method: t.method, endpoint: t.endpoint,
      status: 'running', message: 'Ejecutando…',
    })));

    for (const test of tests) {
      const outcome = await test.run();
      setResults((prev) => prev.map((r) => (r.id === test.id ? { ...r, ...outcome } : r)));
    }

    setIsRunning(false);
  };

  const successCount = results.filter((r) => r.status === 'success').length;
  const errorCount = results.filter((r) => r.status === 'error').length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-fade-in">
      <div className="bg-zinc-950 border border-cyan-900/80 rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden ring-1 ring-cyan-500/30">

        {/* Header */}
        <div className="p-4 sm:p-5 bg-gradient-to-r from-cyan-950 via-zinc-900 to-zinc-950 border-b border-cyan-900/60 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-cyan-600 to-emerald-600 flex items-center justify-center text-white shadow-lg ring-1 ring-cyan-400/40">
              <Bug className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-white tracking-tight">Consola de Depuración</h3>
              <p className="text-xs text-zinc-400">Verifica en vivo la conexión real con vhixy.site y el envío de solicitudes</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl bg-zinc-900 text-zinc-400 hover:text-white hover:bg-zinc-800 border border-zinc-800 transition-all">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-zinc-400">
              {results.length === 0
                ? 'Presiona "Ejecutar Diagnóstico" para probar cada canal real de la app.'
                : `${successCount} OK · ${errorCount} con error de ${results.length} pruebas`}
            </div>
            <button
              onClick={runAll}
              disabled={isRunning}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white font-extrabold text-xs shadow-lg transition-all flex items-center gap-1.5 disabled:opacity-60"
            >
              {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isRunning ? 'Ejecutando…' : 'Ejecutar Diagnóstico'}</span>
            </button>
          </div>

          <div className="space-y-2">
            {results.map((r) => (
              <div key={r.id} className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
                <button
                  className="w-full p-3 flex items-center gap-3 text-left"
                  onClick={() => setExpandedId((prev) => (prev === r.id ? null : r.id))}
                >
                  <span className="shrink-0">{STATUS_ICON[r.status] || STATUS_ICON.idle}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-white truncate">{r.label}</span>
                      <span className="text-[10px] font-mono text-zinc-500 shrink-0">{r.method}</span>
                    </div>
                    <p className="text-[11px] text-zinc-400 truncate">{r.message}</p>
                  </div>
                  {typeof r.latencyMs === 'number' && (
                    <span className="text-[10px] font-mono text-zinc-500 shrink-0">{r.latencyMs}ms</span>
                  )}
                  {typeof r.httpStatus === 'number' && r.httpStatus > 0 && (
                    <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0 ${r.status === 'success' ? 'bg-emerald-950 text-emerald-300' : 'bg-red-950 text-red-300'}`}>
                      HTTP {r.httpStatus}
                    </span>
                  )}
                  {expandedId === r.id ? <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" /> : <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />}
                </button>

                {expandedId === r.id && (
                  <div className="px-3 pb-3 space-y-2 border-t border-zinc-800/80 pt-2">
                    <p className="text-[11px] text-zinc-400">{r.description}</p>
                    <p className="text-[10px] font-mono text-purple-300">Endpoint: /php-api/api/{r.endpoint}</p>
                    {r.responsePreview && (
                      <pre className="text-[10px] font-mono text-zinc-300 bg-zinc-950 border border-zinc-800 rounded-lg p-2 overflow-x-auto whitespace-pre-wrap break-all">
                        {r.responsePreview}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 bg-zinc-900 border-t border-zinc-800 text-[11px] text-zinc-500 shrink-0">
          La prueba de GPS escribe un punto real en <span className="font-mono">vixy_driver_locations</span>; las demás son de solo lectura.
        </div>
      </div>
    </div>
  );
};
