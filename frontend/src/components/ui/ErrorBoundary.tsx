import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  onReload?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled UI error:', error, info.componentStack);
  }

  private handleReload = () => {
    if (this.props.onReload) {
      this.props.onReload();
      return;
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <main className="auth-action-shell" role="alert">
          <section className="auth-action-card">
            <h1 className="auth-action-title">Something went wrong</h1>
            <p className="auth-action-copy">
              An unexpected display error interrupted this page. Reload to restore your workspace.
            </p>
            <div className="auth-action-footer">
              <button
                type="button"
                className="btn btn-primary"
                onClick={this.handleReload}
              >
                Reload page
              </button>
            </div>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}
