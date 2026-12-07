import React, { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, errorInfo: null };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Uncaught error caught by ErrorBoundary:", error, errorInfo);
    this.setState({ error, errorInfo });
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#fffaf5] text-[#1f2937] flex items-center justify-center p-6 font-sans">
          <div className="max-w-xl w-full bg-white border border-orange-200 rounded-2xl shadow-xl p-8 flex flex-col gap-4 text-center">
            <div className="w-14 h-14 bg-orange-100 text-orange-600 rounded-2xl mx-auto flex items-center justify-center font-bold text-2xl">
              !
            </div>
            <h1 className="text-xl font-bold text-gray-900">University-Tutors Studio encountered an unexpected error</h1>
            <p className="text-xs text-gray-500 font-mono bg-gray-50 p-3 rounded-xl border border-gray-200 text-left overflow-auto max-h-32">
              {this.state.error && this.state.error.toString()}
            </p>
            <div className="flex justify-center gap-3 pt-4">
              <button
                onClick={() => {
                  try {
                    localStorage.clear();
                  } catch {}
                  window.location.reload();
                }}
                className="bg-[#f97316] hover:bg-[#ea580c] text-white font-bold px-6 py-2.5 rounded-xl text-xs transition shadow cursor-pointer"
              >
                Clear Data & Reload Application
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
