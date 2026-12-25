import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { WorkspaceBar } from './workspace-bar';
import type { WorkspaceBarProps } from './workspace-bar';

/** The facts as they are drawn, without the words around them. */
function factsOf(given: Pick<WorkspaceBarProps, 'facts' | 'moreFacts'>): string | undefined {
  const html = renderToString(h(WorkspaceBar, { title: 'Annexe technique', children: 'Open another file', ...given }));
  return /<div class="workspace-facts">(.*)<\/div><div class="workspace-actions">/s.exec(html)?.[1];
}

describe('the facts in the bar of a workspace', () => {
  // The box around them sets its parts apart: a part that was not one element would come apart at every date.
  it('are one box for each part, whatever a part is made of', () => {
    const dated = ['Data date ', h('span', { class: 'date' }, '16-Mar-26'), ', 0 activities'];
    expect(factsOf({ facts: dated })).toBe('<div>Data date <span class="date">16-Mar-26</span>, 0 activities</div>');
    expect(factsOf({ facts: '153 KB, 46 messages' })).toBe('<div>153 KB, 46 messages</div>');
    expect(factsOf({ facts: 'Access 2019 or later (.accdb),', moreFacts: '5 tables' })).toBe(
      '<div>Access 2019 or later (.accdb),</div> <div>5 tables</div>',
    );
  });

  it('are left out where there are none', () => {
    expect(factsOf({})).toBeUndefined();
  });
});
