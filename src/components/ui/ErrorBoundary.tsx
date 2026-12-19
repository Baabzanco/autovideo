import {Component, type ErrorInfo, type ReactNode} from 'react';
import {Button} from './Button';

export interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[Studio ErrorBoundary]', error, info.componentStack);
  }

  handleRecover = () => {
    this.setState({hasError: false, errorMessage: null});
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="h-full w-full flex flex-col items-center justify-center gap-3 p-4 bg-[var(--studio-bg-panel)] text-[var(--studio-text-primary)] border border-red-500/35 rounded-[var(--studio-radius-sm)] text-center"
        >
          <div className="text-xs font-semibold text-red-300">
            {this.props.fallbackTitle ?? 'Display Error'}
          </div>
          <div className="text-[11px] text-[var(--studio-text-muted)] max-w-md break-words">
            {this.state.errorMessage}
          </div>
          <Button variant="default" size="sm" onClick={this.handleRecover}>
            Recover View
          </Button>
        </div>
      );
    }

    return this.props.children;
  }
}
