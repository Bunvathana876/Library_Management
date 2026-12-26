import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
  onReload?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Unhandled UI error:", error, info.componentStack);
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
        <main id="main" role="alert" style={{ padding: "48px 24px", maxWidth: "620px", margin: "0 auto" }}>
          <h1>Something went wrong</h1>
          <p>
            An unexpected display error interrupted this page. Reload to return
            to Athenaeum.
          </p>
          <button
            type="button"
            className="button"
            onClick={this.handleReload}
          >
            Reload page
          </button>
        </main>
      );
    }

    return this.props.children;
  }
}
