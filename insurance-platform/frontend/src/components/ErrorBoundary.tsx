import { Component, type ReactNode } from "react";

type State = { failed: boolean };

export default class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("UI crash", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="center">
        <h1>Oops</h1>
        <p>Something went wrong on this page. Your data on the server is safe.</p>
        <button className="btn" onClick={() => window.location.assign("/")}>Back to home</button>
      </div>
    );
  }
}
