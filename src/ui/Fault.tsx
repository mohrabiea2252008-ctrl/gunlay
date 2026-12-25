import { Component, type ReactNode } from 'react'

/** Keeps a fault on one page from taking the whole site with it. It tries again when `at`, the address, changes. */
export class Fault extends Component<{ at: string; children: ReactNode }, { broken: boolean }> {
  override state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  override componentDidUpdate(before: { at: string }) { if (this.state.broken && before.at !== this.props.at) this.setState({ broken: false }) }
  override render() {
    if (!this.state.broken) return this.props.children
    return <main className="soon"><p>This page ran into a problem. The rest of the site still works.</p><button type="button" className="primary" onClick={() => location.reload()}>Reload the page</button></main>
  }
}
