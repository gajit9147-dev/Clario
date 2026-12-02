import type { ReactElement } from 'react';

export function App(): ReactElement {
  return (
    <main className="clario-shell">
      <header className="clario-header">
        <h1>Clario</h1>
        <p>Medical reports, made understandable.</p>
      </header>
      <section aria-label="Workspace status">
        <p>Foundation ready. Feature modules will be added in upcoming phases.</p>
      </section>
    </main>
  );
}
