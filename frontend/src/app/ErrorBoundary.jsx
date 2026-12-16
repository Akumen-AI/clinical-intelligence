import PropTypes from 'prop-types';
import { Component } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button, EmptyState } from '../design-system';

/** Catches a rendering error so one broken screen does not blank the whole app. */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Unhandled rendering error', error, info);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="min-h-[60vh] bg-canvas">
        <EmptyState
          spacious
          icon={<AlertTriangle size={32} />}
          title="Something went wrong on this screen"
          action={<Button variant="primary" onClick={() => window.location.reload()}>Reload</Button>}
        >
          Your work that was already saved is safe. Reload to try again; if it keeps happening, tell IT what you were doing.
        </EmptyState>
      </div>
    );
  }
}

ErrorBoundary.propTypes = { children: PropTypes.node };
