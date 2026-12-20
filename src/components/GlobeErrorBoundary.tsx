import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class GlobeErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || '3D rendering failed.' };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Handled gracefully by rendering the fallback UI.
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <div className="flex h-[420px] flex-col items-center justify-center gap-2 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 text-center">
          <AlertTriangle className="h-6 w-6 text-amber-400" />
          <p className="font-title text-[14px] font-semibold text-dark-on-surface">
            3D Globe Unavailable
          </p>
          <p className="max-w-md font-body text-[12px] text-dark-on-surface-variant">
            {this.state.message}
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}
