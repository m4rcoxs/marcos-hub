import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportError } from "../lib/reportError";

/** Si una sección falla al pintarse, en vez de quedarse la pantalla en
 *  blanco sale un aviso con un botón para recargar. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error);
    reportError(error, info.componentStack ?? "");
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="card mx-auto max-w-md py-8 text-center">
        <p className="text-[17px] font-semibold text-ink">Algo no ha cargado bien</p>
        <p className="mt-1 text-[15px] text-muted">Suele pasar justo después de una actualización.</p>
        <button
          onClick={() => location.reload()}
          className="mt-4 rounded-full bg-accent px-5 py-2 text-[15px] font-semibold text-white active:opacity-70"
        >
          Recargar
        </button>
      </div>
    );
  }
}
