import { Component, type ReactNode } from "react";
import { clearSession } from "./session";

type Props = { children: ReactNode };
type State = { failed: boolean };

/**
 * The last line of defence: if a screen throws while rendering, the student sees a way forward
 * instead of an empty page. Saved plans live in localStorage and are not touched here.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  /** Show the app again at the landing page. `fresh` also drops this tab's unsaved work. */
  private home(fresh: boolean) {
    if (fresh) clearSession();
    window.history.pushState(null, "", "#/");
    this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="site-shell">
      <header className="topbar"><span className="brand"><span className="brand-mark" aria-hidden="true">CQ</span><span>CareerQuest</span></span></header>
      <main id="main" className="pw-crash" role="alert">
        <p className="kicker">That wasn’t supposed to happen</p>
        <h1>Something went wrong on this screen.</h1>
        <p>It’s our mistake, not yours. Plans you’ve saved are still on this device, and what you were working on is kept in this tab.</p>
        <div className="pw-crash-actions">
          <button className="primary-button" type="button" onClick={() => window.location.reload()}>Reload this step</button>
          <button className="text-button" type="button" onClick={() => this.home(false)}>Go to the home page</button>
        </div>
        <p className="pw-crash-fresh">Still stuck after reloading? Your saved plans stay either way. <button className="pw-link" type="button" onClick={() => this.home(true)}>Clear this tab’s unsaved work and start again</button></p>
      </main>
    </div>;
  }
}
