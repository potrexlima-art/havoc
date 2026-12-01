import React from 'react';
import { AlertTriangle, RotateCcw, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  title?: string;
  onReset?: () => void;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      componentStack: '',
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      error,
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    this.setState({
      error,
      componentStack: errorInfo.componentStack ?? '',
    });
    console.error('[Havoc ErrorBoundary]', error, errorInfo);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, error: null, componentStack: '' });
    this.props.onReset?.();
  };

  private handleReload = () => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-full w-full bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-xl rounded-2xl border border-red-500/50 bg-slate-900 p-5 shadow-2xl space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-red-500/20 text-red-400 shrink-0">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-black text-red-400">
                {this.props.title ?? 'Erro na Interface do Havoc'}
              </h2>
              <p className="text-xs text-slate-300 mt-1">
                Ocorreu uma falha inesperada durante a renderização. Seus dados salvos no IndexedDB permanecem intactos.
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs font-mono text-red-300 overflow-auto max-h-48 space-y-2">
            <div className="font-bold break-words">
              {this.state.error?.name}: {this.state.error?.message || 'Erro desconhecido'}
            </div>
            {this.state.componentStack && (
              <pre className="text-[10px] text-slate-400 whitespace-pre-wrap">
                {this.state.componentStack}
              </pre>
            )}
          </div>

          <div className="flex flex-wrap gap-2 justify-end">
            <button
              type="button"
              onClick={this.handleRetry}
              className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-black text-xs flex items-center gap-1.5"
            >
              <RotateCcw className="w-4 h-4" />
              Tentar Novamente
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="px-4 py-2 rounded-xl border border-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1.5 hover:border-slate-500"
            >
              <RefreshCw className="w-4 h-4" />
              Recarregar Aplicativo
            </button>
          </div>
        </div>
      </div>
    );
  }
}
