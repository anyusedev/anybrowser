import type { Slide } from './frame.ts';
import { loadLocale, REFERENCE_LOCALE } from './locale.ts';
import { findInHistory, groupTabs, startFirefox, workAtOnce } from './session.ts';

export const FIREFOX_VIDEO = {
  tagline: 'Let your AI agent use the Firefox you already use.',
  closing: 'Works with Claude Code, Cursor, VS Code and any MCP client. Free and open source.',
};

export async function firefoxSlides(): Promise<Array<Slide & { file: string }>> {
  const locale = loadLocale(REFERENCE_LOCALE);
  const { captions } = locale.strings;
  const session = await startFirefox(locale);
  try {
    return [
      { file: '1-tabs', tone: 'indigo', caption: captions.tabs, stage: await groupTabs(session) },
      {
        file: '2-history',
        tone: 'berry',
        caption: { headline: 'Get back to what you were reading', subline: 'Describe the page. Your agent finds it in your history and opens it again.' },
        stage: await findInHistory(session),
      },
      { file: '3-agents', tone: 'green', caption: captions.agents, stage: await workAtOnce(session) },
    ];
  } finally {
    await session.close();
  }
}
