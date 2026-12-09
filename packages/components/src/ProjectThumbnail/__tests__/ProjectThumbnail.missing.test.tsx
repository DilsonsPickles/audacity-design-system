import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { ProjectThumbnail } from '../ProjectThumbnail';
import { HomeTab } from '../../HomeTab';

afterEach(cleanup);

// A PROJECT WHOSE FILE HAS GONE IS MARKED ON HOME (2026-12-09, projects are
// files — "MIssing files?"): the card dims and says so where its date was,
// before anyone opens it.
describe('a project whose file is missing', () => {
  it('the card says "File not found" in place of its date, and is marked', () => {
    const { container } = render(<ThemeProvider><ProjectThumbnail title="Song" dateText="TODAY" isMissing /></ThemeProvider>);
    const card = container.querySelector('.project-thumbnail') as HTMLElement;
    expect(card.hasAttribute('data-missing')).toBe(true);
    expect(card.querySelector('.project-thumbnail__date')?.textContent).toBe('File not found');
  });

  it('a card whose file is there keeps its date, unmarked', () => {
    const { container } = render(<ThemeProvider><ProjectThumbnail title="Song" dateText="TODAY" /></ThemeProvider>);
    const card = container.querySelector('.project-thumbnail') as HTMLElement;
    expect(card.hasAttribute('data-missing')).toBe(false);
    expect(card.querySelector('.project-thumbnail__date')?.textContent).toBe('TODAY');
  });

  it('Home marks the projects its host says are missing', () => {
    const project = (id: string, missing?: boolean) => ({ id, title: id, dateCreated: 1, dateModified: 1, isCloudProject: false, missing });
    const { container } = render(<ThemeProvider><HomeTab projects={[project('Here'), project('Gone', true)]} /></ThemeProvider>);
    const marked = Array.from(container.querySelectorAll('.project-thumbnail[data-missing]')).map((c) => c.querySelector('.project-thumbnail__title')?.textContent);
    expect(marked).toEqual(['Gone']);
  });
});
