import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from '../src/app/App';

describe('Client Foundation Shell', () => {
  it('renders the Clario foundation shell without business logic', () => {
    const html = renderToStaticMarkup(<App />);
    expect(html).toContain('Clario');
    expect(html).toContain('Medical reports, made understandable.');
  });
});
