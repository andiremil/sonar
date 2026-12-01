import { Component, type ErrorInfo, type ReactNode } from 'react'

interface State {
  failed: boolean
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Sonar crashed', error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="grid min-h-dvh place-items-center px-4">
        <div className="card max-w-sm p-6 text-center">
          <h1 className="display text-xl font-semibold">Something went wrong</h1>
          <p className="mt-2 text-sm text-[var(--subtle)]">The terminal hit an unexpected error. Reload to try again.</p>
          <button
            onClick={() => window.location.reload()}
            className="mt-4 h-11 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
          >
            Reload
          </button>
        </div>
      </div>
    )
  }
}
